import { useCallback, useEffect, useRef, useState } from 'react';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'searching'
  | 'speaking'
  | 'error';

export const LIVE_VOICE_OPTIONS = ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir'] as const;
export type LiveVoiceName = (typeof LIVE_VOICE_OPTIONS)[number];

export interface LiveWebSource {
  url: string;
  title?: string;
}

interface UseGeminiLiveVoiceOptions {
  onRms?: (level: number) => void;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function float32ToPcm16Base64(input: Float32Array): string {
  const bytes = new Uint8Array(input.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < input.length; i++) {
    const clamped = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLen = binary.length - (binary.length % 2);
  const view = new DataView(new ArrayBuffer(byteLen));
  for (let i = 0; i < byteLen; i++) {
    view.setUint8(i, binary.charCodeAt(i));
  }
  const sampleCount = byteLen / 2;
  const output = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i++) {
    output[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return output;
}

function computeRms(samples: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sumSq / Math.max(1, samples.length)) * 3.8);
}

export function useGeminiLiveVoice({ onRms }: UseGeminiLiveVoiceOptions = {}) {
  const [state, setState] = useState<LiveConnectionState>('idle');
  const [voiceName, setVoiceName] = useState<LiveVoiceName>('Zephyr');
  const [inputTranscript, setInputTranscript] = useState<string>('');
  const [outputTranscript, setOutputTranscript] = useState<string>('');
  const [searchingQuery, setSearchingQuery] = useState<string | null>(null);
  const [sources, setSources] = useState<LiveWebSource[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const speakingRef = useRef<boolean>(false);
  const searchingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const onRmsRef = useRef(onRms);

  useEffect(() => {
    onRmsRef.current = onRms;
  }, [onRms]);

  useEffect(() => {
    mountedRef.current = true;
    fetch('/api/live/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean } | null) => {
        if (mountedRef.current && data && typeof data.configured === 'boolean') {
          setConfigured(data.configured);
        }
      })
      .catch(() => {
        if (mountedRef.current) setConfigured(null);
      });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stopPlayback = useCallback(() => {
    for (const node of activeSourcesRef.current) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Node already finished
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    speakingRef.current = false;
  }, []);

  const teardown = useCallback(() => {
    stopPlayback();
    searchingRef.current = false;

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    }

    onRmsRef.current?.(0.04);
  }, [stopPlayback]);

  const stop = useCallback(() => {
    teardown();
    if (mountedRef.current) {
      setSearchingQuery(null);
      setState('idle');
    }
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  const schedulePcm24k = useCallback((base64: string) => {
    const outCtx = outputCtxRef.current;
    if (!outCtx) return;

    const samples = base64Pcm16ToFloat32(base64);
    if (samples.length === 0) return;

    if (outCtx.state === 'suspended') {
      void outCtx.resume();
    }

    const buffer = outCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);

    const node = outCtx.createBufferSource();
    node.buffer = buffer;
    node.connect(outCtx.destination);

    const startAt = Math.max(outCtx.currentTime, nextStartTimeRef.current);
    node.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.add(node);

    speakingRef.current = true;
    onRmsRef.current?.(Math.max(0.28, computeRms(samples)));
    if (mountedRef.current) {
      setState('speaking');
    }

    node.onended = () => {
      activeSourcesRef.current.delete(node);
      if (activeSourcesRef.current.size === 0) {
        speakingRef.current = false;
        if (mountedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
          setState(searchingRef.current ? 'searching' : 'listening');
        }
      }
    };
  }, []);

  const start = useCallback(async () => {
    if (wsRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is unavailable in this browser.');
      setState('error');
      return;
    }

    setError(null);
    setInputTranscript('');
    setOutputTranscript('');
    setSearchingQuery(null);
    setSources([]);
    setState('connecting');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      setError('Microphone permission denied — allow mic access to start Live Voice.');
      setState('error');
      return;
    }

    const inputCtx = new AudioContext({ sampleRate: 16000 });
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    streamRef.current = stream;
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;
    nextStartTimeRef.current = 0;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/live?voice=${encodeURIComponent(voiceName)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      sourceRef.current = source;
      processorRef.current = processor;

      processor.onaudioprocess = (event) => {
        if (wsRef.current?.readyState !== WebSocket.OPEN) return;
        const channel = event.inputBuffer.getChannelData(0);
        if (!speakingRef.current && !searchingRef.current) {
          onRmsRef.current?.(Math.max(0.06, computeRms(channel)));
        }
        const audio = float32ToPcm16Base64(channel);
        wsRef.current.send(JSON.stringify({ type: 'audio', data: audio }));
      };

      source.connect(processor);
      processor.connect(inputCtx.destination);
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        if (mountedRef.current) setState('listening');
      } else if (msg.type === 'searching') {
        searchingRef.current = true;
        onRmsRef.current?.(0.32);
        if (mountedRef.current) {
          setSearchingQuery(typeof msg.query === 'string' ? msg.query : 'live web');
          if (!speakingRef.current) setState('searching');
        }
      } else if (msg.type === 'sources' && Array.isArray(msg.sources)) {
        const clean = msg.sources
          .filter(
            (item): item is LiveWebSource =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as LiveWebSource).url === 'string' &&
              isSafeHttpUrl((item as LiveWebSource).url)
          )
          .slice(0, 5);
        if (mountedRef.current) {
          setSources(clean);
        }
      } else if (msg.type === 'search_done') {
        searchingRef.current = false;
        if (mountedRef.current) {
          setSearchingQuery(null);
          if (activeSourcesRef.current.size === 0) {
            setState('listening');
          }
        }
      } else if (msg.type === 'status') {
        if (msg.status === 'idle') {
          searchingRef.current = false;
          if (mountedRef.current) {
            setSearchingQuery(null);
            if (activeSourcesRef.current.size === 0) {
              setState('listening');
            }
          }
        }
      } else if (msg.type === 'audio' && typeof msg.data === 'string') {
        schedulePcm24k(msg.data);
      } else if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
        if (mountedRef.current) {
          setInputTranscript((prev) => `${prev}${prev ? ' ' : ''}${msg.text}`.trim().slice(-240));
          setOutputTranscript('');
        }
      } else if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
        if (mountedRef.current) {
          setOutputTranscript((prev) => `${prev}${msg.text}`.slice(-420));
        }
      } else if (msg.type === 'interrupted') {
        stopPlayback();
        searchingRef.current = false;
        if (mountedRef.current) {
          setSearchingQuery(null);
          setState('listening');
        }
      } else if (msg.type === 'turn_complete') {
        if (mountedRef.current && activeSourcesRef.current.size === 0 && !searchingRef.current) {
          setState('listening');
        }
      } else if (msg.type === 'error' && typeof msg.message === 'string') {
        setError(msg.message);
        teardown();
        if (mountedRef.current) setState('error');
      } else if (msg.type === 'closed') {
        teardown();
        if (mountedRef.current) setState('idle');
      }
    };

    ws.onerror = () => {
      if (mountedRef.current) {
        setError('Live Voice connection failed. Check Settings > Secrets and try again.');
        setState('error');
      }
      teardown();
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        teardown();
        if (mountedRef.current) {
          setState((prev) => (prev === 'error' ? 'error' : 'idle'));
        }
      }
    };
  }, [schedulePcm24k, stopPlayback, teardown, voiceName]);

  const sendText = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || wsRef.current?.readyState !== WebSocket.OPEN) return false;
    setOutputTranscript('');
    setInputTranscript(clean);
    setSources([]);
    setSearchingQuery(null);
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    return true;
  }, []);

  return {
    state,
    active:
      state === 'connecting' ||
      state === 'listening' ||
      state === 'searching' ||
      state === 'speaking',
    configured,
    voiceName,
    setVoiceName,
    inputTranscript,
    outputTranscript,
    searchingQuery,
    sources,
    error,
    start,
    stop,
    sendText,
  };
}
