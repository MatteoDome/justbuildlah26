"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import type { StepAudioChunkEvent } from "@/lib/audio/liveAudioBridge";
import { DebriefDrawer } from "@/components/DebriefDrawer";
import { PersonaSelectorModal } from "@/components/PersonaSelectorModal";
import { PostRunScorecard } from "@/components/PostRunScorecard";
import { ReasoningSidePanel } from "@/components/ReasoningSidePanel";
import { SetupBar } from "@/components/SetupBar";
import { ViewportStage } from "@/components/ViewportStage";
import { PRESET_PERSONAS, applyDeviceModeToPersona } from "@/lib/concordia/presets";
import type {
  ConcordiaPersona,
  DeviceMode,
  RunMode,
  RunStreamEvent,
  StressTestRun,
} from "@/lib/types";

const SESSION_KEY_STORAGE = "personapulse_gemini_api_key";
const DEMO_STORE_DEFAULT_GOAL =
  "Dismiss popups, try promo SAVE20 if available, choose one-time purchase, and complete checkout.";

function unlockBrowserAudio(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }
  } catch {
    // Ignore audio unlock errors in restricted environments.
  }
}

export default function HomePage() {
  const [targetUrl, setTargetUrl] = useState("");
  const [goal, setGoal] = useState("");
  const [mode, setMode] = useState<RunMode>("story");
  const [deviceMode, setDeviceMode] = useState<DeviceMode>("desktop");
  const [maxSteps, setMaxSteps] = useState<number>(12);
  const [apiKey, setApiKey] = useState("");

  const [selectedPersonas, setSelectedPersonas] = useState<ConcordiaPersona[]>(
    () => PRESET_PERSONAS.slice(0, 2)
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
  const autoScorecardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chunkHandlerRef = useRef<((chunk: StepAudioChunkEvent) => void) | null>(null);
  const registerChunkHandler = useCallback(
    (handler: ((chunk: StepAudioChunkEvent) => void) | null) => {
      chunkHandlerRef.current = handler;
    },
    []
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const stored = window.sessionStorage.getItem(SESSION_KEY_STORAGE);
    if (stored) {
      setApiKey(stored);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/browser/warmup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => undefined);

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const trimmed = targetUrl.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      return;
    }
    const timer = setTimeout(() => {
      void fetch("/api/browser/warmup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUrl: trimmed }),
      }).catch(() => undefined);
    }, 350);
    return () => clearTimeout(timer);
  }, [targetUrl]);

  const handleApiKeyChange = (nextKey: string) => {
    setApiKey(nextKey);
    if (typeof window !== "undefined") {
      if (nextKey) {
        window.sessionStorage.setItem(SESSION_KEY_STORAGE, nextKey);
      } else {
        window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
      }
    }
  };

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
    setCustomPersonas((prev) => {
      if (prev.some((p) => p.id === persona.id)) {
        return prev;
      }
      return [persona, ...prev];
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

  const closeStream = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  };

  const applyStreamEvent = (event: RunStreamEvent) => {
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
          if (!prev) {
            return prev;
          }
          const existing = prev.personaRuns[event.personaId];
          if (!existing) {
            return prev;
          }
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
          if (!prev) {
            return prev;
          }
          const existing = prev.personaRuns[event.personaId];
          if (!existing) {
            return prev;
          }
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
          if (!prev) {
            return prev;
          }
          const existing = prev.personaRuns[event.personaId];
          if (!existing) {
            return prev;
          }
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
          if (!prev) {
            return prev;
          }
          const existing = prev.personaRuns[event.personaId];
          if (!existing) {
            return prev;
          }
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
        closeStream();
        break;
      }
    }
  };

  useEffect(() => {
    if (autoScorecardTimerRef.current) {
      clearTimeout(autoScorecardTimerRef.current);
      autoScorecardTimerRef.current = null;
    }
    if (!pendingAutoScorecard || !run) {
      return;
    }
    if (viewMode === "scorecard") {
      setPendingAutoScorecard(false);
      return;
    }
    if (run.mode === "story" && isStageAudioPlaying) {
      return;
    }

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
      if (apiKey) {
        headers["x-gemini-api-key"] = apiKey;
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

      const es = new EventSource(`/api/runs/${data.runId}/stream`);
      eventSourceRef.current = es;

      es.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as RunStreamEvent;
          applyStreamEvent(parsed);
        } catch {
          // Ignore malformed keepalive or parse noise.
        }
      };

      es.onerror = () => {
        closeStream();
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Network error launching run.";
      setErrorBanner(message);
    } finally {
      setIsLaunching(false);
    }
  };

  const handleStop = async () => {
    if (!run) {
      return;
    }
    try {
      await fetch(`/api/runs/${run.runId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      });
    } catch {
      // Ignore stop control errors.
    }
  };

  const handleModeChange = async (nextMode: RunMode) => {
    setMode(nextMode);
    if (run && run.status === "running") {
      try {
        await fetch(`/api/runs/${run.runId}/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_mode", mode: nextMode }),
        });
      } catch {
        // Ignore control error.
      }
    }
  };

  const handleAckStep = async (personaId: string, stepIndex: number) => {
    if (!run || run.status !== "running") {
      return;
    }
    try {
      await fetch(`/api/runs/${run.runId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ack_step", personaId, stepIndex }),
      });
    } catch {
      // Ignore ack errors.
    }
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

  const isFinished = run?.status === "completed" || run?.status === "stopped";
  const showScorecard = Boolean(run && isFinished && viewMode === "scorecard");

  const debriefPersona = run?.personas.find((p) => p.id === debriefPersonaId);
  const debriefPersonaRun = debriefPersonaId
    ? run?.personaRuns[debriefPersonaId]
    : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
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
        apiKey={apiKey}
        onApiKeyChange={handleApiKeyChange}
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
      />

      <main className="flex-1 mx-auto w-full max-w-[1600px] p-4 space-y-4">
        {errorBanner && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white underline"
            >
              Dismiss
            </button>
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
                  if (!activePersona) {
                    return;
                  }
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
      </main>

      <PersonaSelectorModal
        isOpen={isPersonaModalOpen}
        onClose={() => setIsPersonaModalOpen(false)}
        selectedPersonas={selectedPersonas}
        onSelectionChange={handleSelectionChange}
        customPersonas={customPersonas}
        onAddCustomPersona={handleAddCustomPersona}
        deviceMode={deviceMode}
        onCustomizePersonaDevice={handleCustomizePersonaDevice}
        apiKey={apiKey}
      />

      {run && debriefPersonaId && (
        <DebriefDrawer
          runId={run.runId}
          persona={debriefPersona}
          personaRun={debriefPersonaRun}
          apiKey={apiKey}
          onClose={() => setDebriefPersonaId(null)}
        />
      )}
    </div>
  );
}
