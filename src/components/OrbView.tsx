import { useState, type FormEvent } from 'react';
import { ExternalLink, Globe, MicOff, Send } from 'lucide-react';
import {
  LIVE_VOICE_OPTIONS,
  type LiveConnectionState,
  type LiveVoiceName,
  type LiveWebSource,
} from '../hooks/useGeminiLiveVoice';
import { JarvisOrbCanvas } from './JarvisOrbCanvas';
import type { VoiceState } from '../engine/types';

interface OrbViewProps {
  rms: number;
  liveState: LiveConnectionState;
  liveActive: boolean;
  liveVoiceName: LiveVoiceName;
  onLiveVoiceChange: (voice: LiveVoiceName) => void;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  liveSearchingQuery: string | null;
  liveSources: LiveWebSource[];
  liveError: string | null;
  liveConfigured: boolean | null;
  onOrbClick: () => void;
  onLiveSendText: (text: string) => boolean;
}

const LIVE_STATUS_TEXT: Record<LiveConnectionState, string> = {
  idle: 'Tap orb to start Live Voice',
  connecting: 'Connecting live voice...',
  listening: 'Listening live...',
  searching: 'Searching the web...',
  speaking: 'JARVIS is speaking...',
  error: 'Live Voice unavailable',
};

function formatSourceLabel(source: LiveWebSource): string {
  if (source.title?.trim()) return source.title.trim();
  try {
    return new URL(source.url).hostname.replace(/^www\./, '');
  } catch {
    return source.url;
  }
}

export function OrbView({
  rms,
  liveState,
  liveActive,
  liveVoiceName,
  onLiveVoiceChange,
  liveInputTranscript,
  liveOutputTranscript,
  liveSearchingQuery,
  liveSources,
  liveError,
  liveConfigured,
  onOrbClick,
  onLiveSendText,
}: OrbViewProps) {
  const [textDraft, setTextDraft] = useState('');

  const orbVoiceState: VoiceState =
    liveState === 'speaking'
      ? 'SPEAKING_LOCKED'
      : liveState === 'listening'
        ? 'COMMAND_CAPTURE'
        : liveState === 'connecting' || liveState === 'searching'
          ? 'LOCAL_TRANSCRIBE'
          : 'WAKE_IDLE';

  const orbActionLabel = liveActive
    ? 'Stop Live Voice conversation'
    : 'Start Live Voice conversation';

  const helperHint = liveError
    ? liveError
    : liveConfigured === false
      ? 'Add GEMINI_API_KEY in Settings > Secrets to enable Live Voice.'
      : liveState === 'searching' && liveSearchingQuery
        ? `Looking up: “${liveSearchingQuery}”`
        : liveActive
          ? 'Live internet access enabled · speak naturally or interrupt anytime'
          : 'Real-time voice with live Google Search access';

  const handleSubmitText = (event: FormEvent) => {
    event.preventDefault();
    if (!textDraft.trim()) return;
    const sent = onLiveSendText(textDraft);
    if (sent) {
      setTextDraft('');
    }
  };

  return (
    <section
      aria-label="JARVIS live voice orb"
      className="flex min-h-[calc(100vh-4.5rem)] w-full flex-col items-center justify-center bg-[#131314] px-6 py-10"
      data-state={orbVoiceState}
      data-live-state={liveState}
    >
      <div className="flex w-full max-w-md flex-col items-center justify-center">
        <button
          type="button"
          onClick={onOrbClick}
          aria-label={orbActionLabel}
          className="group relative flex items-center justify-center rounded-full outline-none transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#7B61FF]/70 focus-visible:ring-offset-4 focus-visible:ring-offset-[#131314]"
        >
          <JarvisOrbCanvas voiceState={orbVoiceState} rms={rms} size={300} />
        </button>

        <p
          className="mt-7 w-full max-w-full truncate text-center text-base font-medium tracking-[0.01em] text-[#E3E3E3]"
          role="status"
          aria-live="polite"
        >
          {LIVE_STATUS_TEXT[liveState]}
        </p>

        <div className="mt-3 flex w-full flex-col items-center gap-2 text-center">
          {liveInputTranscript && (
            <p className="max-w-md text-xs text-[#8E8E93]">You: “{liveInputTranscript}”</p>
          )}
          {liveOutputTranscript && (
            <p className="max-w-md text-sm leading-relaxed text-[#D4D4D8]">
              {liveOutputTranscript}
            </p>
          )}
        </div>

        {liveSources.length > 0 && (
          <div className="mt-4 flex w-full max-w-sm flex-col gap-1.5 border-t border-white/[0.08] pt-3">
            <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#8E8E93]">
              <Globe className="h-3 w-3" aria-hidden="true" />
              Live web sources
            </p>
            <div className="flex flex-col gap-1">
              {liveSources.map((source) => (
                <a
                  key={source.url}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 text-xs text-[#8AB4F8] transition-colors hover:text-[#AECBFA]"
                >
                  <span className="max-w-[260px] truncate">{formatSourceLabel(source)}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        )}

        <p
          className={`mt-4 max-w-sm text-center text-xs leading-relaxed ${
            liveError || liveConfigured === false ? 'text-[#F59E0B]' : 'text-[#71717A]'
          }`}
        >
          {helperHint}
        </p>

        <div className="mt-6 flex w-full max-w-sm flex-col gap-3">
          <div className="flex items-center justify-center gap-3 text-xs text-[#A1A1AA]">
            <label htmlFor="live-voice-select" className="text-[#8E8E93]">
              Voice
            </label>
            <select
              id="live-voice-select"
              value={liveVoiceName}
              disabled={liveActive}
              onChange={(e) => onLiveVoiceChange(e.target.value as LiveVoiceName)}
              className="rounded-lg border border-white/[0.12] bg-[#1E1F20] px-2.5 py-1.5 text-xs text-[#E3E3E3] outline-none focus:border-[#7B61FF] disabled:opacity-50"
            >
              {LIVE_VOICE_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            {liveActive && (
              <button
                type="button"
                onClick={onOrbClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.14] px-2.5 py-1.5 text-xs text-[#E3E3E3] transition-colors hover:border-white/[0.28]"
              >
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                End
              </button>
            )}
          </div>

          {liveActive && (
            <form onSubmit={handleSubmitText} className="flex items-center gap-2">
              <input
                type="text"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="Ask anything live..."
                className="flex-1 rounded-lg border border-white/[0.12] bg-[#1E1F20] px-3 py-2 text-xs text-[#E3E3E3] placeholder-[#71717A] outline-none focus:border-[#7B61FF]"
              />
              <button
                type="submit"
                aria-label="Send message to Live Voice"
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg bg-[#E3E3E3] text-[#131314] transition-colors hover:bg-white"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
