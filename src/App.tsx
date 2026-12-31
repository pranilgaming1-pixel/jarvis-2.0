/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadProjectZip } from './blueprint';
import { BlueprintView } from './components/BlueprintView';
import { OrbView } from './components/OrbView';
import { SimulatorView } from './components/SimulatorView';
import {
  STATE_LABELS,
  createInitialBrainState,
  executeMultiCommand,
  normalizeCommand,
  resolveConfirmationGate,
} from './engine/jarvisEngine';
import { stripRefreshPrefix } from './engine/answerExtractor';
import {
  applyLearnedKnowledge,
  buildBgLearnLog,
  searchWikipediaLive,
} from './engine/liveWebLearner';
import type {
  JarvisBrainState,
  LogEntry,
  LogTag,
  OpenedAppInfo,
  PendingConfirmation,
  VoiceState,
} from './engine/types';
import { speakBrowserText } from './hooks/useBrowserVoice';
import { useGeminiLiveVoice } from './hooks/useGeminiLiveVoice';

type ActiveView = 'orb' | 'simulator' | 'blueprint';

const STORAGE_KEY = 'jarvis_offline_brain_v1';

function loadBrainState(): JarvisBrainState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialBrainState();
    const parsed = JSON.parse(raw) as JarvisBrainState;
    if (
      Array.isArray(parsed.knowledgeBase) &&
      Array.isArray(parsed.curiosityQueue) &&
      Array.isArray(parsed.socialInbox) &&
      Array.isArray(parsed.actionAudit)
    ) {
      return parsed;
    }
  } catch {
    // Fall back to default seeded state if storage is malformed
  }
  return createInitialBrainState();
}

function timeStamp(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('orb');
  const [voiceState, setVoiceState] = useState<VoiceState>('WAKE_IDLE');
  const [statusLabel, setStatusLabel] = useState<string>(STATE_LABELS.WAKE_IDLE);
  const [rms, setRms] = useState<number>(0.04);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [brainState, setBrainState] = useState<JarvisBrainState>(() => loadBrainState());
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [lastReply, setLastReply] = useState<string | null>(null);
  const [openedApp, setOpenedApp] = useState<OpenedAppInfo | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [exporting, setExporting] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rmsRafRef = useRef<number>(0);
  const brainStateRef = useRef(brainState);
  const pendingRef = useRef(pendingConfirmation);
  const drainingRef = useRef(false);

  useEffect(() => {
    brainStateRef.current = brainState;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(brainState));
    } catch {
      // Ignore storage quota errors
    }
  }, [brainState]);

  useEffect(() => {
    pendingRef.current = pendingConfirmation;
  }, [pendingConfirmation]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      cancelAnimationFrame(rmsRafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const appendLogs = useCallback((entries: Array<{ tag: LogTag; message: string }>) => {
    const now = timeStamp();
    setLogs((prev) =>
      [
        ...entries.map((e, i) => ({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          tag: e.tag,
          message: e.message,
        })),
        ...prev,
      ].slice(0, 60)
    );
  }, []);

  const clearScheduledTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const animateAndSpeak = useCallback(
    (spokenText: string, nextGateLabel: string | null) => {
      clearScheduledTimers();
      setVoiceState('COMMAND_CAPTURE');
      setStatusLabel('Transcribing...');
      setRms(0.42);

      const t1 = window.setTimeout(() => {
        setVoiceState('LOCAL_TRANSCRIBE');
        setStatusLabel(STATE_LABELS.LOCAL_TRANSCRIBE);
        setRms(0.18);
      }, 260);

      const t2 = window.setTimeout(() => {
        setVoiceState('SPEAKING_LOCKED');
        setStatusLabel(STATE_LABELS.SPEAKING_LOCKED);
        setRms(0.68);
        setLastReply(spokenText);

        speakBrowserText(
          spokenText,
          undefined,
          () => {
            setVoiceState('WAKE_IDLE');
            setStatusLabel(
              nextGateLabel ? 'Awaiting confirmation...' : STATE_LABELS.WAKE_IDLE
            );
            setRms(micEnabled ? 0.08 : 0.04);
          }
        );
      }, 600);

      timersRef.current.push(t1, t2);
    },
    [micEnabled]
  );

  const drainCuriosityBackground = useCallback(async () => {
    if (drainingRef.current) return;
    const pendingItems = brainStateRef.current.curiosityQueue
      .filter((item) => item.status === 'queued')
      .slice(0, 5);
    if (pendingItems.length === 0) return;

    drainingRef.current = true;
    appendLogs([buildBgLearnLog('BG_LEARN_START', `pending=${pendingItems.length}`)]);
    try {
      for (const item of pendingItems) {
        const hit = await searchWikipediaLive(item.query);
        if (hit) {
          const updated = applyLearnedKnowledge(brainStateRef.current, item.query, hit);
          brainStateRef.current = updated;
          setBrainState(updated);
          appendLogs([
            buildBgLearnLog('BG_LEARN_DONE', `topic="${item.query}" provider=${hit.provider}`),
          ]);
        } else {
          appendLogs([buildBgLearnLog('BG_LEARN_ERR', `topic="${item.query}" unreachable`)]);
        }
      }
    } finally {
      drainingRef.current = false;
    }
  }, [appendLogs]);

  useEffect(() => {
    const startTimer = window.setTimeout(() => {
      void drainCuriosityBackground();
    }, 1500);
    const interval = window.setInterval(() => {
      void drainCuriosityBackground();
    }, 3 * 60 * 1000);
    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
    };
  }, [drainCuriosityBackground]);

  const handleRunTranscript = useCallback(
    (transcript: string) => {
      const normalized = normalizeCommand(transcript);
      const refreshCheck = stripRefreshPrefix(normalized);

      if (refreshCheck.forceRefresh) {
        clearScheduledTimers();
        setVoiceState('LOCAL_TRANSCRIBE');
        setStatusLabel('Researching online...');
        setRms(0.28);
        appendLogs([
          { tag: 'LOCAL_TRANSCRIPT', message: transcript },
          buildBgLearnLog('QA_CACHE_REFRESH', `query="${refreshCheck.cleanQuery}"`),
        ]);

        void (async () => {
          const hit = await searchWikipediaLive(refreshCheck.cleanQuery);
          if (hit) {
            const updated = applyLearnedKnowledge(
              brainStateRef.current,
              refreshCheck.cleanQuery,
              hit
            );
            brainStateRef.current = updated;
            setBrainState(updated);
            appendLogs([
              buildBgLearnLog(
                hit.usedFallback ? 'QA_EXTRACT_FALLBACK' : 'QA_EXTRACT_HIT',
                `provider=${hit.provider} answer="${hit.directAnswer}"`
              ),
              ...(hit.personBio
                ? [buildBgLearnLog('QA_BIO_HOP', `entity="${hit.entityName ?? ''}" bio="${hit.personBio}"`)]
                : []),
              { tag: 'ACTION_EXECUTED', message: `webLearn(${hit.provider})` },
            ]);
            animateAndSpeak(hit.directAnswer, null);
          } else {
            animateAndSpeak(
              `I could not refresh "${refreshCheck.cleanQuery}" right now.`,
              null
            );
          }
        })();
        return;
      }

      const result = executeMultiCommand(transcript, brainStateRef.current);
      const wasQueuedOffline = result.logs.some(
        (l) => l.tag === 'ACTION_EXECUTED' && l.message === 'curiosityQueue.enqueue'
      );

      if (wasQueuedOffline && result.steps.length === 1 && !result.pendingConfirmation) {
        const query = result.steps[0];
        clearScheduledTimers();
        setVoiceState('LOCAL_TRANSCRIBE');
        setStatusLabel('Researching online...');
        setRms(0.28);
        appendLogs([
          { tag: 'LOCAL_TRANSCRIPT', message: transcript },
          { tag: 'ROUTE', message: 'tier=tier3 action=live_web_research' },
        ]);

        void (async () => {
          const hit = await searchWikipediaLive(query);
          if (hit) {
            const updated = applyLearnedKnowledge(brainStateRef.current, query, hit);
            brainStateRef.current = updated;
            setBrainState(updated);
            appendLogs([
              buildBgLearnLog(
                hit.usedFallback ? 'QA_EXTRACT_FALLBACK' : 'QA_EXTRACT_HIT',
                `provider=${hit.provider} answer="${hit.directAnswer}"`
              ),
              ...(hit.personBio
                ? [buildBgLearnLog('QA_BIO_HOP', `entity="${hit.entityName ?? ''}" bio="${hit.personBio}"`)]
                : []),
              { tag: 'ACTION_EXECUTED', message: `webLearn(${hit.provider})` },
            ]);
            animateAndSpeak(hit.directAnswer, null);
          } else {
            brainStateRef.current = result.nextState;
            setBrainState(result.nextState);
            appendLogs(result.logs);
            animateAndSpeak(result.spokenLines.join(' '), null);
          }
        })();
        return;
      }

      brainStateRef.current = result.nextState;
      setBrainState(result.nextState);
      setPendingConfirmation(result.pendingConfirmation);
      setOpenedApp(result.openedApp ?? null);
      appendLogs(result.logs);

      const spoken = result.spokenLines.join(' ');
      animateAndSpeak(spoken, result.pendingConfirmation?.actionLabel ?? null);
    },
    [animateAndSpeak, appendLogs]
  );

  const handleResolveGate = useCallback(
    (reply: string) => {
      const currentPending = pendingRef.current;
      if (!currentPending) return;
      const result = resolveConfirmationGate(reply, currentPending, brainStateRef.current);
      setBrainState(result.nextState);
      setPendingConfirmation(result.pendingConfirmation);
      setOpenedApp(result.openedApp ?? null);
      appendLogs(result.logs);
      const spoken = result.spokenLines.join(' ');
      animateAndSpeak(spoken, result.pendingConfirmation?.actionLabel ?? null);
    },
    [animateAndSpeak, appendLogs]
  );

  const liveVoice = useGeminiLiveVoice({
    onRms: setRms,
  });

  const stopMicRms = useCallback(async () => {
    cancelAnimationFrame(rmsRafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    await audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setMicEnabled(false);
    setRms(0.04);
  }, []);

  const startMicRms = useCallback(async () => {
    if (micEnabled) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone API unavailable in this browser.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.fftSize);
      streamRef.current = stream;
      audioCtxRef.current = ctx;
      setMicEnabled(true);
      setMicError(null);

      let lastLog = performance.now();
      const pump = () => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sumSq += v * v;
        }
        const computed = Math.min(1, Math.sqrt(sumSq / data.length) * 3.2);
        setRms(computed);

        const now = performance.now();
        if (now - lastLog > 1000) {
          lastLog = now;
          appendLogs([{ tag: 'MIC_RMS', message: computed.toFixed(4) }]);
        }
        rmsRafRef.current = requestAnimationFrame(pump);
      };
      rmsRafRef.current = requestAnimationFrame(pump);
      return true;
    } catch {
      setMicError('Microphone permission denied — use simulated phrases below.');
      setMicEnabled(false);
      return false;
    }
  }, [appendLogs, micEnabled]);

  const handleToggleMic = async () => {
    if (micEnabled) {
      await stopMicRms();
      return;
    }
    await startMicRms();
  };

  const handleOrbClick = async () => {
    if (liveVoice.active) {
      liveVoice.stop();
    } else {
      await stopMicRms();
      await liveVoice.start();
    }
  };

  const handleResetBrain = () => {
    clearScheduledTimers();
    const fresh = createInitialBrainState();
    setBrainState(fresh);
    setPendingConfirmation(null);
    setLastReply(null);
    setOpenedApp(null);
    setLogs([]);
    setVoiceState('WAKE_IDLE');
    setStatusLabel(STATE_LABELS.WAKE_IDLE);
    setRms(0.04);
  };

  const handleExportZip = async () => {
    setExporting(true);
    try {
      await downloadProjectZip();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#131314] text-[#E3E3E3]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#131314]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveView('orb')}
            className="text-sm font-semibold tracking-[0.06em] text-[#E3E3E3] sm:text-base whitespace-nowrap shrink-0"
          >
            JARVIS
          </button>

          <nav className="flex items-center gap-3.5 sm:gap-6" aria-label="Primary">
            {(
              [
                { id: 'orb', label: 'Orb' },
                { id: 'simulator', label: 'Simulator' },
                { id: 'blueprint', label: 'Blueprint' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`border-b-2 py-1 text-xs font-medium transition-colors sm:text-sm whitespace-nowrap shrink-0 ${
                  activeView === item.id
                    ? 'border-[#7B61FF] text-[#E3E3E3]'
                    : 'border-transparent text-[#A1A1AA] hover:text-[#E3E3E3]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleExportZip}
            disabled={exporting}
            aria-label="Export ZIP"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E3E3E3] px-3 text-xs font-semibold text-[#131314] transition-colors hover:bg-white disabled:opacity-60 sm:min-h-[38px] sm:gap-2 sm:px-4 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{exporting ? 'Exporting...' : 'Export ZIP'}</span>
            <span className="sm:hidden">{exporting ? '...' : 'ZIP'}</span>
          </button>
        </div>
      </header>

      <main>
        {activeView === 'orb' && (
          <OrbView
            rms={rms}
            liveState={liveVoice.state}
            liveActive={liveVoice.active}
            liveVoiceName={liveVoice.voiceName}
            onLiveVoiceChange={liveVoice.setVoiceName}
            liveInputTranscript={liveVoice.inputTranscript}
            liveOutputTranscript={liveVoice.outputTranscript}
            liveSearchingQuery={liveVoice.searchingQuery}
            liveSources={liveVoice.sources}
            liveError={liveVoice.error}
            liveConfigured={liveVoice.configured}
            onOrbClick={() => void handleOrbClick()}
            onLiveSendText={liveVoice.sendText}
          />
        )}

        {activeView === 'simulator' && (
          <SimulatorView
            voiceState={voiceState}
            statusLabel={statusLabel}
            rms={rms}
            micEnabled={micEnabled}
            micError={micError}
            brainState={brainState}
            pendingConfirmation={pendingConfirmation}
            lastReply={lastReply}
            openedApp={openedApp}
            logs={logs}
            onToggleMic={handleToggleMic}
            onRunTranscript={handleRunTranscript}
            onResolveGate={handleResolveGate}
            onResetBrain={handleResetBrain}
          />
        )}

        {activeView === 'blueprint' && <BlueprintView />}
      </main>
    </div>
  );
}
