"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Crosshair } from "lucide-react";
import type { StressTestRun } from "@/lib/types";

export function LandingSpecimen({ showcaseRun }: { showcaseRun: StressTestRun }) {
  const [personaIdx, setPersonaIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(2); // Start on dramatic Step 3 HTTP 500 for Maya

  const persona = showcaseRun.personas[personaIdx] ?? showcaseRun.personas[0];
  const pRun = showcaseRun.personaRuns[persona.id];
  const steps = pRun?.steps ?? [];
  const clampedStepIdx = Math.min(Math.max(stepIdx, 0), Math.max(0, steps.length - 1));
  const step = steps[clampedStepIdx];

  const handleSelectPersona = (idx: number) => {
    setPersonaIdx(idx);
    const nextPersona = showcaseRun.personas[idx];
    const nextSteps = showcaseRun.personaRuns[nextPersona.id]?.steps ?? [];
    setStepIdx(Math.max(0, nextSteps.length - 1));
  };

  const hasReticle =
    step?.action.denormX !== undefined && step?.action.denormY !== undefined;
  const leftPct = hasReticle
    ? Math.min(96, Math.max(4, (step.action.denormX! / persona.deviceChaos.viewportWidth) * 100))
    : 50;
  const topPct = hasReticle
    ? Math.min(92, Math.max(8, (step.action.denormY! / persona.deviceChaos.viewportHeight) * 100))
    : 50;

  return (
    <div className="rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] shadow-[var(--pp-shadow)] overflow-hidden">
      {/* Specimen Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pp-rule)] px-4 py-2.5 bg-[var(--pp-surface-2)]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[var(--pp-accent)]" />
          <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
            Recorded Specimen · Open Source Demo
          </span>
        </div>
        <Link
          href={`/runs/${showcaseRun.runId}`}
          className="inline-flex items-center gap-1 font-mono-tabular text-[11px] font-medium text-[var(--pp-accent)] hover:underline"
        >
          Open Full Dossier
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>

      {/* Persona Selector Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-[var(--pp-rule)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--pp-rule)]">
        {showcaseRun.personas.map((p, idx) => {
          const pr = showcaseRun.personaRuns[p.id];
          const active = idx === personaIdx;
          const abandoned = pr?.status === "abandoned";
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPersona(idx)}
              className={`px-3 py-2.5 text-left transition ${
                active
                  ? "bg-[var(--pp-surface)]"
                  : "bg-[var(--pp-surface-2)]/50 hover:bg-[var(--pp-surface)]/80"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--pp-ink)] truncate">
                  {p.name}
                </span>
                <span
                  className={`font-mono-tabular text-[10px] uppercase ${
                    abandoned ? "text-[var(--pp-fail)]" : "text-[var(--pp-pass)]"
                  }`}
                >
                  {pr?.status}
                </span>
              </div>
              <div className="mt-0.5 font-mono-tabular text-[10px] text-[var(--pp-ink-muted)] truncate">
                {p.deviceChaos.viewportWidth}x{p.deviceChaos.viewportHeight} · {p.deviceChaos.zoomPercent}%
              </div>
            </button>
          );
        })}
      </div>

      {/* Viewport Preview Frame */}
      <div className="relative bg-[var(--pp-stage-bg)] p-3 sm:p-4">
        <div className="relative mx-auto overflow-hidden rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] aspect-[16/10] max-h-[340px]">
          {step?.screenshotBase64 && (
            <img
              src={`data:${step.screenshotMimeType || "image/svg+xml"};base64,${step.screenshotBase64}`}
              alt={`${persona.name} step ${step.stepIndex}`}
              className="h-full w-full object-contain"
            />
          )}
          {hasReticle && (
            <div
              className="pointer-events-none absolute z-10"
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                transform: "translate(-50%, -50%)",
              }}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]">
                <Crosshair className="h-3.5 w-3.5" />
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Step Scrub + Monologue & Telemetry Readout */}
      {step && (
        <div className="border-t border-[var(--pp-rule)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={clampedStepIdx <= 0}
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                aria-label="Previous specimen step"
                className="rounded-sm border border-[var(--pp-rule)] p-1 text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {steps.map((s, i) => (
                <button
                  key={s.stepIndex}
                  type="button"
                  onClick={() => setStepIdx(i)}
                  className={`px-2 py-0.5 rounded-sm font-mono-tabular text-[11px] transition ${
                    i === clampedStepIdx
                      ? "pp-btn-accent font-semibold"
                      : "border border-[var(--pp-rule)] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                  }`}
                >
                  0{s.stepIndex}
                </button>
              ))}
              <button
                type="button"
                disabled={clampedStepIdx >= steps.length - 1}
                onClick={() => setStepIdx((s) => Math.min(steps.length - 1, s + 1))}
                aria-label="Next specimen step"
                className="rounded-sm border border-[var(--pp-rule)] p-1 text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)] disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-3 font-mono-tabular text-[11px]">
              <span className="text-[var(--pp-ink-muted)]">
                FRUSTRATION{" "}
                <strong
                  className={
                    step.components.frustration >= 75
                      ? "text-[var(--pp-fail)]"
                      : "text-[var(--pp-ink)]"
                  }
                >
                  {Math.round(step.components.frustration)}%
                </strong>
              </span>
              <span className="text-[var(--pp-ink-muted)]">
                NET ERR{" "}
                <strong
                  className={
                    step.telemetry.networkErrors.length > 0
                      ? "text-[var(--pp-fail)]"
                      : "text-[var(--pp-pass)]"
                  }
                >
                  {step.telemetry.networkErrors.length}
                </strong>
              </span>
            </div>
          </div>

          <p className="font-display italic text-lg leading-snug text-[var(--pp-ink)]">
            &ldquo;{step.voiceover.monologue}&rdquo;
          </p>

          {step.uxIssue && (
            <div className="flex items-baseline gap-2 border-t border-[var(--pp-rule)] pt-2.5 text-xs">
              <span className="font-mono-tabular text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)] shrink-0">
                {step.uxIssue.severity}
              </span>
              <span className="text-[var(--pp-ink-muted)]">{step.uxIssue.summary}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
