"use client";

import { Fragment, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  MessageCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  ConcordiaPersona,
  PersonaRunState,
  PersonaRunStatus,
  StepTrace,
  StressTestRun,
  UxIssueReport,
} from "@/lib/types";

function renderFrustrationSparkline(steps: StepTrace[]) {
  if (steps.length === 0) {
    return null;
  }
  const w = 88;
  const h = 24;
  const padY = 3;
  const usableH = h - padY * 2;
  const coords = steps.map((step, i) => {
    const x = steps.length === 1 ? w / 2 : (i / (steps.length - 1)) * (w - 8) + 4;
    const clampedFrust = Math.min(100, Math.max(0, step.components.frustration));
    const y = h - padY - (clampedFrust / 100) * usableH;
    const hasBug =
      Boolean(step.uxIssue) ||
      step.telemetry.deadClickDetected ||
      step.telemetry.networkErrors.length > 0 ||
      step.telemetry.consoleErrors.length > 0;
    return { x, y, hasBug, stepIndex: step.stepIndex };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const peakFrust = Math.max(...steps.map((s) => s.components.frustration));
  const strokeColor =
    peakFrust >= 75 ? "#E5481F" : peakFrust >= 45 ? "#E89B3C" : "#1E7A56";

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="mt-1.5 block rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]"
      aria-label="Frustration trajectory sparkline"
    >
      <line
        x1="2"
        y1={h / 2}
        x2={w - 2}
        y2={h / 2}
        stroke="currentColor"
        strokeOpacity="0.15"
        strokeDasharray="2 2"
        strokeWidth="1"
      />
      {coords.length > 1 && (
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
      )}
      {coords.map((c) => (
        <circle
          key={c.stepIndex}
          cx={c.x}
          cy={c.y}
          r={c.hasBug ? 2.6 : 1.7}
          fill={c.hasBug ? "#E5481F" : strokeColor}
        />
      ))}
    </svg>
  );
}

interface PostRunScorecardProps {
  run: StressTestRun;
  shareToken?: string | null;
  onSwitchToStage: () => void;
  onDebriefPersona: (personaId: string) => void;
  onInspectStep?: (personaId: string, stepArrayIndex: number) => void;
}

interface TriggeredBugItem {
  id: string;
  stepIndex: number;
  stepArrayIndex: number;
  kindLabel: string;
  badgeClasses: string;
  summary: string;
}

function collectTriggeredBugs(personaRun: PersonaRunState): TriggeredBugItem[] {
  const items: TriggeredBugItem[] = [];
  personaRun.steps.forEach((step, stepArrayIndex) => {
    step.telemetry.networkErrors.forEach((net, netIdx) => {
      items.push({
        id: `net-${step.stepIndex}-${netIdx}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: `HTTP ${net.status}`,
        badgeClasses:
          "border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]",
        summary: `${net.method} ${net.url}`,
      });
    });

    step.telemetry.consoleErrors.forEach((errMsg, errIdx) => {
      items.push({
        id: `con-${step.stepIndex}-${errIdx}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: "CONSOLE ERROR",
        badgeClasses:
          "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        summary: errMsg,
      });
    });

    if (step.telemetry.deadClickDetected) {
      const coords =
        step.action.denormX !== undefined && step.action.denormY !== undefined
          ? ` at (${Math.round(step.action.denormX)}, ${Math.round(step.action.denormY)})`
          : "";
      items.push({
        id: `dead-${step.stepIndex}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: "DEAD CLICK",
        badgeClasses:
          "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        summary: `No response after "${step.action.intent}"${coords}`,
      });
    }

    if (step.telemetry.overflowElements > 0) {
      items.push({
        id: `ovf-${step.stepIndex}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: "OVERFLOW",
        badgeClasses:
          "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        summary: `${step.telemetry.overflowElements} overflowing element(s) on ${step.telemetry.url}`,
      });
    }

    if (step.uxIssue) {
      items.push({
        id: `ux-${step.stepIndex}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: `${step.uxIssue.severity.toUpperCase()} UX`,
        badgeClasses:
          "border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]",
        summary: `[${step.uxIssue.category}] ${step.uxIssue.summary}`,
      });
    }
  });
  return items;
}

const SEVERITY_RANK: Record<UxIssueReport["severity"], number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function getTopUxIssue(issues: UxIssueReport[]): UxIssueReport | null {
  if (issues.length === 0) {
    return null;
  }
  return [...issues].sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
  )[0];
}

function countObjectiveBugs(personaRun: PersonaRunState): number {
  let count = 0;
  for (const step of personaRun.steps) {
    count += step.telemetry.consoleErrors.length;
    count += step.telemetry.networkErrors.length;
    if (step.telemetry.overflowElements > 0) {
      count += 1;
    }
    if (step.telemetry.deadClickDetected) {
      count += 1;
    }
  }
  return count;
}

function getOutcomeBadge(status: PersonaRunStatus) {
  switch (status) {
    case "completed":
      return {
        classes: "border-[var(--pp-pass)]/40 bg-[var(--pp-pass-soft)] text-[var(--pp-pass)]",
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
      };
    case "abandoned":
      return {
        classes: "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
      };
    case "blocked_by_bot_gate":
      return {
        classes: "border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]",
        icon: <ShieldAlert className="h-3.5 w-3.5" />,
      };
    default:
      return {
        classes: "border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]",
        icon: <XCircle className="h-3.5 w-3.5" />,
      };
  }
}

export function PostRunScorecard({
  run,
  shareToken = null,
  onSwitchToStage,
  onDebriefPersona,
  onInspectStep,
}: PostRunScorecardProps) {
  const [expandedPersonas, setExpandedPersonas] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const persona of run.personas) {
      const pRun = run.personaRuns[persona.id];
      if (pRun && (countObjectiveBugs(pRun) > 0 || pRun.uxIssues.length > 0)) {
        initial[persona.id] = true;
      }
    }
    return initial;
  });

  const togglePersonaBugs = (personaId: string) => {
    setExpandedPersonas((prev) => ({
      ...prev,
      [personaId]: !prev[personaId],
    }));
  };

  return (
    <section className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] text-[var(--pp-accent)]">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--pp-ink)]">
                Persona Scorecard &amp; Telemetry Ledger
              </h2>
              <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-2 py-0.5 text-[10px] font-mono-tabular uppercase text-[var(--pp-ink-muted)]">
                {run.status}
              </span>
            </div>
            <p className="text-xs text-[var(--pp-ink-muted)] truncate max-w-2xl">
              Target: <span className="text-[var(--pp-ink)]">{run.targetUrl}</span> - Goal:{" "}
              <span>{run.goal}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSwitchToStage}
          className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)] whitespace-nowrap"
        >
          <Eye className="h-3.5 w-3.5" />
          Back to Stage View
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/50 text-[10px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--pp-ink-muted)]">
              <th className="px-5 py-3">Persona</th>
              <th className="px-4 py-3">Outcome</th>
              <th className="px-4 py-3">Steps</th>
              <th className="px-4 py-3">Peak Frustration</th>
              <th className="px-4 py-3">Objective Bugs</th>
              <th className="px-4 py-3">Top UX Issue</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--pp-rule)] text-xs">
            {run.personas.map((persona: ConcordiaPersona) => {
              const pRun = run.personaRuns[persona.id];
              if (!pRun) {
                return null;
              }
              const badge = getOutcomeBadge(pRun.status);
              const objectiveBugs = countObjectiveBugs(pRun);
              const topIssue = getTopUxIssue(pRun.uxIssues);
              const bugItems = collectTriggeredBugs(pRun);
              const isExpanded = Boolean(expandedPersonas[persona.id]);

              return (
                <Fragment key={persona.id}>
                  <tr className="hover:bg-[var(--pp-surface-2)]/40 transition">
                    <td className="px-5 py-4 align-top">
                      <div className="font-semibold text-[var(--pp-ink)]">{persona.name}</div>
                      <div className="text-[11px] text-[var(--pp-accent)]">{persona.role}</div>
                      <div className="mt-1 text-[11px] font-mono-tabular text-[var(--pp-ink-faint)]">
                        {persona.deviceChaos.viewportWidth}x{persona.deviceChaos.viewportHeight} |{" "}
                        {persona.deviceChaos.networkLatencyMs}ms | {persona.deviceChaos.zoomPercent}%
                      </div>
                    </td>

                    <td className="px-4 py-4 align-top max-w-[220px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-mono-tabular ${badge.classes}`}
                      >
                        {badge.icon}
                        {pRun.status}
                      </span>
                      <p className="mt-1.5 text-[11px] text-[var(--pp-ink-muted)] leading-snug">
                        {pRun.outcomeReason || "Run completed."}
                      </p>
                    </td>

                    <td className="px-4 py-4 align-top font-mono-tabular text-[var(--pp-ink)] whitespace-nowrap">
                      {pRun.steps.length} / {run.maxSteps}
                    </td>

                    <td className="px-4 py-4 align-top">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 rounded-full bg-[var(--pp-surface-3)] overflow-hidden">
                          <div
                            className={`h-full ${
                              pRun.peakFrustration >= 75
                                ? "bg-[var(--pp-fail)]"
                                : pRun.peakFrustration >= 45
                                  ? "bg-[var(--pp-warn)]"
                                  : "bg-[var(--pp-pass)]"
                            }`}
                            style={{
                              width: `${Math.min(100, Math.max(0, pRun.peakFrustration))}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono-tabular font-semibold text-[var(--pp-ink)]">
                          {Math.round(pRun.peakFrustration)}%
                        </span>
                      </div>
                      {renderFrustrationSparkline(pRun.steps)}
                    </td>

                    <td className="px-4 py-4 align-top">
                      <button
                        type="button"
                        disabled={bugItems.length === 0}
                        onClick={() => togglePersonaBugs(persona.id)}
                        aria-expanded={isExpanded}
                        className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono-tabular text-[11px] whitespace-nowrap disabled:cursor-default ${
                          objectiveBugs > 0
                            ? "border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]"
                            : bugItems.length > 0
                              ? "border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]"
                              : "border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)]"
                        }`}
                      >
                        {bugItems.length > 0 &&
                          (isExpanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          ))}
                        <span>{objectiveBugs} triggered</span>
                      </button>
                    </td>

                    <td className="px-4 py-4 align-top max-w-[280px]">
                      {topIssue ? (
                        <div>
                          <span className="inline-block rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-tabular uppercase text-[var(--pp-warn)] mb-1">
                            {topIssue.severity} - {topIssue.category}
                          </span>
                          <p className="text-[11px] text-[var(--pp-ink)] leading-snug">
                            {topIssue.summary}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[var(--pp-ink-faint)]">None reported</span>
                      )}
                    </td>

                    <td className="px-5 py-4 align-top text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {pRun.video && (
                          <a
                            href={`/api/runs/${run.runId}/video/${persona.id}?download=1${
                              shareToken ? `&shareToken=${encodeURIComponent(shareToken)}` : ""
                            }`}
                            download={pRun.video.fileName}
                            className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)] transition"
                          >
                            <Download className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                            <span>Video</span>
                            {pRun.video.trimmedDurationMs !== undefined && (
                              <span className="font-mono-tabular text-[10px] text-[var(--pp-ink-muted)]">
                                {(pRun.video.trimmedDurationMs / 1000).toFixed(1)}s
                              </span>
                            )}
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onDebriefPersona(persona.id)}
                          className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Debrief Persona
                        </button>
                      </div>
                    </td>
                  </tr>

                  {isExpanded && bugItems.length > 0 && (
                    <tr className="bg-[var(--pp-surface-2)]/40">
                      <td colSpan={7} className="px-5 py-3">
                        <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-3 space-y-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--pp-ink-muted)]">
                            <Bug className="h-3.5 w-3.5 text-[var(--pp-fail)]" />
                            <span>Triggered Bugs &amp; Friction Details ({bugItems.length})</span>
                          </div>
                          <div className="space-y-1.5">
                            {bugItems.map((bug) => (
                              <div
                                key={bug.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0 flex-1">
                                  <span className="shrink-0 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink)]">
                                    Step {bug.stepIndex}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px] font-mono-tabular uppercase ${bug.badgeClasses}`}
                                  >
                                    {bug.kindLabel}
                                  </span>
                                  <span className="text-[11px] text-[var(--pp-ink)] break-all">
                                    {bug.summary}
                                  </span>
                                </div>
                                {onInspectStep && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onInspectStep(persona.id, bug.stepArrayIndex)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-2 py-1 text-[10px] font-mono-tabular text-[var(--pp-accent)] hover:border-[var(--pp-accent)] transition"
                                  >
                                    <span>Inspect Step {bug.stepIndex}</span>
                                    <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
