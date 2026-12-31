import { useCallback, useEffect, useRef, useState } from 'react';
import { isWakeHit } from '../engine/jarvisEngine';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    [index: number]: { transcript: string };
  }>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function speakBrowserText(
  text: string,
  onStart?: () => void,
  onEnd?: () => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    onEnd?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.03;
    utterance.pitch = 0.96;
    utterance.volume = 1;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => /en-(GB|US)/i.test(v.lang) && /natural|neural|google|daniel|samantha/i.test(v.name)) ??
      voices.find((v) => /^en/i.test(v.lang));
    if (preferred) utterance.voice = preferred;

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onEnd?.();
    };

    utterance.onstart = () => onStart?.();
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);

    // Fallback timeout so UI never stays locked if a browser drops onend
    const maxWaitMs = Math.min(18000, Math.max(2500, text.length * 85));
    window.setTimeout(finish, maxWaitMs);
  } catch {
    onEnd?.();
  }
}

interface UseBrowserVoiceOptions {
  awaitingConfirmation: boolean;
  isSpeaking: boolean;
  onWakeDetected: (phrase: string) => void;
  onCommandTranscript: (transcript: string) => void;
  onInterimText: (text: string) => void;
}

export function useBrowserVoice({
  awaitingConfirmation,
  isSpeaking,
  onWakeDetected,
  onCommandTranscript,
  onInterimText,
}: UseBrowserVoiceOptions) {
  const [supported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [active, setActive] = useState<boolean>(false);
  const [commandMode, setCommandMode] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const activeRef = useRef(false);
  const commandModeRef = useRef(false);
  const speakingRef = useRef(false);
  const awaitingConfirmRef = useRef(false);
  const callbacksRef = useRef({ onWakeDetected, onCommandTranscript, onInterimText });

  useEffect(() => {
    callbacksRef.current = { onWakeDetected, onCommandTranscript, onInterimText };
  }, [onWakeDetected, onCommandTranscript, onInterimText]);

  useEffect(() => {
    awaitingConfirmRef.current = awaitingConfirmation;
  }, [awaitingConfirmation]);

  useEffect(() => {
    speakingRef.current = isSpeaking;
    const rec = recRef.current;
    if (!rec) return;
    if (isSpeaking) {
      try {
        rec.stop();
      } catch {
        // Ignore if already stopped
      }
    } else if (activeRef.current) {
      try {
        rec.start();
      } catch {
        // Already running
      }
    }
  }, [isSpeaking]);

  const stop = useCallback(() => {
    activeRef.current = false;
    commandModeRef.current = false;
    setActive(false);
    setCommandMode(false);
    setError(null);
    callbacksRef.current.onInterimText('');
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.abort();
      } catch {
        // Ignore
      }
      recRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }, []);

  const start = useCallback(
    (directCommand = true) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError('Voice recognition is not supported in this browser — use Simulator to type commands.');
        return false;
      }

      if (recRef.current) {
        commandModeRef.current = directCommand;
        setCommandMode(directCommand);
        return true;
      }

      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event) => {
        if (speakingRef.current) return;
        let interim = '';
        let finalChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += ` ${piece}`;
          } else {
            interim += ` ${piece}`;
          }
        }

        const cleanInterim = interim.trim();
        if (cleanInterim) {
          callbacksRef.current.onInterimText(cleanInterim);
        }

        const cleanFinal = finalChunk.trim();
        if (!cleanFinal) return;
        callbacksRef.current.onInterimText('');

        if (awaitingConfirmRef.current || commandModeRef.current) {
          commandModeRef.current = false;
          setCommandMode(false);
          callbacksRef.current.onCommandTranscript(cleanFinal);
          return;
        }

        if (isWakeHit(cleanFinal)) {
          callbacksRef.current.onWakeDetected(cleanFinal);
          // If the user spoke the command right after "Jarvis" in one breath, execute immediately.
          const stripped = cleanFinal
            .replace(/^(?:(?:hey|hi|ok|okay)\s+)?(?:jarvis|jar\s+vis|chavis|service)[\s,!.:;-]*/i, '')
            .trim();
          if (stripped.length > 0) {
            callbacksRef.current.onCommandTranscript(cleanFinal);
          } else {
            commandModeRef.current = true;
            setCommandMode(true);
          }
        }
      };

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError('Microphone permission denied. Allow mic access or use the Simulator tab.');
          stop();
          return;
        }
        if (event.error === 'no-speech' || event.error === 'aborted') {
          return;
        }
        setError(`Voice listener paused (${event.error}). Tap the orb to retry.`);
      };

      rec.onend = () => {
        if (!activeRef.current || speakingRef.current) return;
        try {
          rec.start();
        } catch {
          // Ignore transient restart collision
        }
      };

      try {
        activeRef.current = true;
        commandModeRef.current = directCommand;
        setActive(true);
        setCommandMode(directCommand);
        setError(null);
        recRef.current = rec;
        rec.start();
        return true;
      } catch {
        setError('Could not start microphone listener. Use the Simulator tab.');
        activeRef.current = false;
        setActive(false);
        return false;
      }
    },
    [stop]
  );

  useEffect(() => stop, [stop]);

  return {
    supported,
    active,
    commandMode,
    error,
    start,
    stop,
  };
}
