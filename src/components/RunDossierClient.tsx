"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Eye, FileBarChart2, Globe, Layers } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { DebriefDrawer } from "@/components/DebriefDrawer";
import { ExecutiveSynthesisPanel } from "@/components/ExecutiveSynthesisPanel";
import { PostRunScorecard } from "@/components/PostRunScorecard";
import { ReasoningSidePanel } from "@/components/ReasoningSidePanel";
import { ViewportStage } from "@/components/ViewportStage";
import type { StressTestRun } from "@/lib/types";

export function RunDossierClient({
  initialRun,
  readOnly = false,
  shareToken = null,
}: {
  initialRun: StressTestRun;
  readOnly?: boolean;
  shareToken?: string | null;
}) {
  const { byokKey } = useAuth();
  const [run, setRun] = useState<StressTestRun>(initialRun);
  const [tab, setTab] = useState<"synthesis" | "stage" | "scorecard">("synthesis");
  const [activePersonaId, setActivePersonaId] = useState<string>(
    initialRun.personas[0]?.id ?? ""
  );
  const [selectedStepByPersona, setSelectedStepByPersona] = useState<
    Record<string, number>
  >({});
  const [debriefPersonaId, setDebriefPersonaId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const activePersona =
    run.personas.find((p) => p.id === activePersonaId) ?? run.personas[0];
  const activePersonaRun = activePersona
    ? run.personaRuns[activePersona.id]
    : undefined;
  const activeSteps = activePersonaRun?.steps ?? [];
  const selectedStepIndex =
    activePersona && selectedStepByPersona[activePersona.id] !== undefined
      ? selectedStepByPersona[activePersona.id]
      : 0;
  const activeStep = activeSteps[selectedStepIndex];

  const handleToggleShare = async () => {
    if (readOnly) return;
    const enable = !run.shareToken;
    const res = await fetch(`/api/runs/${run.runId}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: enable }),
    });
    if (res.ok) {
      const data = (await res.json()) as { shareToken: string | null };
      setRun((prev) => ({ ...prev, shareToken: data.shareToken }));
    }
  };

  const handleCopyShareUrl = async () => {
    if (!run.shareToken || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/share/${run.shareToken}`;
    await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 1800);
  };

  const debriefPersona = run.personas.find((p) => p.id === debriefPersonaId);
  const debriefPersonaRun = debriefPersonaId
    ? run.personaRuns[debriefPersonaId]
    : undefined;

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-6">
      {/* Dossier Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--pp-rule)] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              {readOnly ? "Shared Report Dossier" : "Stress-Test Dossier"}
            </span>
            <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
              {run.runId}
            </span>
            {run.isShowcase && (
              <span className="rounded-sm border border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)]">
                Interactive $0 Showcase
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl text-[var(--pp-ink)]">
            {run.targetUrl}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--pp-ink-muted)] max-w-3xl">
            Goal: {run.goal}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => void handleToggleShare()}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
              >
                <Globe className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                {run.shareToken ? "Public Link Active" : "Enable Share Link"}
              </button>
              {run.shareToken && (
                <button
                  type="button"
                  onClick={() => void handleCopyShareUrl()}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--pp-ink)]"
                >
                  {shareCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--pp-pass)]" />
                      Copied /share/{run.shareToken.slice(0, 6)}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Share URL
                    </>
                  )}
                </button>
              )}
              <Link
                href={`/studio?url=${encodeURIComponent(run.targetUrl)}`}
                className="rounded-sm pp-btn-accent px-3 py-1.5 text-xs font-semibold"
              >
                Re-test URL
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Dossier Section Tabs */}
      <div className="inline-flex rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-1 gap-1">
        <button
          type="button"
          onClick={() => setTab("synthesis")}
          className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition ${
            tab === "synthesis"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <FileBarChart2 className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
          Executive Synthesis &amp; Video
        </button>
        <button
          type="button"
          onClick={() => setTab("scorecard")}
          className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition ${
            tab === "scorecard"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <Layers className="h-3.5 w-3.5 text-[var(--pp-pass)]" />
          Persona Scorecard
        </button>
        <button
          type="button"
          onClick={() => setTab("stage")}
          className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition ${
            tab === "stage"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <Eye className="h-3.5 w-3.5 text-[var(--pp-warn)]" />
          Frame-by-Frame Inspector
        </button>
      </div>

      {tab === "synthesis" && (
        <ExecutiveSynthesisPanel run={run} shareToken={shareToken} />
      )}

      {tab === "scorecard" && (
        <PostRunScorecard
          run={run}
          shareToken={shareToken}
          onSwitchToStage={() => setTab("stage")}
          onDebriefPersona={(pid) => setDebriefPersonaId(pid)}
          onInspectStep={(pid, stepIdx) => {
            setActivePersonaId(pid);
            setSelectedStepByPersona((prev) => ({ ...prev, [pid]: stepIdx }));
            setTab("stage");
          }}
        />
      )}

      {tab === "stage" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-7 xl:col-span-8">
            <ViewportStage
              run={run}
              shareToken={shareToken}
              selectedPersonas={run.personas}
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
              onAckStep={async () => undefined}
              onOpenScorecard={() => setTab("scorecard")}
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

      {debriefPersonaId && (
        <DebriefDrawer
          runId={run.runId}
          persona={debriefPersona}
          personaRun={debriefPersonaRun}
          apiKey={byokKey}
          readOnly={readOnly || Boolean(run.isShowcase)}
          shareToken={shareToken}
          onClose={() => setDebriefPersonaId(null)}
        />
      )}
    </div>
  );
}
