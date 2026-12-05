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
    peakFrust >= 75 ? "#f43f5e" : peakFrust >= 45 ? "#f59e0b" : "#10b981";

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="mt-1.5 block rounded border border-zinc-800/80 bg-zinc-950/60"
      aria-label="Frustration trajectory sparkline"
    >
      <line x1="2" y1={h / 2} x2={w - 2} y2={h / 2} stroke="#27272a" strokeDasharray="2 2" strokeWidth="1" />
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
          fill={c.hasBug ? "#fb7185" : strokeColor}
        />
      ))}
    </svg>
  );
}

interface PostRunScorecardProps {
  run: StressTestRun;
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
        badgeClasses: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        summary: `${net.method} ${net.url}`,
      });
    });

    step.telemetry.consoleErrors.forEach((errMsg, errIdx) => {
      items.push({
        id: `con-${step.stepIndex}-${errIdx}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: "CONSOLE ERROR",
        badgeClasses: "border-orange-500/40 bg-orange-500/15 text-orange-300",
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
        badgeClasses: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        summary: `No response after "${step.action.intent}"${coords}`,
      });
    }

    if (step.telemetry.overflowElements > 0) {
      items.push({
        id: `ovf-${step.stepIndex}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: "OVERFLOW",
        badgeClasses: "border-yellow-500/40 bg-yellow-500/15 text-yellow-300",
        summary: `${step.telemetry.overflowElements} overflowing element(s) on ${step.telemetry.url}`,
      });
    }

    if (step.uxIssue) {
      items.push({
        id: `ux-${step.stepIndex}`,
        stepIndex: step.stepIndex,
        stepArrayIndex,
        kindLabel: `${step.uxIssue.severity.toUpperCase()} UX`,
        badgeClasses: "border-indigo-500/40 bg-indigo-500/15 text-indigo-300",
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
        classes: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
      };
    case "abandoned":
      return {
        classes: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
      };
    case "blocked_by_bot_gate":
      return {
        classes: "border-orange-500/40 bg-orange-500/15 text-orange-300",
        icon: <ShieldAlert className="h-3.5 w-3.5" />,
      };
    default:
      return {
        classes: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        icon: <XCircle className="h-3.5 w-3.5" />,
      };
  }
}

export function PostRunScorecard({
  run,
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
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/70 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                Post-Run Stress-Test Scorecard
              </h2>
              <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] font-mono uppercase text-zinc-300">
                {run.status}
              </span>
            </div>
            <p className="text-xs text-zinc-400 truncate max-w-2xl">
              Target: <span className="text-zinc-200">{run.targetUrl}</span> - Goal:{" "}
              <span className="text-zinc-300">{run.goal}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSwitchToStage}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition"
        >
          <Eye className="h-3.5 w-3.5" />
          Back to Stage View
        </button>
      </div>

      {/* Comparison Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/40 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <th className="px-5 py-3">Persona</th>
              <th className="px-4 py-3">Outcome</th>
              <th className="px-4 py-3">Steps</th>
              <th className="px-4 py-3">Peak Frustration</th>
              <th className="px-4 py-3">Objective Bugs</th>
              <th className="px-4 py-3">Top UX Issue</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80 text-xs">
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
                  <tr className="hover:bg-zinc-900/60 transition">
                    <td className="px-5 py-4 align-top">
                      <div className="font-semibold text-zinc-100">{persona.name}</div>
                      <div className="text-[11px] text-indigo-300">{persona.role}</div>
                      <div className="mt-1 text-[11px] font-mono text-zinc-500">
                        {persona.deviceChaos.viewportWidth}x{persona.deviceChaos.viewportHeight} |{" "}
                        {persona.deviceChaos.networkLatencyMs}ms | {persona.deviceChaos.zoomPercent}%
                      </div>
                    </td>

                    <td className="px-4 py-4 align-top max-w-[220px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono ${badge.classes}`}
                      >
                        {badge.icon}
                        {pRun.status}
                      </span>
                      <p className="mt-1.5 text-[11px] text-zinc-400 leading-snug">
                        {pRun.outcomeReason || "Run completed."}
                      </p>
                    </td>

                    <td className="px-4 py-4 align-top font-mono text-zinc-200">
                      {pRun.steps.length} / {run.maxSteps}
                    </td>

                    <td className="px-4 py-4 align-top">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-20 rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full ${
                              pRun.peakFrustration >= 75
                                ? "bg-rose-500"
                                : pRun.peakFrustration >= 45
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`}
                            style={{
                              width: `${Math.min(100, Math.max(0, pRun.peakFrustration))}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono font-semibold text-zinc-200">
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
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] transition disabled:cursor-default ${
                          objectiveBugs > 0
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                            : bugItems.length > 0
                              ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20"
                              : "border-zinc-700 bg-zinc-800 text-zinc-400"
                        }`}
                        title={
                          bugItems.length > 0
                            ? "Toggle triggered bugs and UX friction log"
                            : "No bugs detected"
                        }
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
                          <span className="inline-block rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono uppercase text-amber-300 mb-1">
                            {topIssue.severity} - {topIssue.category}
                          </span>
                          <p className="text-[11px] text-zinc-300 leading-snug">
                            {topIssue.summary}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-500">None reported</span>
                      )}
                    </td>

                    <td className="px-5 py-4 align-top text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {pRun.video && (
                          <a
                            href={`/api/runs/${run.runId}/video/${persona.id}`}
                            download={pRun.video.fileName}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800 transition"
                            title={`Download narrated journey recording (${
                              pRun.video.trimmedDurationMs
                                ? `${(pRun.video.trimmedDurationMs / 1000).toFixed(1)}s `
                                : ""
                            }${pRun.video.mimeType === "video/mp4" ? "MP4" : "WebM"})`}
                          >
                            <Download className="h-3.5 w-3.5 text-sky-400" />
                            <span>Video</span>
                            {pRun.video.trimmedDurationMs !== undefined && (
                              <span className="font-mono text-[10px] text-zinc-400">
                                {(pRun.video.trimmedDurationMs / 1000).toFixed(1)}s
                              </span>
                            )}
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onDebriefPersona(persona.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Debrief Persona
                        </button>
                      </div>
                    </td>
                  </tr>

                  {isExpanded && bugItems.length > 0 && (
                    <tr className="bg-zinc-950/65">
                      <td colSpan={7} className="px-5 py-3">
                        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 space-y-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                            <Bug className="h-3.5 w-3.5 text-rose-400" />
                            <span>
                              Triggered Bugs &amp; Friction Details ({bugItems.length})
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {bugItems.map((bug) => (
                              <div
                                key={bug.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950/80 px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0 flex-1">
                                  <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
                                    Step {bug.stepIndex}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase ${bug.badgeClasses}`}
                                  >
                                    {bug.kindLabel}
                                  </span>
                                  <span className="text-[11px] text-zinc-200 break-all">
                                    {bug.summary}
                                  </span>
                                </div>
                                {onInspectStep && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onInspectStep(persona.id, bug.stepArrayIndex)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-sky-300 hover:border-sky-500/50 hover:bg-zinc-800 transition"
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
