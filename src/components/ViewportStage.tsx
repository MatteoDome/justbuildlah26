"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Download,
  Loader2,
  Monitor,
  ShieldAlert,
  SkipForward,
  Smartphone,
  Volume2,
  VolumeX,
  Wifi,
  XCircle,
  ZoomIn,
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
  shareToken?: string | null;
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
        classes: "border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]",
        icon: <Loader2 className="h-3 w-3 animate-spin" />,
      };
    case "completed":
      return {
        label: "completed",
        classes: "border-[var(--pp-pass)]/40 bg-[var(--pp-pass-soft)] text-[var(--pp-pass)]",
        icon: <CheckCircle2 className="h-3 w-3" />,
      };
    case "abandoned":
      return {
        label: "abandoned",
        classes: "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        icon: <AlertTriangle className="h-3 w-3" />,
      };
    case "blocked_by_bot_gate":
      return {
        label: "bot_gate",
        classes: "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        icon: <ShieldAlert className="h-3 w-3" />,
      };
    case "error":
      return {
        label: "error",
        classes: "border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]",
        icon: <XCircle className="h-3 w-3" />,
      };
    case "pending":
    default:
      return {
        label: "pending",
        classes: "border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)]",
        icon: <Clock className="h-3 w-3" />,
      };
  }
}

export function ViewportStage({
  run,
  shareToken = null,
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
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5>(1);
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
      if (!runIdRef || isMuted) {
        return;
      }
      const key = `${runIdRef}:${chunk.personaId}:${chunk.stepIndex}`;
      getStreamPlayer().enqueueChunk(key, chunk.pcmBase64, chunk.sampleRate);
    });
    return () => {
      registerChunkHandler(null);
    };
  }, [isMuted, registerChunkHandler, run?.runId]);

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
    if (isMuted) {
      finish();
      return;
    }

    if (audioBase64) {
      const mime = mimeType || "audio/wav";
      const audio = new Audio(`data:${mime};base64,${audioBase64}`);
      audio.playbackRate = playbackRate;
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
      utterance.rate = playbackRate;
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

    if (isMuted) {
      if (!playedKeysRef.current.has(playKey)) {
        playedKeysRef.current.add(playKey);
        ackOnce(run.runId, activePersona.id, currentStep.stepIndex);
      }
      return;
    }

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
    isMuted,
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
    if (isMuted) {
      setIsMuted(false);
    }
    playStepAudio(currentStep, activePersona.id, false, run?.runId ?? "preview");
  };

  const frustrationColor =
    frustration >= 75
      ? "bg-[var(--pp-fail)]"
      : frustration >= 45
        ? "bg-[var(--pp-warn)]"
        : "bg-[var(--pp-pass)]";

  const hasReticle =
    currentStep?.action.denormX !== undefined &&
    currentStep?.action.denormY !== undefined &&
    activePersona !== undefined;

  const reticleLeftPct =
    hasReticle && activePersona
      ? Math.min(
          100,
          Math.max(
            0,
            (currentStep!.action.denormX! / activePersona.deviceChaos.viewportWidth) * 100
          )
        )
      : 0;
  const reticleTopPct =
    hasReticle && activePersona
      ? Math.min(
          100,
          Math.max(
            0,
            (currentStep!.action.denormY! / activePersona.deviceChaos.viewportHeight) * 100
          )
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
    <section className="flex flex-col rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden">
      {/* Persona Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-3 py-2">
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
              className={`inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-medium transition ${
                isActive
                  ? "border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] text-[var(--pp-ink)]"
                  : "border-transparent text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
              }`}
            >
              <span>{persona.name}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-mono-tabular ${badge.classes}`}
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
        <div className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface)] px-4 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-[var(--pp-ink-muted)]">
            <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5">
              {activePersona.deviceChaos.isMobile ? (
                <Smartphone className="h-3 w-3 text-[var(--pp-accent)]" />
              ) : (
                <Monitor className="h-3 w-3 text-[var(--pp-accent)]" />
              )}
              {activePersona.deviceChaos.viewportWidth}x{activePersona.deviceChaos.viewportHeight}
            </span>
            <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5">
              <Wifi className="h-3 w-3 text-[var(--pp-warn)]" />
              {activePersona.deviceChaos.networkLatencyMs}ms
            </span>
            <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5">
              <ZoomIn className="h-3 w-3 text-[var(--pp-pass)]" />
              {activePersona.deviceChaos.zoomPercent}% zoom
            </span>
            <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5">
              patience {activePersona.patienceBudget}
            </span>
            {run && personaRun?.video && (
              <a
                href={`/api/runs/${run.runId}/video/${activePersona.id}?download=1${
                  shareToken ? `&shareToken=${encodeURIComponent(shareToken)}` : ""
                }`}
                download={personaRun.video.fileName}
                className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[var(--pp-ink)] hover:border-[var(--pp-accent)] transition"
                title="Download narrated journey video"
              >
                <Download className="h-3 w-3" />
                <span>Download Video</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 min-w-[140px]">
              <span className="text-[11px] text-[var(--pp-ink-muted)]">Frustration</span>
              <div className="h-1.5 w-20 rounded-full bg-[var(--pp-surface-3)] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${frustrationColor}`}
                  style={{ width: `${Math.min(100, Math.max(0, frustration))}%` }}
                />
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[var(--pp-ink)] w-9 text-right">
                {Math.round(frustration)}%
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-[130px]">
              <span className="text-[11px] text-[var(--pp-ink-muted)]">Confidence</span>
              <div className="h-1.5 w-16 rounded-full bg-[var(--pp-surface-3)] overflow-hidden">
                <div
                  className="h-full bg-[var(--pp-pass)] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, confidence))}%` }}
                />
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[var(--pp-ink)] w-9 text-right">
                {Math.round(confidence)}%
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Screenshot Viewport Stage */}
      <div className="flex-1 bg-[var(--pp-stage-bg)] p-4 flex items-center justify-center min-h-[380px]">
        {(currentStep?.screenshotBase64 || personaRun?.initialScreenshotBase64) &&
        activePersona ? (
          (() => {
            const displayScreenshotBase64 =
              currentStep?.screenshotBase64 || personaRun?.initialScreenshotBase64 || "";
            const displayMimeType =
              currentStep?.screenshotMimeType ||
              (displayScreenshotBase64.startsWith("iVBOR")
                ? "image/png"
                : displayScreenshotBase64.startsWith("PHN2Zy")
                  ? "image/svg+xml"
                  : "image/jpeg");

            return (
              <div
                className="relative rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] shadow-[var(--pp-shadow)] overflow-hidden max-h-[540px]"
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
                  <div className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)]/95 px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)]">
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--pp-accent)]" />
                    <span>Landing page loaded - thinking Step 1...</span>
                  </div>
                )}

                {currentStep && hasReticle && (
                  <div
                    className="pointer-events-none absolute z-10"
                    style={{
                      left: `${reticleLeftPct}%`,
                      top: `${reticleTopPct}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <span className="absolute -inset-3 rounded-full border-2 border-[var(--pp-accent)]/70 animate-ping" />
                    <span className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]">
                      <Crosshair className="h-3.5 w-3.5" />
                    </span>
                    <span className="mt-1 block whitespace-nowrap rounded-sm bg-[var(--pp-ink)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-bg)] shadow">
                      {currentStep.action.name}
                    </span>
                  </div>
                )}

                {isViewingTerminalFrame && personaRun && (
                  <div
                    className={`absolute bottom-3 left-3 right-3 z-20 rounded-sm border p-3.5 backdrop-blur-md shadow-xl bg-[var(--pp-surface)]/95 ${
                      personaRun.status === "completed"
                        ? "border-[var(--pp-pass)]"
                        : "border-[var(--pp-fail)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {personaRun.status === "completed" ? (
                          <CheckCircle2 className="h-4 w-4 text-[var(--pp-pass)] shrink-0" />
                        ) : personaRun.status === "blocked_by_bot_gate" ? (
                          <ShieldAlert className="h-4 w-4 text-[var(--pp-warn)] shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-[var(--pp-fail)] shrink-0" />
                        )}
                        <span
                          className={`text-xs font-mono-tabular font-semibold uppercase tracking-wider ${
                            personaRun.status === "completed"
                              ? "text-[var(--pp-pass)]"
                              : "text-[var(--pp-fail)]"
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
                      <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink)]">
                        {Math.round(personaRun.peakFrustration)}% peak frustration
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--pp-ink)] leading-snug">
                      {personaRun.outcomeReason}
                    </p>
                    {run && run.status !== "running" && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                        <Link
                          href={`/runs/${run.runId}`}
                          className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
                        >
                          Open Full Dossier
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                        {onOpenScorecard && (
                          <button
                            type="button"
                            onClick={onOpenScorecard}
                            className="rounded-sm pp-btn-accent px-3 py-1 text-[11px] font-semibold transition"
                          >
                            View Scorecard
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="flex flex-col items-center justify-center text-center max-w-md py-16">
            <div className="mb-3 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-3 text-[var(--pp-ink-muted)]">
              {run?.status === "running" ? (
                <Loader2 className="h-6 w-6 animate-spin text-[var(--pp-accent)]" />
              ) : isViewingTerminalFrame && personaRun ? (
                <AlertTriangle className="h-6 w-6 text-[var(--pp-fail)]" />
              ) : (
                <Monitor className="h-6 w-6" />
              )}
            </div>
            <p className="text-sm font-medium text-[var(--pp-ink)]">
              {run?.status === "running"
                ? "Navigating to target page..."
                : isViewingTerminalFrame && personaRun
                  ? `${personaRun.personaName}: ${personaRun.outcomeReason}`
                  : "Observation deck ready"}
            </p>
            <p className="mt-1 text-xs text-[var(--pp-ink-muted)]">
              Load Demo Store or enter any target URL above, choose personas, and launch a stress
              test.
            </p>
          </div>
        )}
      </div>

      {/* Step Scrubber */}
      <div className="border-t border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            disabled={steps.length === 0 || clampedIndex <= 0}
            onClick={() => onSelectStepIndex(Math.max(0, clampedIndex - 1))}
            className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-1 text-[var(--pp-ink)] hover:border-[var(--pp-rule-strong)] disabled:opacity-40"
            aria-label="Previous step"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {steps.map((s, idx) => (
            <button
              key={s.stepIndex}
              type="button"
              onClick={() => onSelectStepIndex(idx)}
              className={`rounded-sm px-2 py-1 text-xs font-mono-tabular transition ${
                idx === clampedIndex
                  ? "pp-btn-accent font-semibold"
                  : "border border-[var(--pp-rule)] bg-[var(--pp-surface)] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
              }`}
            >
              {s.stepIndex}
            </button>
          ))}

          <button
            type="button"
            disabled={steps.length === 0 || clampedIndex >= steps.length - 1}
            onClick={() => onSelectStepIndex(Math.min(steps.length - 1, clampedIndex + 1))}
            className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-1 text-[var(--pp-ink)] hover:border-[var(--pp-rule-strong)] disabled:opacity-40"
            aria-label="Next inspected step"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <span className="text-[11px] font-mono-tabular text-[var(--pp-ink-muted)] shrink-0">
          {steps.length > 0 ? `Step ${clampedIndex + 1} / ${steps.length}` : "0 steps"}
        </span>
      </div>

      {/* Voiceover Subtitle & Audio Controls Bar */}
      <div className="border-t border-[var(--pp-rule)] bg-[var(--pp-surface)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            disabled={!currentStep}
            onClick={handleReplayAudio}
            className={`mt-0.5 shrink-0 rounded-sm border p-2 transition ${
              isPlayingAudio
                ? "border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]"
                : "border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[var(--pp-ink)] hover:border-[var(--pp-rule-strong)]"
            } disabled:opacity-40`}
            title="Play voiceover"
          >
            <Volume2 className="h-4 w-4" />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-0.5">
              <span className="text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                Voiceover Subtitle
              </span>
              {currentStep?.voiceover.style && (
                <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                  {currentStep.voiceover.style}
                </span>
              )}
              {(currentStep?.voiceover.audioPending || currentStep?.voiceover.audioStreaming) && (
                <span className="rounded-sm bg-[var(--pp-accent-soft)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)] animate-pulse">
                  {currentStep.voiceover.audioStreaming ? "streaming voice..." : "synthesizing..."}
                </span>
              )}
            </div>
            <p className="font-display italic text-base text-[var(--pp-ink)] leading-snug">
              {currentStep
                ? `"${currentStep.voiceover.monologue}"`
                : "Waiting for persona inner monologue..."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !isMuted;
              setIsMuted(next);
              if (next) stopPlayback();
            }}
            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[11px] font-mono-tabular transition ${
              isMuted
                ? "border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]"
                : "border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
            }`}
            title={isMuted ? "Unmute voiceovers" : "Mute voiceovers"}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span>{isMuted ? "Muted" : "Audio"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setPlaybackRate((prev) => (prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : 1))
            }
            className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-1 text-[11px] font-mono-tabular text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
            title="Cycle playback speed"
          >
            {playbackRate}x
          </button>

          {run?.mode === "story" && run.status === "running" && currentStep && (
            <button
              type="button"
              onClick={handleManualNextStep}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm pp-btn-accent px-3 py-1.5 text-xs font-semibold transition"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Next Step
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
