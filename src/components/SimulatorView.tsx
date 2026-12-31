import { useState, type FormEvent } from 'react';
import { ExternalLink, Mic, MicOff, RotateCcw, Send } from 'lucide-react';
import { JarvisOrbCanvas } from './JarvisOrbCanvas';
import type {
  JarvisBrainState,
  LogEntry,
  OpenedAppInfo,
  PendingConfirmation,
  VoiceState,
} from '../engine/types';

interface SimulatorViewProps {
  voiceState: VoiceState;
  statusLabel: string;
  rms: number;
  micEnabled: boolean;
  micError: string | null;
  brainState: JarvisBrainState;
  pendingConfirmation: PendingConfirmation | null;
  lastReply: string | null;
  openedApp?: OpenedAppInfo | null;
  logs: LogEntry[];
  onToggleMic: () => void;
  onRunTranscript: (text: string) => void;
  onResolveGate: (reply: string) => void;
  onResetBrain: () => void;
}

const PRESET_COMMANDS = [
  "What time is it and what is today's date?",
  'Open Spotify',
  'Jarvis, refresh who is the prime minister of nepal',
  'Hey Jarvis, turn on flashlight, wait 2 seconds, and send message "hey, how are you" to Aarav',
  'Check my unread messages and check battery',
  'Lock screen and open Instagram',
];

type BrainTab = 'audit' | 'knowledge' | 'social' | 'curiosity';

export function SimulatorView({
  voiceState,
  statusLabel,
  rms,
  micEnabled,
  micError,
  brainState,
  pendingConfirmation,
  lastReply,
  openedApp,
  logs,
  onToggleMic,
  onRunTranscript,
  onResolveGate,
  onResetBrain,
}: SimulatorViewProps) {
  const [commandInput, setCommandInput] = useState('');
  const [activeTab, setActiveTab] = useState<BrainTab>('audit');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    if (pendingConfirmation) {
      onResolveGate(trimmed);
    } else {
      onRunTranscript(trimmed);
    }
    setCommandInput('');
  };

  const unreadCount = brainState.socialInbox.filter((m) => !m.read).length;
  const queuedCount = brainState.curiosityQueue.filter((c) => c.status === 'queued').length;

  return (
    <section
      aria-label="JARVIS Multi-Command Hybrid Router Simulator"
      className="mx-auto w-full max-w-6xl px-6 py-8"
    >
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left column: Reactive Orb & Command Input */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-[#1B1B1E] p-6">
            <JarvisOrbCanvas voiceState={voiceState} rms={rms} size={220} />
            <p className="mt-3 text-sm font-medium text-[#E3E3E3]" role="status">
              {statusLabel}
            </p>
            <div className="mt-2 flex items-center gap-2 text-xs text-[#A1A1AA] tabular-nums">
              <span>{voiceState}</span>
              <span aria-hidden="true">·</span>
              <span>RMS {rms.toFixed(2)}</span>
              <span aria-hidden="true">·</span>
              <span>Torch {brainState.torchOn ? 'On' : 'Off'}</span>
              <span aria-hidden="true">·</span>
              <span>Vol {brainState.volume}%</span>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onToggleMic}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                {micEnabled ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {micEnabled ? 'Stop Mic RMS' : 'Enable Mic RMS'}
              </button>
              <button
                type="button"
                onClick={onResetBrain}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/5 hover:text-[#E3E3E3] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Memory
              </button>
            </div>

            {micError && (
              <p className="mt-3 text-center text-xs text-[#F59E0B]">{micError}</p>
            )}
          </div>

          {/* Pending Confirmation Gate */}
          {pendingConfirmation && (
            <div
              role="alert"
              className="rounded-2xl border border-[#E066A6]/40 bg-[#1B1B1E] p-5"
            >
              <p className="text-xs font-medium text-[#E066A6]">Confirmation Required</p>
              <p className="mt-1.5 text-sm text-[#E3E3E3]">
                Confirm: {pendingConfirmation.actionLabel}. Say yes or no.
              </p>
              {pendingConfirmation.remainingSteps.length > 0 && (
                <p className="mt-2 text-xs text-[#A1A1AA]">
                  Paused queue: {pendingConfirmation.remainingSteps.join(' → ')}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onResolveGate('yes')}
                  className="min-h-[40px] rounded-lg bg-[#4285F4] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#5292FF] whitespace-nowrap shrink-0"
                >
                  Confirm Yes
                </button>
                <button
                  type="button"
                  onClick={() => onResolveGate('no')}
                  className="min-h-[40px] rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
                >
                  Cancel Step
                </button>
                <button
                  type="button"
                  onClick={() => onResolveGate('skip')}
                  className="min-h-[40px] rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#E3E3E3] transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => onResolveGate('cancel all')}
                  className="min-h-[40px] rounded-lg border border-red-400/30 px-4 py-2 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/10 whitespace-nowrap shrink-0"
                >
                  Cancel All
                </button>
              </div>
            </div>
          )}

          {/* Last Spoken Response */}
          {lastReply && (
            <div className="rounded-2xl border border-white/10 bg-[#1B1B1E] p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-[#A1A1AA]">Last Spoken Reply</p>
                {openedApp?.url && (
                  <a
                    href={openedApp.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8AB4F8] transition-colors hover:text-[#AECBFA]"
                  >
                    Open {openedApp.label}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#E3E3E3]">{lastReply}</p>
            </div>
          )}

          {/* Voice Log Trace */}
          <div className="rounded-2xl border border-white/10 bg-[#1B1B1E] p-5">
            <p className="text-xs font-medium text-[#A1A1AA]">Pipeline Trace</p>
            <div className="mt-3 max-h-56 space-y-2 overflow-y-auto font-mono text-xs tabular-nums">
              {logs.length === 0 ? (
                <p className="text-[#71717A]">Run a command to inspect lifecycle logs.</p>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex gap-2 border-b border-white/5 pb-1.5 text-[#D4D4D8] last:border-b-0"
                  >
                    <span className="shrink-0 text-[#71717A]">{entry.timestamp}</span>
                    <span className="shrink-0 text-[#8AB4F8]">{entry.tag}</span>
                    <span className="min-w-0 break-words text-[#E3E3E3]">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right column: Command Input + Local Brain Tables */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="rounded-2xl border border-white/10 bg-[#1B1B1E] p-6">
            <label
              htmlFor="jarvis-command-input"
              className="block text-sm font-semibold text-[#E3E3E3]"
            >
              Simulate Spoken Transcript
            </label>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Test wake stripping, quote-protected multi-command splitting, Tier 1–3 routing, and the confirmation gate.
            </p>
            <form onSubmit={handleSubmit} className="mt-4 flex gap-3">
              <input
                id="jarvis-command-input"
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder={
                  pendingConfirmation
                    ? 'Say yes, no, skip, or cancel all...'
                    : 'e.g. turn on flashlight and check battery'
                }
                className="min-h-[44px] flex-1 rounded-lg border border-white/15 bg-[#131314] px-4 text-sm text-[#E3E3E3] placeholder-[#71717A] outline-none transition-colors focus:border-[#7B61FF]"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#E3E3E3] px-5 text-sm font-semibold text-[#131314] transition-colors hover:bg-white whitespace-nowrap shrink-0"
              >
                <Send className="h-4 w-4" />
                Run
              </button>
            </form>

            <div className="mt-5">
              <p className="text-xs text-[#A1A1AA]">Quick test phrases</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {PRESET_COMMANDS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => onRunTranscript(phrase)}
                    className="rounded-lg border border-white/10 bg-[#131314] px-3 py-2 text-left text-xs text-[#D4D4D8] transition-colors hover:border-white/25 hover:text-white"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Local SQLite Mirror Inspector */}
          <div className="rounded-2xl border border-white/10 bg-[#1B1B1E] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <h2 className="text-sm font-semibold text-[#E3E3E3]">Local SQLite Brain Mirror</h2>
              <div className="flex items-center gap-1 rounded-lg bg-[#131314] p-1" role="tablist">
                {(
                  [
                    { id: 'audit', label: `Audit (${brainState.actionAudit.length})` },
                    { id: 'knowledge', label: `Knowledge (${brainState.knowledgeBase.length})` },
                    { id: 'social', label: `Inbox (${unreadCount})` },
                    { id: 'curiosity', label: `Curiosity (${queuedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === tab.id
                        ? 'bg-[#26262B] text-[#E3E3E3]'
                        : 'text-[#A1A1AA] hover:text-[#E3E3E3]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 max-h-80 overflow-y-auto">
              {activeTab === 'audit' && (
                <div className="divide-y divide-white/5">
                  {brainState.actionAudit.map((row) => (
                    <div key={row.id} className="py-3">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="font-mono text-xs font-medium text-[#E3E3E3]">
                          {row.action}
                        </span>
                        <span className="text-xs text-[#A1A1AA]">
                          {row.tier} · {row.outcome}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#A1A1AA]">{row.detail}</p>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'knowledge' && (
                <div className="divide-y divide-white/5">
                  {brainState.knowledgeBase.map((row) => (
                    <div key={row.id} className="py-3">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="text-sm font-medium text-[#E3E3E3]">{row.topic}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-[#A1A1AA] tabular-nums">
                            conf {row.confidence.toFixed(2)} · {row.hits} hits
                          </span>
                          <button
                            type="button"
                            onClick={() => onRunTranscript(`Jarvis, refresh ${row.topic}`)}
                            className="text-xs font-medium text-[#8AB4F8] transition-colors hover:text-[#AECBFA]"
                          >
                            Refresh
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#E3E3E3]">
                        {row.directAnswer || row.answer}
                      </p>
                      {row.personBio && (
                        <p className="mt-1 text-xs leading-relaxed text-[#8AB4F8]">
                          Bio: {row.personBio}
                        </p>
                      )}
                      {row.summary && row.summary !== (row.directAnswer || row.answer) && (
                        <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                          {row.summary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'social' && (
                <div className="divide-y divide-white/5">
                  {brainState.socialInbox.map((msg) => (
                    <div key={msg.id} className="py-3">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="text-sm font-medium text-[#E3E3E3]">
                          {msg.sender}
                          <span className="ml-2 text-xs font-normal text-[#A1A1AA]">
                            · {msg.app}
                          </span>
                        </span>
                        <span className="text-xs text-[#A1A1AA]">
                          {msg.read ? 'Read' : 'Unread'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#D4D4D8]">{msg.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'curiosity' && (
                <div className="divide-y divide-white/5">
                  {brainState.curiosityQueue.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-4 py-3">
                      <span className="text-sm text-[#E3E3E3]">{item.query}</span>
                      <span className="text-xs text-[#A1A1AA]">{item.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
