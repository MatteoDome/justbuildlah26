"use client";

import { useState } from "react";
import {
  Activity,
  AlertOctagon,
  Brain,
  Bug,
  Compass,
  Eye,
  HeartPulse,
  MessageSquareQuote,
  MousePointerClick,
  Network,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type {
  ConcordiaPersona,
  PersonaRunState,
  StepTrace,
  UxIssueReport,
} from "@/lib/types";

interface ReasoningSidePanelProps {
  persona: ConcordiaPersona | undefined;
  personaRun: PersonaRunState | undefined;
  step: StepTrace | undefined;
}

type SideTab = "cot" | "concordia" | "telemetry";

function severityBadgeClass(severity: UxIssueReport["severity"]) {
  switch (severity) {
    case "critical":
      return "border-[var(--pp-fail)]/50 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]";
    case "high":
      return "border-[var(--pp-accent)]/50 bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]";
    case "medium":
      return "border-[var(--pp-warn)]/50 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]";
    case "low":
    default:
      return "border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)]";
  }
}

export function ReasoningSidePanel({
  persona,
  personaRun,
  step,
}: ReasoningSidePanelProps) {
  const [activeTab, setActiveTab] = useState<SideTab>("cot");

  return (
    <aside className="flex flex-col rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden h-full min-h-[540px]">
      {/* Tab Header */}
      <div className="grid grid-cols-3 border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-1 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("cot")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-sm px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "cot"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <Brain className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
          Full CoT
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("concordia")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-sm px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "concordia"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <HeartPulse className="h-3.5 w-3.5 text-[var(--pp-pass)]" />
          Concordia
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("telemetry")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-sm px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "telemetry"
              ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
              : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
          }`}
        >
          <Bug className="h-3.5 w-3.5 text-[var(--pp-warn)]" />
          Telemetry
        </button>
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
        {!step ? (
          <div className="flex flex-col items-center justify-center text-center py-16 px-4">
            <Activity className="h-6 w-6 text-[var(--pp-ink-faint)] mb-2" />
            <p className="text-xs font-medium text-[var(--pp-ink)]">
              No reasoning trace selected
            </p>
            <p className="text-[11px] text-[var(--pp-ink-muted)] mt-1">
              Launch a stress test to inspect Chain of Thought, Concordia components, and
              objective Game Master telemetry.
            </p>
          </div>
        ) : activeTab === "cot" ? (
          <>
            <div className="rounded-sm border border-[var(--pp-accent)]/35 bg-[var(--pp-accent-soft)] p-3">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-accent)]">
                  <MessageSquareQuote className="h-3.5 w-3.5" />
                  Spoken Voiceover
                </span>
                <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                  {step.voiceover.style}
                </span>
              </div>
              <p className="font-display italic text-base text-[var(--pp-ink)]">
                &quot;{step.voiceover.monologue}&quot;
              </p>
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  <MousePointerClick className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                  Computer Use Action
                </span>
                <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-1.5 py-0.5 text-[11px] font-mono-tabular text-[var(--pp-ink)]">
                  {step.action.name}
                </span>
              </div>
              <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                {step.action.intent}
              </p>
              {(step.action.denormX !== undefined ||
                step.action.text ||
                step.action.url ||
                step.action.direction) && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono-tabular text-[var(--pp-ink-muted)]">
                  {step.action.denormX !== undefined &&
                    step.action.denormY !== undefined && (
                      <span className="rounded-sm bg-[var(--pp-surface)] border border-[var(--pp-rule)] px-1.5 py-0.5">
                        xy=({Math.round(step.action.denormX)},{" "}
                        {Math.round(step.action.denormY)})
                      </span>
                    )}
                  {step.action.text && (
                    <span className="rounded-sm bg-[var(--pp-surface)] border border-[var(--pp-rule)] px-1.5 py-0.5">
                      text=&quot;{step.action.text}&quot;
                    </span>
                  )}
                  {step.action.direction && (
                    <span className="rounded-sm bg-[var(--pp-surface)] border border-[var(--pp-rule)] px-1.5 py-0.5">
                      dir={step.action.direction}
                    </span>
                  )}
                  {step.action.url && (
                    <span className="rounded-sm bg-[var(--pp-surface)] border border-[var(--pp-rule)] px-1.5 py-0.5 truncate max-w-full">
                      url={step.action.url}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)] mb-2">
                <Brain className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                Full Internal Chain of Thought
              </div>
              <p className="whitespace-pre-wrap text-xs text-[var(--pp-ink-muted)] leading-relaxed font-mono-tabular">
                {step.fullChainOfThought}
              </p>
            </div>
          </>
        ) : activeTab === "concordia" ? (
          <>
            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  <HeartPulse className="h-3.5 w-3.5 text-[var(--pp-fail)]" />
                  AffectState
                </span>
                {persona && (
                  <span className="text-[11px] font-mono-tabular text-[var(--pp-ink-faint)]">
                    budget: {persona.patienceBudget}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-2.5">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Frustration</span>
                  <p className="text-lg font-mono-tabular font-semibold text-[var(--pp-fail)]">
                    {Math.round(step.components.frustration)}%
                  </p>
                </div>
                <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-2.5">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Confidence</span>
                  <p className="text-lg font-mono-tabular font-semibold text-[var(--pp-pass)]">
                    {Math.round(step.components.confidence)}%
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)] mb-1.5">
                <Eye className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                SelfPerception
              </div>
              <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                {step.components.selfPerception}
              </p>
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)] mb-1.5">
                <Compass className="h-3.5 w-3.5 text-[var(--pp-pass)]" />
                SituationPerception
              </div>
              <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                {step.components.situationPerception}
              </p>
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  AssociativeMemory ({step.components.retrievedMemories.length})
                </span>
              </div>
              {step.components.retrievedMemories.length === 0 ? (
                <p className="text-xs text-[var(--pp-ink-faint)]">
                  No prior memories retrieved on this step.
                </p>
              ) : (
                <div className="space-y-2">
                  {step.components.retrievedMemories.map((mem, idx) => (
                    <div
                      key={`${mem.stepIndex}-${idx}`}
                      className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono-tabular text-[var(--pp-ink-faint)]">
                          Step {mem.stepIndex}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                            salience {mem.salience.toFixed(1)}
                          </span>
                          <span
                            className={`rounded-sm px-1.5 py-0.5 text-[10px] font-mono-tabular ${
                              mem.frustrationDelta > 0
                                ? "bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]"
                                : "bg-[var(--pp-pass-soft)] text-[var(--pp-pass)]"
                            }`}
                          >
                            {mem.frustrationDelta >= 0 ? "+" : ""}
                            {mem.frustrationDelta} frust
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--pp-ink)]">{mem.observation}</p>
                      <p className="text-[11px] text-[var(--pp-ink-muted)]">
                        Outcome: {mem.outcome}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {step.uxIssue ? (
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                    <AlertOctagon className="h-3.5 w-3.5 text-[var(--pp-warn)]" />
                    UX Issue Reported
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-sm bg-[var(--pp-surface)] border border-[var(--pp-rule)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                      {step.uxIssue.category}
                    </span>
                    <span
                      className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-mono-tabular uppercase ${severityBadgeClass(
                        step.uxIssue.severity
                      )}`}
                    >
                      {step.uxIssue.severity}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                  {step.uxIssue.summary}
                </p>
              </div>
            ) : (
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  UX Issue Reported
                </span>
                <p className="text-xs text-[var(--pp-ink-faint)] mt-1">
                  No UX issue flagged on step {step.stepIndex}. Total run UX issues:{" "}
                  {personaRun?.uxIssues.length ?? 0}.
                </p>
              </div>
            )}

            {/* Objective Telemetry Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">Load Time</span>
                <p className="text-sm font-mono-tabular font-semibold text-[var(--pp-ink)] mt-0.5">
                  {step.telemetry.loadTimeMs} ms
                </p>
              </div>
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">Overflow Elements</span>
                <p
                  className={`text-sm font-mono-tabular font-semibold mt-0.5 ${
                    step.telemetry.overflowElements > 0
                      ? "text-[var(--pp-warn)]"
                      : "text-[var(--pp-pass)]"
                  }`}
                >
                  {step.telemetry.overflowElements}
                </p>
              </div>
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">Dead Click</span>
                <p
                  className={`text-sm font-mono-tabular font-semibold mt-0.5 ${
                    step.telemetry.deadClickDetected
                      ? "text-[var(--pp-fail)]"
                      : "text-[var(--pp-ink)]"
                  }`}
                >
                  {step.telemetry.deadClickDetected ? "DETECTED" : "No"}
                </p>
              </div>
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">Bot Gate</span>
                <p
                  className={`text-sm font-mono-tabular font-semibold mt-0.5 ${
                    step.telemetry.botGateDetected
                      ? "text-[var(--pp-warn)]"
                      : "text-[var(--pp-ink)]"
                  }`}
                >
                  {step.telemetry.botGateDetected ? "DETECTED" : "Clear"}
                </p>
              </div>
            </div>

            {step.telemetry.webVitals && (
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
                <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  Web Vitals
                </span>
                <div className="mt-1.5 flex items-center gap-4 font-mono-tabular text-xs text-[var(--pp-ink)]">
                  <span>TTFB: {step.telemetry.webVitals.ttfbMs} ms</span>
                  {step.telemetry.webVitals.lcpMs !== undefined && (
                    <span>FCP/LCP: {step.telemetry.webVitals.lcpMs} ms</span>
                  )}
                </div>
              </div>
            )}

            {step.telemetry.accessibility &&
              step.telemetry.accessibility.issues.length > 0 && (
                <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3 space-y-1.5">
                  <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                    Accessibility Checks ({step.telemetry.accessibility.issues.length})
                  </span>
                  {step.telemetry.accessibility.issues.map((a11y, i) => (
                    <div
                      key={i}
                      className="rounded-sm border border-[var(--pp-warn)]/30 bg-[var(--pp-warn-soft)] px-2 py-1 text-[11px] font-mono-tabular text-[var(--pp-warn)]"
                    >
                      {a11y.sample}
                    </div>
                  ))}
                </div>
              )}

            {step.telemetry.botGateDetected && step.telemetry.botGateReason && (
              <div className="rounded-sm border border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] p-3 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-[var(--pp-warn)] shrink-0 mt-0.5" />
                <p className="text-xs text-[var(--pp-warn)]">
                  {step.telemetry.botGateReason}
                </p>
              </div>
            )}

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)] mb-2">
                <Terminal className="h-3.5 w-3.5 text-[var(--pp-fail)]" />
                Console Errors ({step.telemetry.consoleErrors.length})
              </div>
              {step.telemetry.consoleErrors.length === 0 ? (
                <p className="text-xs text-[var(--pp-ink-faint)]">None</p>
              ) : (
                <ul className="space-y-1.5">
                  {step.telemetry.consoleErrors.map((err, i) => (
                    <li
                      key={i}
                      className="rounded-sm bg-[var(--pp-fail-soft)] border border-[var(--pp-fail)]/30 px-2 py-1 text-[11px] font-mono-tabular text-[var(--pp-fail)] break-all"
                    >
                      {err}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)] mb-2">
                <Network className="h-3.5 w-3.5 text-[var(--pp-warn)]" />
                Network Errors ({step.telemetry.networkErrors.length})
              </div>
              {step.telemetry.networkErrors.length === 0 ? (
                <p className="text-xs text-[var(--pp-ink-faint)]">None</p>
              ) : (
                <ul className="space-y-1.5">
                  {step.telemetry.networkErrors.map((net, i) => (
                    <li
                      key={i}
                      className="rounded-sm bg-[var(--pp-warn-soft)] border border-[var(--pp-warn)]/30 px-2 py-1 text-[11px] font-mono-tabular text-[var(--pp-warn)] break-all"
                    >
                      <span className="font-semibold">{net.status}</span>{" "}
                      <span>{net.method}</span> {net.url}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
