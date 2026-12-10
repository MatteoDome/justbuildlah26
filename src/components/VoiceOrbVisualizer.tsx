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
    let smoothedLevel = 0.05;
    let phase = 0;

    const draw = () => {
      const {
        engine: curEngine,
        connectionState: curConn,
        isMicActive: curMic,
        isPersonaSpeaking: curSpeaking,
        frustration: curFrust,
      } = stateRef.current;

      const isPaper =
        typeof document !== "undefined" &&
        document.documentElement.dataset.theme !== "booth";

      const dpr =
        typeof window !== "undefined"
          ? Math.min(2, window.devicePixelRatio || 1)
          : 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.round(rect.width || 480));
      const height = Math.max(112, Math.round(rect.height || 136));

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
          ? Math.max(0.2, outLvl * 2.4)
          : curMic && inLvl > 0.02
            ? Math.min(1, inLvl * 2.8)
            : curConn === "connected"
              ? 0.06
              : 0.03;

        smoothedLevel = smoothedLevel * 0.82 + activeLvl * 0.18;
        phase += 0.04 + smoothedLevel * 0.08;

        const cy = height * 0.52;
        const userDominant = curMic && !curSpeaking && inLvl > outLvl;
        const frustRatio = Math.min(1, Math.max(0, curFrust / 100));

        const primaryRgb = userDominant
          ? isPaper
            ? "30, 122, 86"
            : "59, 165, 120"
          : frustRatio > 0.65 && curSpeaking
            ? "229, 72, 31"
            : isPaper
              ? "229, 72, 31"
              : "232, 155, 60";
        const inkRgb = isPaper ? "17, 17, 16" : "243, 239, 230";

        // Hairline calibration grid
        ctx.strokeStyle = `rgba(${inkRgb}, ${isPaper ? 0.08 : 0.09})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(width, cy);
        ctx.stroke();

        // Acoustic vertical spectrum bars (precision Swiss instrument readout)
        const bars = 48;
        const bins = levels?.frequencyBins;
        const barGap = width / bars;
        for (let i = 0; i < bars; i += 1) {
          const x = i * barGap + barGap * 0.5;
          const binVal = bins && bins.length > 0 ? bins[i % bins.length] / 255 : 0;
          const envelope = Math.sin((i / (bars - 1)) * Math.PI);
          const wave = 0.45 + 0.55 * Math.sin(phase * 1.5 + i * 0.38);
          const amp =
            binVal > 0.02
              ? binVal * 0.85
              : smoothedLevel * (0.25 + wave * 0.75);
          const barH = Math.max(4, amp * (height * 0.68) * (0.35 + envelope * 0.65));

          ctx.strokeStyle =
            i % 4 === 0
              ? `rgba(${primaryRgb}, ${0.45 + amp * 0.5})`
              : `rgba(${inkRgb}, ${0.18 + amp * 0.35})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, cy - barH * 0.5);
          ctx.lineTo(x, cy + barH * 0.5);
          ctx.stroke();
        }

        // Smooth oscilloscope trace across the center
        ctx.beginPath();
        for (let x = 0; x <= width; x += 4) {
          const norm = (x - width * 0.5) / (width * 0.5);
          const env = Math.max(0, 1 - norm * norm);
          const y =
            cy +
            Math.sin(x * 0.03 + phase * 1.4) *
              (4 + smoothedLevel * 28) *
              env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(${primaryRgb}, 0.9)`;
        ctx.lineWidth = 1.75;
        ctx.stroke();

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

  const statusDotColor = isPersonaSpeaking
    ? "bg-[var(--pp-accent)] animate-ping"
    : isMicActive
      ? "bg-[var(--pp-pass)] animate-ping"
      : connectionState === "connected"
        ? "bg-[var(--pp-pass)]"
        : connectionState === "connecting"
          ? "bg-[var(--pp-warn)] animate-pulse"
          : "bg-[var(--pp-ink-faint)]";

  return (
    <div className="relative rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] overflow-hidden">
      <canvas
        ref={canvasRef}
        className="w-full h-32 block"
        aria-label={`Acoustic voice spectrum for ${personaName}`}
      />
      <div className="pointer-events-none absolute top-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)]/95 px-2 py-0.5 text-[11px] font-medium text-[var(--pp-ink)]">
          <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
          <span>{statusText}</span>
        </span>
        <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)]/95 px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
          gemini-4-live / {voiceName}
        </span>
      </div>
    </div>
  );
}
