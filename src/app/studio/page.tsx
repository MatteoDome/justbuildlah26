"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DebriefDrawer } from "@/components/DebriefDrawer";
import { PersonaSelectorModal } from "@/components/PersonaSelectorModal";
import { PostRunScorecard } from "@/components/PostRunScorecard";
import { ReasoningSidePanel } from "@/components/ReasoningSidePanel";
import { SetupBar } from "@/components/SetupBar";
import { ViewportStage } from "@/components/ViewportStage";
import type { StepAudioChunkEvent } from "@/lib/audio/liveAudioBridge";
import { PRESET_PERSONAS, applyDeviceModeToPersona } from "@/lib/concordia/presets";
import type {
  ConcordiaPersona,
  DeviceMode,
  RunMode,
  RunStreamEvent,
  StressTestRun,
  TargetSiteConfig,
} from "@/lib/types";

const DEMO_STORE_DEFAULT_GOAL =
  "Dismiss popups, try promo SAVE20 if available, choose one-time purchase, and complete checkout.";

function unlockBrowserAudio(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") void ctx.resume();
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }
  } catch {
    // Ignore audio unlock errors.
  }
}

function StudioInner() {
  const searchParams = useSearchParams();
  const { byokKey, setByokKey, hasServerKey } = useAuth();

  const [targetUrl, setTargetUrl] = useState("");
  const [goal, setGoal] = useState("");
  const [mode, setMode] = useState<RunMode>("story");
  const [deviceMode, setDeviceMode] = useState<DeviceMode>("desktop");
  const [maxSteps, setMaxSteps] = useState<number>(12);
  const [targetConfig, setTargetConfig] = useState<TargetSiteConfig>({
    blockDestructiveSubmits: true,
    domainLock: false,
  });

  const maxSelectablePersonas = 6;

  const [selectedPersonas, setSelectedPersonas] = useState<ConcordiaPersona[]>(
    () => PRESET_PERSONAS.slice(0, 1)
  );
  const [customPersonas, setCustomPersonas] = useState<ConcordiaPersona[]>([]);
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);

  const [run, setRun] = useState<StressTestRun | null>(null);
  const [activePersonaId, setActivePersonaId] = useState<string>(
    PRESET_PERSONAS[0]?.id ?? ""
  );
  const [selectedStepByPersona, setSelectedStepByPersona] = useState<
    Record<string, number>
  >({});
  const [viewMode, setViewMode] = useState<"stage" | "scorecard">("stage");
  const [debriefPersonaId, setDebriefPersonaId] = useState<string | null>(null);

  const [isLaunching, setIsLaunching] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isStageAudioPlaying, setIsStageAudioPlaying] = useState(false);
  const [pendingAutoScorecard, setPendingAutoScorecard] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const autoScorecardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chunkHandlerRef = useRef<((chunk: StepAudioChunkEvent) => void) | null>(null);

  const registerChunkHandler = useCallback(
    (handler: ((chunk: StepAudioChunkEvent) => void) | null) => {
      chunkHandlerRef.current = handler;
    },
    []
  );

  // Load saved custom personas from library
  useEffect(() => {
    void fetch("/api/personas")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { customPersonas?: ConcordiaPersona[] } | null) => {
        if (data?.customPersonas) {
          setCustomPersonas(data.customPersonas);
        }
      })
      .catch(() => undefined);
  }, []);

  // Pre-warm headless Chromium
  useEffect(() => {
    void fetch("/api/browser/warmup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => undefined);

    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  const closeStream = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  const applyStreamEvent = useCallback(
    (event: RunStreamEvent) => {
      switch (event.type) {
        case "run_snapshot": {
          setRun(event.run);
          setMode(event.run.mode);
          if (event.run.personas.length > 0) {
            setActivePersonaId((prev) =>
              event.run.personas.some((p) => p.id === prev)
                ? prev
                : event.run.personas[0].id
            );
          }
          break;
        }
        case "persona_status": {
          setRun((prev) => {
            if (!prev) return prev;
            const existing = prev.personaRuns[event.personaId];
            if (!existing) return prev;
            return {
              ...prev,
              personaRuns: {
                ...prev.personaRuns,
                [event.personaId]: {
                  ...existing,
                  status: event.status,
                  outcomeReason: event.outcomeReason ?? existing.outcomeReason,
                  video: event.video !== undefined ? event.video : existing.video,
                },
              },
            };
          });
          break;
        }
        case "persona_ready": {
          setRun((prev) => {
            if (!prev) return prev;
            const existing = prev.personaRuns[event.personaId];
            if (!existing) return prev;
            return {
              ...prev,
              personaRuns: {
                ...prev.personaRuns,
                [event.personaId]: {
                  ...existing,
                  initialScreenshotBase64: event.screenshotBase64,
                  initialTelemetry: event.telemetry,
                },
              },
            };
          });
          break;
        }
        case "step": {
          setRun((prev) => {
            if (!prev) return prev;
            const existing = prev.personaRuns[event.personaId];
            if (!existing) return prev;
            const alreadyHasStep = existing.steps.some(
              (s) => s.stepIndex === event.step.stepIndex
            );
            const nextSteps = alreadyHasStep
              ? existing.steps.map((s) =>
                  s.stepIndex === event.step.stepIndex ? event.step : s
                )
              : [...existing.steps, event.step].sort(
                  (a, b) => a.stepIndex - b.stepIndex
                );

            const nextUxIssues =
              !alreadyHasStep && event.step.uxIssue
                ? [...existing.uxIssues, event.step.uxIssue]
                : existing.uxIssues;

            return {
              ...prev,
              personaRuns: {
                ...prev.personaRuns,
                [event.personaId]: {
                  ...existing,
                  initialScreenshotBase64: undefined,
                  initialTelemetry: undefined,
                  steps: nextSteps,
                  finalFrustration: event.step.components.frustration,
                  finalConfidence: event.step.components.confidence,
                  peakFrustration: Math.max(
                    existing.peakFrustration,
                    event.step.components.frustration
                  ),
                  uxIssues: nextUxIssues,
                },
              },
            };
          });
          setSelectedStepByPersona((prev) => ({
            ...prev,
            [event.personaId]: Math.max(0, event.step.stepIndex - 1),
          }));
          break;
        }
        case "step_audio_chunk": {
          chunkHandlerRef.current?.({
            personaId: event.personaId,
            stepIndex: event.stepIndex,
            pcmBase64: event.pcmBase64,
            sampleRate: event.sampleRate,
          });
          break;
        }
        case "step_audio": {
          setRun((prev) => {
            if (!prev) return prev;
            const existing = prev.personaRuns[event.personaId];
            if (!existing) return prev;
            return {
              ...prev,
              personaRuns: {
                ...prev.personaRuns,
                [event.personaId]: {
                  ...existing,
                  steps: existing.steps.map((s) =>
                    s.stepIndex === event.stepIndex
                      ? { ...s, voiceover: event.voiceover }
                      : s
                  ),
                },
              },
            };
          });
          break;
        }
        case "mode_changed": {
          setMode(event.mode);
          setRun((prev) => (prev ? { ...prev, mode: event.mode } : prev));
          break;
        }
        case "run_complete": {
          setRun(event.run);
          setPendingAutoScorecard(true);
          if (event.run.status === "error") {
            const firstErr = Object.values(event.run.personaRuns).find(
              (p) => p.status === "error" && p.outcomeReason
            )?.outcomeReason;
            if (firstErr) {
              setErrorBanner(firstErr);
            }
          }
          closeStream();
          break;
        }
      }
    },
    [closeStream]
  );

  const openEventStream = useCallback(
    (runId: string) => {
      closeStream();
      const es = new EventSource(`/api/runs/${runId}/stream`);
      eventSourceRef.current = es;

      es.onmessage = (msg) => {
        reconnectAttemptsRef.current = 0;
        try {
          const parsed = JSON.parse(msg.data) as RunStreamEvent;
          applyStreamEvent(parsed);
        } catch {
          // Ignore malformed keepalive.
        }
      };

      es.onerror = () => {
        if (eventSourceRef.current) {
          eventSourceRef.current.close();
          eventSourceRef.current = null;
        }
        if (reconnectAttemptsRef.current < 4) {
          const delay = Math.min(8000, 800 * Math.pow(2, reconnectAttemptsRef.current));
          reconnectAttemptsRef.current += 1;
          reconnectTimerRef.current = setTimeout(() => {
            openEventStream(runId);
          }, delay);
        }
      };
    },
    [applyStreamEvent, closeStream]
  );

  // Read URL query params (?url=, ?demo=1, ?runId=)
  useEffect(() => {
    const qUrl = searchParams.get("url");
    const qDemo = searchParams.get("demo");
    const qRunId = searchParams.get("runId");

    if (qUrl && !targetUrl) {
      setTargetUrl(qUrl);
    }
    if (qDemo === "1" && typeof window !== "undefined") {
      setTargetUrl(`${window.location.origin}/demo-store`);
      setGoal(DEMO_STORE_DEFAULT_GOAL);
    }
    if (qRunId) {
      void fetch(`/api/runs/${encodeURIComponent(qRunId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { run?: StressTestRun } | null) => {
          if (data?.run) {
            setRun(data.run);
            setTargetUrl(data.run.targetUrl);
            setGoal(data.run.goal);
            setMode(data.run.mode);
            if (data.run.personas[0]) {
              setActivePersonaId(data.run.personas[0].id);
            }
            if (data.run.status === "running") {
              openEventStream(data.run.runId);
            }
          }
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    const trimmed = targetUrl.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) return;
    const timer = setTimeout(() => {
      void fetch("/api/browser/warmup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUrl: trimmed }),
      }).catch(() => undefined);
    }, 350);
    return () => clearTimeout(timer);
  }, [targetUrl]);

  const handleLoadDemoStore = () => {
    if (typeof window !== "undefined") {
      setTargetUrl(`${window.location.origin}/demo-store`);
    }
    setGoal(DEMO_STORE_DEFAULT_GOAL);
    setErrorBanner(null);
  };

  const handleSelectionChange = (next: ConcordiaPersona[]) => {
    setSelectedPersonas(next);
    if (next.length > 0 && !next.some((p) => p.id === activePersonaId)) {
      setActivePersonaId(next[0].id);
    }
  };

  const handleAddCustomPersona = (persona: ConcordiaPersona) => {
    setCustomPersonas((prev) =>
      prev.some((p) => p.id === persona.id)
        ? prev.map((p) => (p.id === persona.id ? persona : p))
        : [persona, ...prev]
    );
  };

  const handleImportCustomPersonas = (imported: ConcordiaPersona[]) => {
    setCustomPersonas((prev) => {
      const next = [...prev];
      for (const persona of imported) {
        const idx = next.findIndex((p) => p.id === persona.id);
        if (idx >= 0) {
          next[idx] = persona;
        } else {
          next.unshift(persona);
        }
      }
      return next;
    });
    setSelectedPersonas((prev) => {
      const next = [...prev];
      for (const persona of imported) {
        const idx = next.findIndex((p) => p.id === persona.id);
        if (idx >= 0) {
          next[idx] = persona;
        } else if (next.length < maxSelectablePersonas) {
          next.push(persona);
        }
      }
      return next;
    });
  };

  const handleCustomizePersonaDevice = (
    personaId: string,
    targetDevice: "desktop" | "mobile"
  ) => {
    setDeviceMode("persona");
    setSelectedPersonas((prev) =>
      prev.map((p) =>
        p.id === personaId ? applyDeviceModeToPersona(p, targetDevice) : p
      )
    );
    setCustomPersonas((prev) =>
      prev.map((p) =>
        p.id === personaId ? applyDeviceModeToPersona(p, targetDevice) : p
      )
    );
  };

  useEffect(() => {
    if (autoScorecardTimerRef.current) {
      clearTimeout(autoScorecardTimerRef.current);
      autoScorecardTimerRef.current = null;
    }
    if (!pendingAutoScorecard || !run) return;
    if (viewMode === "scorecard") {
      setPendingAutoScorecard(false);
      return;
    }
    if (run.mode === "story" && isStageAudioPlaying) return;

    const delayMs = run.mode === "fast" ? 1200 : 2400;
    autoScorecardTimerRef.current = setTimeout(() => {
      setViewMode("scorecard");
      setPendingAutoScorecard(false);
      autoScorecardTimerRef.current = null;
    }, delayMs);

    return () => {
      if (autoScorecardTimerRef.current) {
        clearTimeout(autoScorecardTimerRef.current);
        autoScorecardTimerRef.current = null;
      }
    };
  }, [isStageAudioPlaying, pendingAutoScorecard, run, viewMode]);

  const handleLaunch = async () => {
    unlockBrowserAudio();
    setErrorBanner(null);
    setPendingAutoScorecard(false);
    setIsStageAudioPlaying(false);
    setIsLaunching(true);
    closeStream();
    reconnectAttemptsRef.current = 0;

    try {
      const presetIds = new Set(PRESET_PERSONAS.map((p) => p.id));
      const effectivePersonas = selectedPersonas.map((p) =>
        applyDeviceModeToPersona(p, deviceMode)
      );
      const personaIds = effectivePersonas.map((p) => p.id);
      const selectedCustom = effectivePersonas.filter(
        (p) => !presetIds.has(p.id) || deviceMode === "persona"
      );

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (byokKey) {
        headers["x-gemini-api-key"] = byokKey;
      }

      const res = await fetch("/api/runs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          targetUrl: targetUrl.trim(),
          goal: goal.trim(),
          mode,
          deviceMode,
          maxSteps,
          personaIds,
          customPersonas: selectedCustom,
          targetConfig,
        }),
      });

      const data = (await res.json()) as {
        runId?: string;
        run?: StressTestRun;
        error?: string;
      };

      if (!res.ok || !data.runId || !data.run) {
        setErrorBanner(data.error || "Failed to launch stress test.");
        return;
      }

      setRun(data.run);
      setViewMode("stage");
      setDebriefPersonaId(null);
      setSelectedStepByPersona({});
      if (data.run.personas.length > 0) {
        setActivePersonaId(data.run.personas[0].id);
      }

      openEventStream(data.runId);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Network error launching run.";
      setErrorBanner(message);
    } finally {
      setIsLaunching(false);
    }
  };

  const handleStop = async () => {
    if (!run) return;
    await fetch(`/api/runs/${run.runId}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop" }),
    }).catch(() => undefined);
  };

  const handleModeChange = async (nextMode: RunMode) => {
    setMode(nextMode);
    if (run && run.status === "running") {
      await fetch(`/api/runs/${run.runId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_mode", mode: nextMode }),
      }).catch(() => undefined);
    }
  };

  const handleAckStep = async (personaId: string, stepIndex: number) => {
    if (!run || run.status !== "running") return;
    await fetch(`/api/runs/${run.runId}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ack_step", personaId, stepIndex }),
    }).catch(() => undefined);
  };

  const effectiveSelectedPersonas = selectedPersonas.map((p) =>
    applyDeviceModeToPersona(p, deviceMode)
  );
  const activePersonasList = run ? run.personas : effectiveSelectedPersonas;
  const activePersona =
    activePersonasList.find((p) => p.id === activePersonaId) ??
    activePersonasList[0];
  const activePersonaRun =
    run && activePersona ? run.personaRuns[activePersona.id] : undefined;
  const activeSteps = activePersonaRun?.steps ?? [];
  const selectedStepIndex =
    activePersona && selectedStepByPersona[activePersona.id] !== undefined
      ? selectedStepByPersona[activePersona.id]
      : Math.max(0, activeSteps.length - 1);
  const activeStep = activeSteps[selectedStepIndex];

  const isFinished =
    run?.status === "completed" || run?.status === "stopped" || run?.status === "error";
  const showScorecard = Boolean(run && isFinished && viewMode === "scorecard");

  const debriefPersona = run?.personas.find((p) => p.id === debriefPersonaId);
  const debriefPersonaRun = debriefPersonaId
    ? run?.personaRuns[debriefPersonaId]
    : undefined;

  const keyStatusText = byokKey
    ? "BYOK Key"
    : hasServerKey
      ? "Local Env Key"
      : "No API Key";

  return (
    <AppShell>
      <SetupBar
        targetUrl={targetUrl}
        onTargetUrlChange={setTargetUrl}
        goal={goal}
        onGoalChange={setGoal}
        mode={mode}
        onModeChange={handleModeChange}
        deviceMode={deviceMode}
        onDeviceModeChange={setDeviceMode}
        maxSteps={maxSteps}
        onMaxStepsChange={setMaxSteps}
        apiKey={byokKey}
        onApiKeyChange={setByokKey}
        selectedPersonas={selectedPersonas}
        onOpenPersonaModal={() => setIsPersonaModalOpen(true)}
        onLoadDemoStore={handleLoadDemoStore}
        onLaunch={handleLaunch}
        onStop={handleStop}
        isLaunching={isLaunching}
        run={run}
        viewMode={viewMode}
        onViewModeChange={(nextView) => {
          setPendingAutoScorecard(false);
          setViewMode(nextView);
        }}
        targetConfig={targetConfig}
        onTargetConfigChange={setTargetConfig}
        keyStatusText={keyStatusText}
        maxSelectablePersonas={maxSelectablePersonas}
      />

      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 py-4 space-y-4">
        {errorBanner && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[var(--pp-fail)]/50 bg-[var(--pp-fail-soft)] px-4 py-2.5 text-xs text-[var(--pp-fail)]">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {isFinished && run && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-4 py-2.5 text-xs">
            <span className="text-[var(--pp-ink-muted)]">
              Run <strong className="font-mono-tabular text-[var(--pp-ink)]">{run.runId.slice(0, 8)}</strong>{" "}
              saved to your workspace.
            </span>
            <Link
              href={`/runs/${run.runId}`}
              className="inline-flex items-center gap-1 font-medium text-[var(--pp-accent)] hover:underline"
            >
              Open Full Synthesis Dossier &amp; Video Replay
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {showScorecard && run ? (
          <PostRunScorecard
            run={run}
            onSwitchToStage={() => {
              setPendingAutoScorecard(false);
              setViewMode("stage");
            }}
            onDebriefPersona={(personaId) => setDebriefPersonaId(personaId)}
            onInspectStep={(personaId, stepIdx) => {
              setPendingAutoScorecard(false);
              setActivePersonaId(personaId);
              setSelectedStepByPersona((prev) => ({
                ...prev,
                [personaId]: stepIdx,
              }));
              setViewMode("stage");
            }}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-7 xl:col-span-8">
              <ViewportStage
                run={run}
                selectedPersonas={effectiveSelectedPersonas}
                activePersonaId={activePersona?.id ?? ""}
                onSelectPersona={setActivePersonaId}
                selectedStepIndex={selectedStepIndex}
                onSelectStepIndex={(idx) => {
                  if (!activePersona) return;
                  setSelectedStepByPersona((prev) => ({
                    ...prev,
                    [activePersona.id]: idx,
                  }));
                }}
                onAckStep={handleAckStep}
                onOpenScorecard={() => {
                  setPendingAutoScorecard(false);
                  setViewMode("scorecard");
                }}
                onPlayingChange={setIsStageAudioPlaying}
                registerChunkHandler={registerChunkHandler}
              />
            </div>

            <div className="lg:col-span-5 xl:col-span-4">
              <ReasoningSidePanel
                persona={activePersona}
                personaRun={activePersonaRun}
                step={activeStep}
              />
            </div>
          </div>
        )}
      </div>

      <PersonaSelectorModal
        isOpen={isPersonaModalOpen}
        onClose={() => setIsPersonaModalOpen(false)}
        selectedPersonas={selectedPersonas}
        onSelectionChange={handleSelectionChange}
        customPersonas={customPersonas}
        onAddCustomPersona={handleAddCustomPersona}
        onImportCustomPersonas={handleImportCustomPersonas}
        deviceMode={deviceMode}
        onCustomizePersonaDevice={handleCustomizePersonaDevice}
        apiKey={byokKey}
        maxSelectable={maxSelectablePersonas}
      />

      {run && debriefPersonaId && (
        <DebriefDrawer
          runId={run.runId}
          persona={debriefPersona}
          personaRun={debriefPersonaRun}
          apiKey={byokKey}
          onClose={() => setDebriefPersonaId(null)}
        />
      )}
    </AppShell>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs font-mono-tabular">Loading Studio...</div>}>
      <StudioInner />
    </Suspense>
  );
}
