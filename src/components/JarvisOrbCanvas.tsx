import { useEffect, useRef } from 'react';
import type { VoiceState } from '../engine/types';

interface JarvisOrbCanvasProps {
  voiceState: VoiceState;
  rms: number;
  size?: number;
}

export function JarvisOrbCanvas({ voiceState, rms, size = 320 }: JarvisOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VoiceState>(voiceState);
  const rmsRef = useRef<number>(rms);
  const smoothRmsRef = useRef<number>(rms);

  useEffect(() => {
    stateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    rmsRef.current = rms;
  }, [rms]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let angle = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const currentState = stateRef.current;
      const targetRms = Math.max(0, Math.min(1, rmsRef.current));
      smoothRmsRef.current += (targetRms - smoothRmsRef.current) * 0.14;
      const energy = smoothRmsRef.current;

      const speed =
        currentState === 'WAKE_IDLE'
          ? 0.52
          : currentState === 'COMMAND_CAPTURE'
            ? 1.55
            : currentState === 'LOCAL_TRANSCRIBE'
              ? 2.25
              : 1.25;

      if (!reducedMotion) {
        angle += dt * speed;
      }

      const cx = size / 2;
      const cy = size / 2;

      const baseRadius =
        currentState === 'WAKE_IDLE'
          ? size * 0.255
          : currentState === 'COMMAND_CAPTURE'
            ? size * 0.285
            : currentState === 'LOCAL_TRANSCRIBE'
              ? size * 0.268
              : size * 0.295;

      const breathe = reducedMotion ? 0 : Math.sin(angle * 1.45) * (size * 0.014);
      const rmsBoost = energy * (size * 0.068);
      const radius = Math.max(size * 0.22, Math.min(size * 0.37, baseRadius + breathe + rmsBoost));

      ctx.clearRect(0, 0, size, size);

      // Ambient radial halo matching the orb sweep hues
      const haloGrad = ctx.createRadialGradient(cx, cy, radius * 0.45, cx, cy, radius * 1.65);
      const haloAlpha =
        currentState === 'WAKE_IDLE'
          ? 0.26 + energy * 0.18
          : currentState === 'COMMAND_CAPTURE'
            ? 0.4 + energy * 0.22
            : currentState === 'LOCAL_TRANSCRIBE'
              ? 0.34
              : 0.44 + energy * 0.18;
      haloGrad.addColorStop(0, `rgba(123, 97, 255, ${haloAlpha})`);
      haloGrad.addColorStop(0.5, `rgba(66, 133, 244, ${haloAlpha * 0.55})`);
      haloGrad.addColorStop(1, 'rgba(19, 19, 20, 0)');

      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Secondary rotating outer ring for state feedback during processing/speaking
      if (currentState === 'LOCAL_TRANSCRIBE' || currentState === 'SPEAKING_LOCKED') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-angle * 1.1);
        ctx.beginPath();
        const ringR = radius + 12 + energy * 10;
        ctx.arc(0, 0, ringR, 0, Math.PI * 1.4);
        ctx.strokeStyle =
          currentState === 'SPEAKING_LOCKED'
            ? 'rgba(224, 102, 166, 0.55)'
            : 'rgba(66, 133, 244, 0.5)';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      // Clip to organic morphing orb contour and paint seamless liquid radial gradients
      ctx.save();
      ctx.beginPath();
      const lobes = 64;
      const wobbleAmp =
        reducedMotion
          ? 0
          : (currentState === 'COMMAND_CAPTURE' ? 4.5 : currentState === 'SPEAKING_LOCKED' ? 6 : 2) +
            energy * 9;
      for (let i = 0; i <= lobes; i++) {
        const theta = (i / lobes) * Math.PI * 2;
        const wobble =
          Math.sin(theta * 3 + angle * 2.0) * wobbleAmp * 0.55 +
          Math.cos(theta * 4 - angle * 1.4) * wobbleAmp * 0.45;
        const r = radius + wobble;
        const x = cx + Math.cos(theta) * r;
        const y = cy + Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.clip();

      // Deep indigo-blue base fill
      ctx.fillStyle = '#3348C9';
      ctx.fillRect(cx - radius - 24, cy - radius - 24, (radius + 24) * 2, (radius + 24) * 2);

      // Rotating seamless color fields (no hard conic seam)
      const blobs = [
        { ox: 0.42, oy: -0.34, r: 1.05, c0: 'rgba(66, 133, 244, 0.96)', phase: 0 },
        { ox: -0.45, oy: 0.25, r: 1.0, c0: 'rgba(123, 97, 255, 0.95)', phase: 2.1 },
        { ox: 0.16, oy: -0.48, r: 0.92, c0: 'rgba(224, 102, 166, 0.92)', phase: 4.1 },
        { ox: -0.18, oy: 0.44, r: 0.85, c0: 'rgba(86, 196, 255, 0.82)', phase: 5.2 },
      ];

      ctx.globalCompositeOperation = 'screen';
      for (const blob of blobs) {
        const bx = cx + Math.cos(angle + blob.phase) * radius * Math.hypot(blob.ox, blob.oy) * 0.85;
        const by = cy + Math.sin(angle * 0.9 + blob.phase) * radius * Math.hypot(blob.ox, blob.oy) * 0.85;
        const br = radius * blob.r;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, blob.c0);
        bg.addColorStop(0.55, blob.c0.replace(/0\.\d+\)/, '0.45)'));
        bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      // Soft inner specular sheen and rim vignette for volumetric depth
      const coreGrad = ctx.createRadialGradient(
        cx - radius * 0.24,
        cy - radius * 0.28,
        radius * 0.05,
        cx,
        cy,
        radius * 1.05
      );
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
      coreGrad.addColorStop(0.38, 'rgba(255, 255, 255, 0.05)');
      coreGrad.addColorStop(0.84, 'rgba(19, 19, 20, 0.06)');
      coreGrad.addColorStop(1, 'rgba(19, 19, 20, 0.32)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="jarvis-orb-canvas"
      style={{ width: size, height: size }}
      className="block select-none"
      aria-hidden="true"
    />
  );
}
