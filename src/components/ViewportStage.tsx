"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Monitor,
  SkipForward,
  Smartphone,
  Volume2,
  Wifi,
  ZoomIn,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Clock,
  XCircle,
} from "lucide-react";
import {
  StepStreamAudioPlayer,
  type StepAudioChunkEvent,
} from "@/lib/audio/liveAudioBridge";
import type {
  ConcordiaPersona,
  PersonaRunState,
  PersonaRunStatus,
  StepTrace,
  StressTestRun,
} from "@/lib/types";

interface ViewportStageProps {
  run: StressTestRun | null;
  selectedPersonas: ConcordiaPersona[];
  activePersonaId: string;
  onSelectPersona: (personaId: string) => void;
  selectedStepIndex: number;
  onSelectStepIndex: (stepIndex: number) => void;
  onAckStep: (personaId: string, stepIndex: number) => Promise<void>;
  onOpenScorecard?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  registerChunkHandler?: (handler: ((chunk: StepAudioChunkEvent) => void) | null) => void;
}

function getStatusBadge(status: PersonaRunStatus) {
  switch (status) {
    case "running":
      return {
        label: "running",
        classes: "border-indigo-500/40 bg-indigo-500/15 text-indigo-300",
        icon: <Loader2 className="h-3 w-3 animate-spin" />,
      };
    case "completed":
      return {
        label: "completed",
        classes: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        icon: <CheckCircle2 className="h-3 w-3" />,
      };
    case "abandoned":
      return {
        label: "abandoned",
        classes: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        icon: <AlertTriangle className="h-3 w-3" />,
      };
    case "blocked_by_bot_gate":
      return {
        label: "blocked_by_bot_gate",
        classes: "border-orange-500/40 bg-orange-500/15 text-orange-300",
        icon: <ShieldAlert className="h-3 w-3" />,
      };
    case "error":
      return {
        label: "error",
        classes: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        icon: <XCircle className="h-3 w-3" />,
      };
    case "pending":
    default:
      return {
        label: "pending",
        classes: "border-zinc-700 bg-zinc-800/80 text-zinc-400",
        icon: <Clock className="h-3 w-3" />,
      };
  }
}

export function ViewportStage({
  run,
  selectedPersonas,
  activePersonaId,
  onSelectPersona,
  selectedStepIndex,
  onSelectStepIndex,
  onAckStep,
  onOpenScorecard,
  onPlayingChange,
  registerChunkHandler,
}: ViewportStageProps) {
  const personas = run ? run.personas : selectedPersonas;
  const activePersona =
    personas.find((p) => p.id === activePersonaId) ?? personas[0];

  const personaRun: PersonaRunState | undefined =
    run && activePersona ? run.personaRuns[activePersona.id] : undefined;

  const steps: StepTrace[] = personaRun?.steps ?? [];
  const clampedIndex =
    steps.length > 0 ? Math.min(Math.max(selectedStepIndex, 0), steps.length - 1) : 0;
  const currentStep: StepTrace | undefined = steps[clampedIndex];

  const frustration = currentStep
    ? currentStep.components.frustration
    : personaRun?.finalFrustration ?? 0;
  const confidence = currentStep
    ? currentStep.components.confidence
    : personaRun?.finalConfidence ?? 100;

  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamPlayerRef = useRef<StepStreamAudioPlayer | null>(null);
  const playedKeysRef = useRef<Set<string>>(new Set());
  const streamingKeyRef = useRef<string | null>(null);
  const ackedKeysRef = useRef<Set<string>>(new Set());

  const getStreamPlayer = (): StepStreamAudioPlayer => {
    if (!streamPlayerRef.current) {
      streamPlayerRef.current = new StepStreamAudioPlayer();
    }
    return streamPlayerRef.current;
  };

  useEffect(() => {
    if (!registerChunkHandler) {
      return;
    }
    const runIdRef = run?.runId;
    registerChunkHandler((chunk) => {
      if (!runIdRef) {
        return;
      }
      const key = `${runIdRef}:${chunk.personaId}:${chunk.stepIndex}`;
      getStreamPlayer().enqueueChunk(key, chunk.pcmBase64, chunk.sampleRate);
    });
    return () => {
      registerChunkHandler(null);
    };
  }, [registerChunkHandler, run?.runId]);

  const stopPlayback = () => {
    streamPlayerRef.current?.stop();
    streamingKeyRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingAudio(false);
  };

  const playWavOrFallback = (
    audioBase64: string | null,
    mimeType: string,
    monologue: string,
    finish: () => void
  ) => {
    if (audioBase64) {
      const mime = mimeType || "audio/wav";
      const audio = new Audio(`data:${mime};base64,${audioBase64}`);
      audioRef.current = audio;
      audio.onended = finish;
      audio.onerror = finish;
      audio.play().catch(() => {
        finish();
      });
      return;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window && monologue) {
      const utterance = new SpeechSynthesisUtterance(monologue);
      utterance.rate = 1.05;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
      return;
    }

    finish();
  };

  const ackOnce = (runId: string, personaId: string, stepIndex: number) => {
    const key = `${runId}:${personaId}:${stepIndex}`;
    if (ackedKeysRef.current.has(key)) {
      return;
    }
    ackedKeysRef.current.add(key);
    void onAckStep(personaId, stepIndex);
  };

  const playStepAudio = (
    step: StepTrace,
    personaId: string,
    shouldAckOnEnd: boolean,
    runId: string
  ) => {
    stopPlayback();
    setIsPlayingAudio(true);

    const finish = () => {
      setIsPlayingAudio(false);
      if (shouldAckOnEnd) {
        ackOnce(runId, personaId, step.stepIndex);
      }
    };

    playWavOrFallback(
      step.voiceover.audioBase64,
      step.voiceover.mimeType,
      step.voiceover.monologue,
      finish
    );
  };

  // Auto-play newest step in Story Mode, streaming PCM chunks as they arrive.
  useEffect(() => {
    if (!run || !activePersona || !currentStep) {
      return;
    }
    if (run.mode !== "story" || run.status !== "running") {
      return;
    }
    if (currentStep.voiceover.audioPending) {
      return;
    }
    const isLatestStep = clampedIndex === steps.length - 1;
    if (!isLatestStep) {
      return;
    }

    const playKey = `${run.runId}:${activePersona.id}:${currentStep.stepIndex}`;

    if (currentStep.voiceover.audioStreaming) {
      if (playedKeysRef.current.has(playKey)) {
        return;
      }
      playedKeysRef.current.add(playKey);
      stopPlayback();
      streamingKeyRef.current = playKey;
      const personaId = activePersona.id;
      const stepIndex = currentStep.stepIndex;
      const runId = run.runId;
      const monologue = currentStep.voiceover.monologue;
      const mimeType = currentStep.voiceover.mimeType;

      getStreamPlayer().startStep({
        key: playKey,
        onPlayingChange: setIsPlayingAudio,
        onFinish: () => {
          streamingKeyRef.current = null;
          setIsPlayingAudio(false);
          ackOnce(runId, personaId, stepIndex);
        },
        onFallbackAudio: (wavBase64, finish) => {
          playWavOrFallback(wavBase64, mimeType, monologue, finish);
        },
      });
      return;
    }

    if (streamingKeyRef.current === playKey) {
      getStreamPlayer().completeStep(playKey, currentStep.voiceover.audioBase64);
      return;
    }

    if (playedKeysRef.current.has(playKey)) {
      return;
    }
    playedKeysRef.current.add(playKey);

    playStepAudio(currentStep, activePersona.id, true, run.runId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    run?.runId,
    run?.mode,
    run?.status,
    activePersona?.id,
    currentStep?.stepIndex,
    currentStep?.voiceover.audioPending,
    currentStep?.voiceover.audioStreaming,
    currentStep?.voiceover.audioBase64,
    clampedIndex,
    steps.length,
  ]);

  useEffect(() => {
    onPlayingChange?.(isPlayingAudio);
  }, [isPlayingAudio, onPlayingChange]);

  useEffect(() => {
    return () => {
      stopPlayback();
      streamPlayerRef.current?.destroy();
      streamPlayerRef.current = null;
    };
  }, []);

  const handleManualNextStep = () => {
    if (!run || !activePersona || !currentStep) {
      return;
    }
    stopPlayback();
    ackOnce(run.runId, activePersona.id, currentStep.stepIndex);
  };

  const handleReplayAudio = () => {
    if (!currentStep || !activePersona) {
      return;
    }
    playStepAudio(currentStep, activePersona.id, false, run?.runId ?? "preview");
  };

  const frustrationColor =
    frustration >= 75
      ? "bg-rose-500"
      : frustration >= 45
      ? "bg-amber-500"
      : "bg-emerald-500";

  const hasReticle =
    currentStep?.action.denormX !== undefined &&
    currentStep?.action.denormY !== undefined &&
    activePersona !== undefined;

  const reticleLeftPct =
    hasReticle && activePersona
      ? Math.min(
          100,
          Math.max(0, (currentStep!.action.denormX! / activePersona.deviceChaos.viewportWidth) * 100)
        )
      : 0;
  const reticleTopPct =
    hasReticle && activePersona
      ? Math.min(
          100,
          Math.max(0, (currentStep!.action.denormY! / activePersona.deviceChaos.viewportHeight) * 100)
        )
      : 0;

  const isTerminalPersona =
    personaRun !== undefined &&
    (personaRun.status === "abandoned" ||
      personaRun.status === "completed" ||
      personaRun.status === "blocked_by_bot_gate" ||
      personaRun.status === "error");
  const isViewingTerminalFrame =
    isTerminalPersona && (steps.length === 0 || clampedIndex === steps.length - 1);

  return (
    <section className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      {/* Persona Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/70 px-3 py-2.5">
        {personas.map((persona) => {
          const pRun = run?.personaRuns[persona.id];
          const status: PersonaRunStatus = pRun?.status ?? "pending";
          const badge = getStatusBadge(status);
          const isActive = activePersona?.id === persona.id;

          return (
            <button
              key={persona.id}
              type="button"
              onClick={() => onSelectPersona(persona.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isActive
                  ? "border-indigo-500/60 bg-indigo-500/15 text-zinc-100"
                  : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              <span>{persona.name}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-mono ${badge.classes}`}
              >
                {badge.icon}
                {badge.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Device Chaos Bar + Frustration & Confidence Meters */}
      {activePersona && (
        <div className="border-b border-zinc-800 bg-zinc-950/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-300">
            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5">
              {activePersona.deviceChaos.isMobile ? (
                <Smartphone className="h-3 w-3 text-sky-400" />
              ) : (
                <Monitor className="h-3 w-3 text-sky-400" />
              )}
              {activePersona.deviceChaos.viewportWidth}x{activePersona.deviceChaos.viewportHeight}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5">
              <Wifi className="h-3 w-3 text-amber-400" />
              {activePersona.deviceChaos.networkLatencyMs}ms
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5">
              <ZoomIn className="h-3 w-3 text-emerald-400" />
              {activePersona.deviceChaos.zoomPercent}% zoom
            </span>
            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-400">
              patience {activePersona.patienceBudget}
            </span>
            {run && personaRun?.video && (
              <a
                href={`/api/runs/${run.runId}/video/${activePersona.id}`}
                download={personaRun.video.fileName}
                className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-sky-300 hover:bg-sky-500/20 transition"
                title="Download narrated journey video"
              >
                <Download className="h-3 w-3" />
                <span>Download Video</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-4">
            {/* Frustration Meter */}
            <div className="flex items-center gap-2 min-w-[150px]">
              <span className="text-[11px] font-medium text-zinc-400">Frustration</span>
              <div className="h-2 w-24 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${frustrationColor}`}
                  style={{ width: `${Math.min(100, Math.max(0, frustration))}%` }}
                />
              </div>
              <span className="text-xs font-mono font-semibold text-zinc-200 w-9 text-right">
                {Math.round(frustration)}%
              </span>
            </div>

            {/* Confidence Meter */}
            <div className="flex items-center gap-2 min-w-[140px]">
              <span className="text-[11px] font-medium text-zinc-400">Confidence</span>
              <div className="h-2 w-20 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, confidence))}%` }}
                />
              </div>
              <span className="text-xs font-mono font-semibold text-zinc-200 w-9 text-right">
                {Math.round(confidence)}%
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Screenshot Viewport Stage */}
      <div className="flex-1 bg-zinc-950 p-4 flex items-center justify-center min-h-[380px]">
        {(currentStep?.screenshotBase64 || personaRun?.initialScreenshotBase64) &&
        activePersona ? (
          (() => {
            const displayScreenshotBase64 =
              currentStep?.screenshotBase64 || personaRun?.initialScreenshotBase64 || "";
            const displayMimeType =
              currentStep?.screenshotMimeType ||
              (displayScreenshotBase64.startsWith("iVBOR") ? "image/png" : "image/jpeg");

            return (
              <div
                className="relative rounded-xl border border-zinc-700/80 bg-black shadow-2xl overflow-hidden max-h-[540px]"
                style={{
                  aspectRatio: `${activePersona.deviceChaos.viewportWidth} / ${activePersona.deviceChaos.viewportHeight}`,
                  maxWidth: "100%",
                }}
              >
                <img
                  src={`data:${displayMimeType};base64,${displayScreenshotBase64}`}
                  alt={
                    currentStep
                      ? `${activePersona.name} step ${currentStep.stepIndex}`
                      : `${activePersona.name} landing page`
                  }
                  className="h-full w-full object-contain select-none"
                />

                {!currentStep && (
                  <div className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-zinc-950/90 px-2.5 py-1 text-[11px] font-medium text-indigo-200 shadow-lg">
                    <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                    <span>Landing page loaded - thinking Step 1...</span>
                  </div>
                )}

                {/* Animated Click Target Reticle */}
                {currentStep && hasReticle && (
                  <div
                    className="pointer-events-none absolute z-10"
                    style={{
                      left: `${reticleLeftPct}%`,
                      top: `${reticleTopPct}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <span className="absolute -inset-3 rounded-full border-2 border-rose-400/70 animate-ping" />
                    <span className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-rose-500 bg-rose-500/20 text-rose-300 shadow-lg">
                      <Crosshair className="h-3.5 w-3.5" />
                    </span>
                    <span className="mt-1 block whitespace-nowrap rounded bg-zinc-950/90 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-mono text-rose-200 shadow">
                      {currentStep.action.name}
                    </span>
                  </div>
                )}

                {/* On-Screen Journey Outcome Overlay (Abandonment / Completion / Block) */}
                {isViewingTerminalFrame && personaRun && (
                  <div
                    className={`absolute bottom-3 left-3 right-3 z-20 rounded-xl border p-3.5 backdrop-blur-md shadow-2xl ${
                      personaRun.status === "completed"
                        ? "border-emerald-500/50 bg-zinc-950/90"
                        : "border-rose-500/50 bg-zinc-950/92"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {personaRun.status === "completed" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                        ) : personaRun.status === "blocked_by_bot_gate" ? (
                          <ShieldAlert className="h-4 w-4 text-orange-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                        )}
                        <span
                          className={`text-xs font-bold uppercase tracking-wider ${
                            personaRun.status === "completed"
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }`}
                        >
                          {personaRun.status === "completed"
                            ? "Goal Completed"
                            : personaRun.status === "blocked_by_bot_gate"
                              ? "Blocked by Bot Gate"
                              : personaRun.status === "error"
                                ? "Session Error"
                                : "Journey Abandoned"}
                        </span>
                      </div>
                      <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-mono text-zinc-200">
                        {Math.round(personaRun.peakFrustration)}% peak frustration
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-200 leading-snug">
                      {personaRun.outcomeReason}
                    </p>
                    {currentStep?.voiceover.monologue && (
                      <p className="mt-1 text-[11px] italic text-zinc-400">
                        &quot;{currentStep.voiceover.monologue}&quot;
                      </p>
                    )}
                    {run && run.status !== "running" && onOpenScorecard && (
                      <div className="mt-2.5 flex justify-end">
                        <button
                          type="button"
                          onClick={onOpenScorecard}
                          className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 transition"
                        >
                          View Scorecard &amp; Triggered Bugs
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="flex flex-col items-center justify-center text-center max-w-md py-16">
            <div className="mb-3 rounded-full border border-zinc-800 bg-zinc-900 p-3 text-zinc-500">
              {run?.status === "running" ? (
                <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              ) : isViewingTerminalFrame && personaRun ? (
                <AlertTriangle className="h-6 w-6 text-rose-400" />
              ) : (
                <Monitor className="h-6 w-6" />
              )}
            </div>
            <p className="text-sm font-medium text-zinc-300">
              {run?.status === "running"
                ? "Navigating to target page..."
                : isViewingTerminalFrame && personaRun
                  ? `${personaRun.personaName}: ${personaRun.outcomeReason}`
                  : "No stress-test frames yet"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Click Load Demo Store or enter a target URL, select 1-3 personas, and click Launch Stress Test.
            </p>
          </div>
        )}
      </div>

      {/* Step Scrubber */}
      <div className="border-t border-zinc-800 bg-zinc-950/80 px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            disabled={steps.length === 0 || clampedIndex <= 0}
            onClick={() => onSelectStepIndex(Math.max(0, clampedIndex - 1))}
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            aria-label="Previous step"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {steps.map((s, idx) => (
            <button
              key={s.stepIndex}
              type="button"
              onClick={() => onSelectStepIndex(idx)}
              className={`rounded-md px-2 py-1 text-xs font-mono transition ${
                idx === clampedIndex
                  ? "bg-indigo-600 text-white font-semibold"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {s.stepIndex}
            </button>
          ))}

          <button
            type="button"
            disabled={steps.length === 0 || clampedIndex >= steps.length - 1}
            onClick={() => onSelectStepIndex(Math.min(steps.length - 1, clampedIndex + 1))}
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            aria-label="Next inspected step"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <span className="text-[11px] font-mono text-zinc-500 shrink-0">
          {steps.length > 0 ? `Step ${clampedIndex + 1} / ${steps.length}` : "0 steps"}
        </span>
      </div>

      {/* Voiceover Subtitle & Audio Bar */}
      <div className="border-t border-zinc-800 bg-zinc-900/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            disabled={!currentStep}
            onClick={handleReplayAudio}
            className={`mt-0.5 shrink-0 rounded-lg border p-2 transition ${
              isPlayingAudio
                ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600"
            } disabled:opacity-40`}
            title="Play voiceover"
          >
            <Volume2 className="h-4 w-4" />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Voiceover Subtitle
              </span>
              {isPlayingAudio && (
                <span
                  className="inline-flex items-end gap-0.5 h-3 px-1"
                  aria-label="Playing neural voiceover"
                >
                  <span className="w-0.5 h-1.5 bg-indigo-400 rounded-full animate-pulse" />
                  <span className="w-0.5 h-3 bg-sky-400 rounded-full animate-pulse" />
                  <span className="w-0.5 h-2 bg-indigo-300 rounded-full animate-pulse" />
                  <span className="w-0.5 h-2.5 bg-sky-300 rounded-full animate-pulse" />
                </span>
              )}
              {currentStep?.voiceover.style && (
                <span className="rounded bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
                  {currentStep.voiceover.style}
                </span>
              )}
              {(currentStep?.voiceover.audioPending || currentStep?.voiceover.audioStreaming) && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-indigo-300 animate-pulse">
                  {currentStep.voiceover.audioStreaming ? "streaming voice..." : "synthesizing voice..."}
                </span>
              )}
              {!currentStep?.voiceover.audioPending &&
                !currentStep?.voiceover.audioStreaming &&
                currentStep?.voiceover.fallbackReason && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                  speechSynthesis fallback
                </span>
              )}
            </div>
            <p className="text-sm text-zinc-100 leading-snug">
              {currentStep
                ? `"${currentStep.voiceover.monologue}"`
                : "Waiting for persona inner monologue..."}
            </p>
          </div>
        </div>

        {run?.mode === "story" && run.status === "running" && currentStep && (
          <button
            type="button"
            onClick={handleManualNextStep}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Next Step
          </button>
        )}
      </div>
    </section>
  );
}
