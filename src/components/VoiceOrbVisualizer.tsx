"use client";

import { useEffect, useRef } from "react";
import type { LiveVoiceAudioEngine } from "@/lib/audio/liveAudioBridge";

export type LiveConnectionState =
  | "connecting"
  | "connected"
  | "fallback"
  | "error";

interface VoiceOrbVisualizerProps {
  engine: LiveVoiceAudioEngine | null;
  connectionState: LiveConnectionState;
  isMicActive: boolean;
  isPersonaSpeaking: boolean;
  frustration: number;
  personaName: string;
  voiceName: string;
}

export function VoiceOrbVisualizer({
  engine,
  connectionState,
  isMicActive,
  isPersonaSpeaking,
  frustration,
  personaName,
  voiceName,
}: VoiceOrbVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    engine,
    connectionState,
    isMicActive,
    isPersonaSpeaking,
    frustration,
  });
  stateRef.current = {
    engine,
    connectionState,
    isMicActive,
    isPersonaSpeaking,
    frustration,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let rafId = 0;
    let smoothedLevel = 0.04;
    let phase = 0;

    const draw = () => {
      const {
        engine: curEngine,
        connectionState: curConn,
        isMicActive: curMic,
        isPersonaSpeaking: curSpeaking,
        frustration: curFrust,
      } = stateRef.current;

      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.round(rect.width || 480));
      const height = Math.max(120, Math.round(rect.height || 144));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const levels = curEngine?.getLevels();
        const inLvl = levels?.inputLevel ?? 0;
        const outLvl = levels?.outputLevel ?? 0;
        const activeLvl = curSpeaking
          ? Math.max(0.18, outLvl * 2.2)
          : curMic && inLvl > 0.02
            ? Math.min(1, inLvl * 2.6)
            : curConn === "connected"
              ? 0.06
              : 0.03;

        smoothedLevel = smoothedLevel * 0.84 + activeLvl * 0.16;
        phase += 0.035 + smoothedLevel * 0.09;

        const cx = width * 0.5;
        const cy = height * 0.5;
        const baseRadius = Math.min(width, height) * 0.25;
        const frustRatio = Math.min(1, Math.max(0, curFrust / 100));

        // Color palette adapts smoothly between persona indigo/rose, mic emerald/cyan, and calm slate
        const userDominant = curMic && !curSpeaking && inLvl > outLvl;
        const primaryRgb = userDominant
          ? "34, 211, 238"
          : frustRatio > 0.65 && curSpeaking
            ? "244, 63, 94"
            : "99, 102, 241";
        const secondaryRgb = userDominant ? "16, 185, 129" : "56, 189, 248";

        // Outer ambient halo
        const haloRadius = baseRadius * (1.85 + smoothedLevel * 0.75);
        const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.25, cx, cy, haloRadius);
        halo.addColorStop(0, `rgba(${primaryRgb}, ${0.32 + smoothedLevel * 0.28})`);
        halo.addColorStop(0.55, `rgba(${secondaryRgb}, ${0.12 + smoothedLevel * 0.12})`);
        halo.addColorStop(1, "rgba(9, 9, 11, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        // Radial harmonic equalizer spokes around the orb
        const spokes = 36;
        const bins = levels?.frequencyBins;
        ctx.lineCap = "round";
        for (let i = 0; i < spokes; i += 1) {
          const angle = (i / spokes) * Math.PI * 2 + phase * 0.22;
          const binVal = bins && bins.length > 0 ? bins[i % bins.length] / 255 : 0;
          const syntheticWave = 0.5 + 0.5 * Math.sin(phase * 1.4 + i * 0.45);
          const magnitude =
            binVal > 0.02
              ? binVal * 0.9
              : smoothedLevel * (0.35 + syntheticWave * 0.65);

          const rInner = baseRadius * 0.92;
          const rOuter = rInner + 4 + magnitude * 22;
          ctx.strokeStyle = `rgba(${i % 2 === 0 ? primaryRgb : secondaryRgb}, ${0.28 + magnitude * 0.5})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
          ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
          ctx.stroke();
        }

        // Three layered harmonic waveform ribbons across the backdrop
        const ribbonConfigs = [
          { amp: 14, freq: 0.024, speed: 1.0, alpha: 0.55, rgb: primaryRgb },
          { amp: 10, freq: 0.036, speed: -1.35, alpha: 0.42, rgb: secondaryRgb },
          { amp: 7, freq: 0.017, speed: 0.75, alpha: 0.28, rgb: primaryRgb },
        ];
        for (const r of ribbonConfigs) {
          ctx.beginPath();
          for (let x = 0; x <= width; x += 6) {
            const normX = (x - cx) / (width * 0.5);
            const envelope = Math.max(0, 1 - normX * normX);
            const y =
              cy +
              Math.sin(x * r.freq + phase * r.speed) *
                r.amp *
                (0.25 + smoothedLevel * 1.8) *
                envelope;
            if (x === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.strokeStyle = `rgba(${r.rgb}, ${r.alpha})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Core bioluminescent orb
        const coreR = baseRadius * (0.68 + smoothedLevel * 0.24 + Math.sin(phase) * 0.04);
        const coreGrad = ctx.createRadialGradient(
          cx - coreR * 0.25,
          cy - coreR * 0.25,
          2,
          cx,
          cy,
          coreR
        );
        coreGrad.addColorStop(0, "rgba(244, 244, 245, 0.92)");
        coreGrad.addColorStop(0.45, `rgba(${secondaryRgb}, 0.85)`);
        coreGrad.addColorStop(1, `rgba(${primaryRgb}, 0.9)`);
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const statusText =
    isPersonaSpeaking
      ? `${personaName} is speaking`
      : isMicActive
        ? "Listening to your microphone"
        : connectionState === "connected"
          ? "Live voice ready - speak or type"
          : connectionState === "connecting"
            ? "Connecting Gemini 4 Live audio..."
            : "Standard debrief mode";

  const statusDotClass = isPersonaSpeaking
    ? "bg-indigo-400 animate-ping"
    : isMicActive
      ? "bg-emerald-400 animate-ping"
      : connectionState === "connected"
        ? "bg-sky-400"
        : connectionState === "connecting"
          ? "bg-amber-400 animate-pulse"
          : "bg-zinc-500";

  return (
    <div className="relative rounded-xl border border-zinc-800/90 bg-gradient-to-b from-zinc-900/90 via-zinc-950 to-zinc-950 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="w-full h-36 block"
        aria-label={`Live voice orb visualizer for ${personaName}`}
      />
      <div className="pointer-events-none absolute top-2.5 left-3 right-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950/85 px-2.5 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur-sm">
          <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
          <span>{statusText}</span>
        </span>
        <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-mono text-indigo-300 backdrop-blur-sm">
          gemini-4-live / {voiceName}
        </span>
      </div>
    </div>
  );
}
