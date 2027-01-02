import { useCallback, useEffect, useRef, useState } from 'react';
import {
  attemptNavigate,
  findPhoneApp,
  findPhoneSetting,
  getAppLaunchUrls,
  getBrowserBatteryStatus,
  getCustomPackageLaunchUrl,
  getSettingLaunchUrl,
  setBrowserTorch,
  triggerVibrate,
  type PhoneActionResult,
} from '../engine/phoneActions';
import type { SkydiveCursor, SkydiveHighlight } from '../components/SkydiveOverlay';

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
  const [phoneActions, setPhoneActions] = useState<PhoneActionResult[]>([]);
  const [skydiveActive, setSkydiveActive] = useState<boolean>(false);
  const [skydiveCaption, setSkydiveCaption] = useState<string>('');
  const [skydiveHighlights, setSkydiveHighlights] = useState<SkydiveHighlight[]>([]);
  const [skydiveCursor, setSkydiveCursor] = useState<SkydiveCursor>({
    xNorm: 0.5,
    yNorm: 0.5,
    visible: false,
    rippleId: 0,
  });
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

  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const skydiveActiveRef = useRef<boolean>(false);
  const cursorRippleSeqRef = useRef<number>(0);
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const toolExecutingRef = useRef<boolean>(false);
  const activeToolCountRef = useRef<number>(0);
  const toolGenerationRef = useRef<number>(0);
  const stopSkydiveRef = useRef<() => void>(() => {});
  const startSkydiveRef = useRef<() => Promise<boolean>>(async () => false);
  const startRef = useRef<() => Promise<void>>(async () => {});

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

  const clearPendingGestureTimers = useCallback(() => {
    for (const timer of pendingTimersRef.current) {
      clearTimeout(timer);
    }
    pendingTimersRef.current.clear();
  }, []);

  const hideCursor = useCallback(() => {
    clearPendingGestureTimers();
    if (mountedRef.current) {
      setSkydiveCursor((prev) => ({ ...prev, visible: false }));
    }
  }, [clearPendingGestureTimers]);

  const moveCursor = useCallback((xNorm: number, yNorm: number, ripple = false) => {
    const cx = Math.max(0, Math.min(1, xNorm));
    const cy = Math.max(0, Math.min(1, yNorm));
    if (!mountedRef.current) return;
    if (ripple) {
      cursorRippleSeqRef.current += 1;
    }
    const nextRippleId = ripple ? cursorRippleSeqRef.current : 0;
    setSkydiveCursor((prev) => ({
      xNorm: cx,
      yNorm: cy,
      visible: true,
      rippleId: ripple ? nextRippleId : prev.rippleId,
    }));
  }, []);

  const stopScreenCapture = useCallback(() => {
    clearPendingGestureTimers();
    if (screenTimerRef.current !== null) {
      clearInterval(screenTimerRef.current);
      screenTimerRef.current = null;
    }

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
    }

    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
      screenVideoRef.current = null;
    }

    screenCanvasRef.current = null;
    skydiveActiveRef.current = false;

    if (mountedRef.current) {
      setSkydiveActive(false);
      setSkydiveCaption('');
      setSkydiveHighlights([]);
      setSkydiveCursor((prev) => ({ ...prev, visible: false }));
    }
  }, [clearPendingGestureTimers]);

  const stopSkydive = useCallback(() => {
    toolGenerationRef.current += 1;
    activeToolCountRef.current = 0;
    toolExecutingRef.current = false;
    stopScreenCapture();
    stopPlayback();
    searchingRef.current = false;

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'instant_stop' }));
    }

    if (mountedRef.current) {
      setSearchingQuery(null);
      setState((prev) => (prev === 'speaking' || prev === 'searching' ? 'listening' : prev));
    }
  }, [stopPlayback, stopScreenCapture]);

  const startSkydive = useCallback(async (): Promise<boolean> => {
    if (skydiveActiveRef.current) return true;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (mountedRef.current) {
        setError('Live screen sharing is not supported in this browser.');
      }
      return false;
    }

    let displayStream: MediaStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 2, max: 5 } },
        audio: false,
      });
    } catch {
      if (mountedRef.current) {
        setSkydiveCaption('');
      }
      return false;
    }

    const videoTrack = displayStream.getVideoTracks()[0];
    if (!videoTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      return false;
    }

    const video = document.createElement('video');
    video.srcObject = displayStream;
    video.muted = true;
    video.playsInline = true;
    try {
      await video.play();
    } catch {
      // Video will still render once metadata settles
    }

    const canvas = document.createElement('canvas');
    screenStreamRef.current = displayStream;
    screenVideoRef.current = video;
    screenCanvasRef.current = canvas;
    skydiveActiveRef.current = true;

    if (mountedRef.current) {
      setError(null);
      setSkydiveActive(true);
      setSkydiveCaption('Watching screen (~1 FPS)...');
      setSkydiveHighlights([]);
    }

    videoTrack.onended = () => {
      stopSkydiveRef.current();
    };

    const sendCurrentFrame = () => {
      if (!skydiveActiveRef.current) return;
      const ws = wsRef.current;
      const v = screenVideoRef.current;
      const c = screenCanvasRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !v || !c) return;
      if (v.videoWidth === 0 || v.videoHeight === 0) return;

      const maxWidth = 720;
      const scale = v.videoWidth > maxWidth ? maxWidth / v.videoWidth : 1;
      const targetW = Math.max(1, Math.round(v.videoWidth * scale));
      const targetH = Math.max(1, Math.round(v.videoHeight * scale));
      if (c.width !== targetW) c.width = targetW;
      if (c.height !== targetH) c.height = targetH;

      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, targetW, targetH);

      const dataUrl = c.toDataURL('image/jpeg', 0.6);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      const base64 = dataUrl.slice(commaIdx + 1);
      if (base64.length === 0 || base64.length > 900_000) return;

      ws.send(JSON.stringify({ type: 'screen_frame', data: base64 }));
    };

    // Send first frame promptly, then ~1 FPS
    setTimeout(sendCurrentFrame, 250);
    screenTimerRef.current = setInterval(sendCurrentFrame, 1000);

    // If Live Voice isn't connected yet, start it automatically
    if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
      if (mountedRef.current) {
        setSkydiveCaption('Connecting Live Voice...');
      }
      void startRef.current();
    }

    return true;
  }, []);

  useEffect(() => {
    stopSkydiveRef.current = stopSkydive;
    startSkydiveRef.current = startSkydive;
  }, [startSkydive, stopSkydive]);

  const teardown = useCallback(() => {
    toolGenerationRef.current += 1;
    activeToolCountRef.current = 0;
    toolExecutingRef.current = false;
    stopScreenCapture();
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
  }, [stopPlayback, stopScreenCapture]);

  const stop = useCallback(() => {
    teardown();
    if (mountedRef.current) {
      setSearchingQuery(null);
      setState('idle');
    }
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  const recordPhoneAction = useCallback((action: PhoneActionResult) => {
    if (!mountedRef.current) return;
    setPhoneActions((prev) => [action, ...prev].slice(0, 4));
  }, []);

  const dismissPhoneAction = useCallback((id: string) => {
    setPhoneActions((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const executeServerPhoneAction = useCallback(
    async (
      callId: string,
      actionName: string,
      args: Record<string, unknown>,
      socket: WebSocket
    ) => {
      const sendToolResult = (result: Record<string, unknown>) => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'tool_result', callId, result }));
        }
      };

      const gen = toolGenerationRef.current;
      activeToolCountRef.current += 1;
      toolExecutingRef.current = true;

      try {
        if (actionName === 'stop_skydive') {
          stopSkydiveRef.current();
          sendToolResult({ ok: true, status: 'stopped', message: 'Skydive stopped and overlay cleared.' });
          return;
        }

        if (gen !== toolGenerationRef.current) {
          sendToolResult({ cancelled: true, reason: 'instant_stop_override' });
          return;
        }

        if (actionName === 'start_skydive') {
          const started = await startSkydiveRef.current();
          sendToolResult({
            ok: started,
            message: started
              ? 'Skydive live screen stream started at ~1 FPS with floating STOP overlay.'
              : 'Screen sharing permission was declined or unavailable.',
          });
          return;
        }

        if (actionName === 'highlight_element') {
          const xNorm = Number(args.x_norm ?? 0.5);
          const yNorm = Number(args.y_norm ?? 0.5);
          const label = typeof args.label === 'string' ? args.label.trim().slice(0, 60) : '';
          const clampedX = Number.isFinite(xNorm) ? Math.max(0, Math.min(1, xNorm)) : 0.5;
          const clampedY = Number.isFinite(yNorm) ? Math.max(0, Math.min(1, yNorm)) : 0.5;
          if (mountedRef.current) {
            setSkydiveHighlights((prev) => [
              ...prev.slice(-4),
              { id: `${callId}_${Date.now()}`, xNorm: clampedX, yNorm: clampedY, label },
            ]);
            if (label) setSkydiveCaption(label);
          }
          sendToolResult({ ok: true, x_norm: clampedX, y_norm: clampedY, label });
          return;
        }

        if (actionName === 'clear_annotations') {
          if (mountedRef.current) {
            setSkydiveHighlights([]);
            if (skydiveActiveRef.current) {
              setSkydiveCaption('Watching screen (~1 FPS)...');
            }
          }
          sendToolResult({ ok: true, cleared: true });
          return;
        }

        const sleepCancellable = (ms: number): Promise<boolean> =>
          new Promise((resolve) => {
            const timer = setTimeout(() => {
              pendingTimersRef.current.delete(timer);
              resolve(gen === toolGenerationRef.current);
            }, ms);
            pendingTimersRef.current.add(timer);
          });

        if (actionName === 'tap_point') {
          const xNorm = Number(args.x_norm ?? 0.5);
          const yNorm = Number(args.y_norm ?? 0.5);
          if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm) || xNorm < 0 || xNorm > 1 || yNorm < 0 || yNorm > 1) {
            sendToolResult({ result: 'error: x_norm and y_norm must be between 0.0 and 1.0' });
            return;
          }
          const px = Math.round(xNorm * window.innerWidth);
          const py = Math.round(yNorm * window.innerHeight);

          moveCursor(xNorm, yNorm, false);
          if (mountedRef.current) setSkydiveCaption(`Tap (${px}, ${py})`);
          if (!(await sleepCancellable(280))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          moveCursor(xNorm, yNorm, true);

          const target = document.elementFromPoint(px, py) as HTMLElement | null;
          if (target && target !== document.body && target !== document.documentElement) {
            target.click();
          }

          sendToolResult({ result: 'ok' });
          return;
        }

        if (actionName === 'double_tap') {
          const xNorm = Number(args.x_norm ?? 0.5);
          const yNorm = Number(args.y_norm ?? 0.5);
          if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm) || xNorm < 0 || xNorm > 1 || yNorm < 0 || yNorm > 1) {
            sendToolResult({ result: 'error: x_norm and y_norm must be between 0.0 and 1.0' });
            return;
          }
          const px = Math.round(xNorm * window.innerWidth);
          const py = Math.round(yNorm * window.innerHeight);

          moveCursor(xNorm, yNorm, false);
          if (mountedRef.current) setSkydiveCaption(`Double tap (${px}, ${py})`);
          if (!(await sleepCancellable(280))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          const target = document.elementFromPoint(px, py) as HTMLElement | null;
          moveCursor(xNorm, yNorm, true);
          if (target && target !== document.body && target !== document.documentElement) {
            target.click();
          }
          if (!(await sleepCancellable(100))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          moveCursor(xNorm, yNorm, true);
          if (target && target !== document.body && target !== document.documentElement) {
            target.click();
            target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: px, clientY: py }));
          }

          sendToolResult({ result: 'ok' });
          return;
        }

        if (actionName === 'long_press') {
          const xNorm = Number(args.x_norm ?? 0.5);
          const yNorm = Number(args.y_norm ?? 0.5);
          const durationMs = Math.max(300, Math.min(5000, Number(args.duration_ms ?? 600) || 600));
          if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm) || xNorm < 0 || xNorm > 1 || yNorm < 0 || yNorm > 1) {
            sendToolResult({ result: 'error: x_norm and y_norm must be between 0.0 and 1.0' });
            return;
          }
          const px = Math.round(xNorm * window.innerWidth);
          const py = Math.round(yNorm * window.innerHeight);

          moveCursor(xNorm, yNorm, false);
          if (mountedRef.current) setSkydiveCaption(`Long press (${durationMs}ms)`);
          if (!(await sleepCancellable(280))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          moveCursor(xNorm, yNorm, true);
          const target = document.elementFromPoint(px, py) as HTMLElement | null;
          if (target) {
            target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: px, clientY: py }));
          }
          if (!(await sleepCancellable(durationMs))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          if (target) {
            target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: px, clientY: py }));
            target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: px, clientY: py }));
          }

          sendToolResult({ result: 'ok' });
          return;
        }

        if (actionName === 'drag_or_swipe') {
          const x1 = Number(args.x1 ?? 0.5);
          const y1 = Number(args.y1 ?? 0.7);
          const x2 = Number(args.x2 ?? 0.5);
          const y2 = Number(args.y2 ?? 0.3);
          const durationMs = Math.max(100, Math.min(3000, Number(args.duration_ms ?? 350) || 350));
          if (
            !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2) ||
            x1 < 0 || x1 > 1 || y1 < 0 || y1 > 1 || x2 < 0 || x2 > 1 || y2 < 0 || y2 > 1
          ) {
            sendToolResult({ result: 'error: x1, y1, x2, y2 must be between 0.0 and 1.0' });
            return;
          }

          moveCursor(x1, y1, false);
          if (mountedRef.current) setSkydiveCaption('Swiping screen...');
          if (!(await sleepCancellable(220))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }
          moveCursor(x2, y2, true);
          const dx = (x1 - x2) * window.innerWidth;
          const dy = (y1 - y2) * window.innerHeight;
          window.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
          if (!(await sleepCancellable(durationMs))) {
            sendToolResult({ result: 'cancelled: instant_stop' });
            return;
          }

          sendToolResult({ result: 'ok' });
          return;
        }

        if (actionName === 'type_text') {
          const text = typeof args.text === 'string' ? args.text : '';
          const pressEnter = args.press_enter === true;
          const active = document.activeElement;
          let typed = false;
          if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
            const proto =
              active instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) {
              setter.call(active, text);
            } else {
              active.value = text;
            }
            active.dispatchEvent(new Event('input', { bubbles: true }));
            typed = true;
            if (pressEnter) {
              active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
              active.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
              active.form?.requestSubmit();
            }
          }
          if (mountedRef.current && text) {
            setSkydiveCaption(`Type: ${text.slice(0, 28)}`);
          }
          sendToolResult({
            result: typed
              ? 'ok'
              : 'error: no editable input field focused in this tab',
          });
          return;
        }

        if (actionName === 'scroll_screen') {
          const direction =
            typeof args.direction === 'string' ? args.direction.toLowerCase().trim() : 'down';
          const deltaY = direction === 'up' ? -420 : direction === 'down' ? 420 : 0;
          const deltaX = direction === 'left' ? -320 : direction === 'right' ? 320 : 0;
          window.scrollBy({ top: deltaY, left: deltaX, behavior: 'smooth' });
          if (mountedRef.current) {
            setSkydiveCaption(`Scroll ${direction}`);
          }
          sendToolResult({
            ok: true,
            direction,
            note: 'Scrolled current page. Cross-app scrolling runs via AccessibilityService in the Android APK.',
          });
          return;
        }

        if (actionName === 'open_phone_app') {
          const appName = typeof args.app_name === 'string' ? args.app_name.trim() : '';
          const searchQuery =
            typeof args.search_query === 'string' ? args.search_query.trim() : undefined;
          const match = findPhoneApp(appName);
          if (match) {
            const { launchUrl, fallbackUrl } = getAppLaunchUrls(match, searchQuery);
            attemptNavigate(launchUrl);
            recordPhoneAction({
              id: callId,
              kind: 'app',
              title: searchQuery ? `Open ${match.label}: "${searchQuery}"` : `Open ${match.label}`,
              detail: match.pkg,
              launchUrl,
              fallbackUrl,
              status: 'ready',
              timestamp: Date.now(),
            });
            sendToolResult({
              ok: true,
              app: match.label,
              package: match.pkg,
              note: `Triggered launch for ${match.label} and showed an Open button on screen.`,
            });
            return;
          }

          const custom = getCustomPackageLaunchUrl(appName);
          attemptNavigate(custom.launchUrl);
          recordPhoneAction({
            id: callId,
            kind: 'app',
            title: `Open ${appName}`,
            detail: 'Android app intent / Play Store fallback',
            launchUrl: custom.launchUrl,
            fallbackUrl: custom.fallbackUrl,
            status: 'ready',
            timestamp: Date.now(),
          });
          sendToolResult({
            ok: true,
            app: appName,
            note: `Displayed launch button for ${appName}.`,
          });
          return;
        }

        if (actionName === 'open_phone_setting') {
          const settingName = typeof args.setting_name === 'string' ? args.setting_name.trim() : '';
          const setting = findPhoneSetting(settingName);
          const launchUrl = getSettingLaunchUrl(setting);
          attemptNavigate(launchUrl);
          recordPhoneAction({
            id: callId,
            kind: 'setting',
            title: `Open ${setting.label} Settings`,
            detail: setting.description,
            launchUrl,
            status: 'ready',
            timestamp: Date.now(),
          });
          sendToolResult({
            ok: true,
            setting: setting.label,
            action: setting.action,
            note: `Triggered ${setting.label} settings intent. If the mobile browser paused navigation, tap the ${setting.label} card below the orb.`,
          });
          return;
        }

        if (actionName === 'control_phone_hardware') {
          const hwAction = typeof args.action === 'string' ? args.action.toLowerCase().trim() : '';
          const value = typeof args.value === 'string' ? args.value.trim() : '';
          const message = typeof args.message === 'string' ? args.message.trim() : '';

          if (hwAction === 'torch_on' || hwAction === 'torch_off') {
            const turnOn = hwAction === 'torch_on';
            const res = await setBrowserTorch(turnOn);
            recordPhoneAction({
              id: callId,
              kind: 'hardware',
              title: turnOn ? 'Flashlight On' : 'Flashlight Off',
              detail: res.message,
              status: res.ok ? 'done' : 'unsupported',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: res.ok, message: res.message });
            return;
          }

          if (hwAction === 'battery_status') {
            const res = await getBrowserBatteryStatus();
            recordPhoneAction({
              id: callId,
              kind: 'hardware',
              title: res.ok ? `Battery: ${res.level}%` : 'Battery Status',
              detail: res.message,
              status: res.ok ? 'done' : 'unsupported',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: res.ok, level: res.level, charging: res.charging, message: res.message });
            return;
          }

          if (hwAction === 'vibrate') {
            const res = triggerVibrate();
            recordPhoneAction({
              id: callId,
              kind: 'hardware',
              title: 'Vibrate Phone',
              detail: res.message,
              status: res.ok ? 'done' : 'unsupported',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: res.ok, message: res.message });
            return;
          }

          if (hwAction === 'dial_number') {
            const digits = value.replace(/[^0-9+*#]/g, '');
            const url = `tel:${digits}`;
            if (digits) attemptNavigate(url);
            recordPhoneAction({
              id: callId,
              kind: 'dial',
              title: digits ? `Dial ${digits}` : 'Open Dialer',
              detail: 'Opens the phone dialer',
              launchUrl: digits ? url : 'tel:',
              status: 'ready',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: true, number: digits, message: `Opened dialer for ${digits || 'phone'}.` });
            return;
          }

          if (hwAction === 'send_sms') {
            const digits = value.replace(/[^0-9+*#]/g, '');
            const url = message
              ? `sms:${digits}?body=${encodeURIComponent(message)}`
              : `sms:${digits}`;
            attemptNavigate(url);
            recordPhoneAction({
              id: callId,
              kind: 'sms',
              title: digits ? `Message ${digits}` : 'Open Messages',
              detail: message || 'Opens SMS composer',
              launchUrl: url,
              status: 'ready',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: true, message: 'Opened SMS composer.' });
            return;
          }

          if (hwAction === 'open_url' && value) {
            const normalized =
              value.startsWith('http://') || value.startsWith('https://')
                ? value
                : `https://${value}`;
            attemptNavigate(normalized);
            recordPhoneAction({
              id: callId,
              kind: 'url',
              title: `Open ${value}`,
              detail: normalized,
              launchUrl: normalized,
              fallbackUrl: normalized,
              status: 'ready',
              timestamp: Date.now(),
            });
            sendToolResult({ ok: true, url: normalized });
            return;
          }

          sendToolResult({ ok: false, message: `Unsupported phone action: ${hwAction}` });
        }
      } catch {
        sendToolResult({ ok: false, message: 'Phone action could not be completed.' });
      } finally {
        activeToolCountRef.current = Math.max(0, activeToolCountRef.current - 1);
        toolExecutingRef.current = activeToolCountRef.current > 0;
      }
    },
    [moveCursor, recordPhoneAction]
  );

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
        if (toolExecutingRef.current) return;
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
        if (
          (skydiveActiveRef.current || toolExecutingRef.current) &&
          /\b(stop|cancel|abort)\b/i.test(msg.text)
        ) {
          stopSkydiveRef.current();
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
      } else if (msg.type === 'phone_action' && typeof msg.callId === 'string' && typeof msg.action === 'string') {
        const args =
          msg.args && typeof msg.args === 'object'
            ? (msg.args as Record<string, unknown>)
            : {};
        void executeServerPhoneAction(msg.callId, msg.action, args, ws);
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
  }, [executeServerPhoneAction, schedulePcm24k, stopPlayback, teardown, voiceName]);

  useEffect(() => {
    startRef.current = start;
  }, [start]);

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
    phoneActions,
    recordPhoneAction,
    dismissPhoneAction,
    skydiveActive,
    skydiveCaption,
    skydiveHighlights,
    skydiveCursor,
    moveCursor,
    hideCursor,
    startSkydive,
    stopSkydive,
    error,
    start,
    stop,
    sendText,
  };
}
