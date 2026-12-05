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
      return "border-rose-500/50 bg-rose-500/15 text-rose-300";
    case "high":
      return "border-orange-500/50 bg-orange-500/15 text-orange-300";
    case "medium":
      return "border-amber-500/50 bg-amber-500/15 text-amber-300";
    case "low":
    default:
      return "border-sky-500/50 bg-sky-500/15 text-sky-300";
  }
}

export function ReasoningSidePanel({
  persona,
  personaRun,
  step,
}: ReasoningSidePanelProps) {
  const [activeTab, setActiveTab] = useState<SideTab>("cot");

  return (
    <aside className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden h-full min-h-[540px]">
      {/* Tab Header */}
      <div className="grid grid-cols-3 border-b border-zinc-800 bg-zinc-950/70 p-1.5 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("cot")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "cot"
              ? "bg-zinc-800 text-zinc-100 shadow-sm"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Brain className="h-3.5 w-3.5 text-indigo-400" />
          Full CoT
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("concordia")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "concordia"
              ? "bg-zinc-800 text-zinc-100 shadow-sm"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <HeartPulse className="h-3.5 w-3.5 text-emerald-400" />
          Concordia
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("telemetry")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
            activeTab === "telemetry"
              ? "bg-zinc-800 text-zinc-100 shadow-sm"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Bug className="h-3.5 w-3.5 text-amber-400" />
          Telemetry
        </button>
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
        {!step ? (
          <div className="flex flex-col items-center justify-center text-center py-16 px-4">
            <Activity className="h-6 w-6 text-zinc-600 mb-2" />
            <p className="text-xs font-medium text-zinc-300">
              No reasoning trace selected
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">
              Launch a stress test to inspect Chain of Thought, Concordia components, and objective Game Master telemetry.
            </p>
          </div>
        ) : activeTab === "cot" ? (
          <>
            {/* Spoken Voiceover vs Full CoT Contrast */}
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                  <MessageSquareQuote className="h-3.5 w-3.5" />
                  1-Sentence Spoken Voiceover
                </span>
                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-mono text-indigo-200">
                  {step.voiceover.style}
                </span>
              </div>
              <p className="text-xs text-zinc-100 italic">
                &quot;{step.voiceover.monologue}&quot;
              </p>
            </div>

            {/* Action & Intent */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  <MousePointerClick className="h-3.5 w-3.5 text-sky-400" />
                  Computer Use Action
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-mono text-sky-300">
                  {step.action.name}
                </span>
              </div>
              <p className="text-xs text-zinc-200 leading-relaxed">
                {step.action.intent}
              </p>
              {(step.action.denormX !== undefined ||
                step.action.text ||
                step.action.url ||
                step.action.direction) && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono text-zinc-400">
                  {step.action.denormX !== undefined &&
                    step.action.denormY !== undefined && (
                      <span className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5">
                        xy=({Math.round(step.action.denormX)},{" "}
                        {Math.round(step.action.denormY)})
                      </span>
                    )}
                  {step.action.text && (
                    <span className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5">
                      text=&quot;{step.action.text}&quot;
                    </span>
                  )}
                  {step.action.direction && (
                    <span className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5">
                      dir={step.action.direction}
                    </span>
                  )}
                  {step.action.url && (
                    <span className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 truncate max-w-full">
                      url={step.action.url}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Full Chain of Thought */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                <Brain className="h-3.5 w-3.5 text-purple-400" />
                Full Internal Chain of Thought
              </div>
              <p className="whitespace-pre-wrap text-xs text-zinc-300 leading-relaxed font-mono">
                {step.fullChainOfThought}
              </p>
            </div>
          </>
        ) : activeTab === "concordia" ? (
          <>
            {/* AffectState */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  <HeartPulse className="h-3.5 w-3.5 text-rose-400" />
                  AffectState
                </span>
                {persona && (
                  <span className="text-[11px] font-mono text-zinc-500">
                    budget: {persona.patienceBudget}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
                  <span className="text-[11px] text-zinc-400">Frustration</span>
                  <p className="text-lg font-mono font-semibold text-rose-300">
                    {Math.round(step.components.frustration)}%
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
                  <span className="text-[11px] text-zinc-400">Confidence</span>
                  <p className="text-lg font-mono font-semibold text-sky-300">
                    {Math.round(step.components.confidence)}%
                  </p>
                </div>
              </div>
            </div>

            {/* SelfPerception */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                <Eye className="h-3.5 w-3.5 text-indigo-400" />
                SelfPerception
              </div>
              <p className="text-xs text-zinc-200 leading-relaxed">
                {step.components.selfPerception}
              </p>
            </div>

            {/* SituationPerception */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                <Compass className="h-3.5 w-3.5 text-emerald-400" />
                SituationPerception
              </div>
              <p className="text-xs text-zinc-200 leading-relaxed">
                {step.components.situationPerception}
              </p>
            </div>

            {/* AssociativeMemory */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  AssociativeMemory ({step.components.retrievedMemories.length})
                </span>
              </div>
              {step.components.retrievedMemories.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No prior memories retrieved on this step.
                </p>
              ) : (
                <div className="space-y-2">
                  {step.components.retrievedMemories.map((mem, idx) => (
                    <div
                      key={`${mem.stepIndex}-${idx}`}
                      className="rounded-lg border border-zinc-800 bg-zinc-900/80 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-zinc-500">
                          Step {mem.stepIndex + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-purple-500/15 border border-purple-500/30 px-1.5 py-0.5 text-[10px] font-mono text-purple-300">
                            salience {mem.salience.toFixed(2)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                              mem.frustrationDelta > 0
                                ? "bg-rose-500/15 text-rose-300"
                                : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {mem.frustrationDelta >= 0 ? "+" : ""}
                            {mem.frustrationDelta} frust
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-zinc-200">{mem.observation}</p>
                      <p className="text-[11px] text-zinc-400">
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
            {/* UX Issue Severity Card */}
            {step.uxIssue ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <AlertOctagon className="h-3.5 w-3.5 text-amber-400" />
                    UX Issue Reported
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
                      {step.uxIssue.category}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase ${severityBadgeClass(
                        step.uxIssue.severity
                      )}`}
                    >
                      {step.uxIssue.severity}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-zinc-200 leading-relaxed">
                  {step.uxIssue.summary}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  UX Issue Reported
                </span>
                <p className="text-xs text-zinc-500 mt-1">
                  No UX issue flagged on step {step.stepIndex + 1}. Total run UX issues:{" "}
                  {personaRun?.uxIssues.length ?? 0}.
                </p>
              </div>
            )}

            {/* Objective Telemetry Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <span className="text-[11px] text-zinc-400">Load Time</span>
                <p className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {step.telemetry.loadTimeMs} ms
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <span className="text-[11px] text-zinc-400">Overflow Elements</span>
                <p
                  className={`text-sm font-mono font-semibold mt-0.5 ${
                    step.telemetry.overflowElements > 0
                      ? "text-amber-300"
                      : "text-emerald-300"
                  }`}
                >
                  {step.telemetry.overflowElements}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <span className="text-[11px] text-zinc-400">Dead Click</span>
                <p
                  className={`text-sm font-mono font-semibold mt-0.5 ${
                    step.telemetry.deadClickDetected
                      ? "text-rose-300"
                      : "text-zinc-300"
                  }`}
                >
                  {step.telemetry.deadClickDetected ? "DETECTED" : "No"}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <span className="text-[11px] text-zinc-400">Bot Gate</span>
                <p
                  className={`text-sm font-mono font-semibold mt-0.5 ${
                    step.telemetry.botGateDetected
                      ? "text-orange-300"
                      : "text-zinc-300"
                  }`}
                >
                  {step.telemetry.botGateDetected ? "DETECTED" : "Clear"}
                </p>
              </div>
            </div>

            {step.telemetry.botGateDetected && step.telemetry.botGateReason && (
              <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-3 flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-orange-400 shrink-0 mt-0.5" />
                <p className="text-xs text-orange-200">
                  {step.telemetry.botGateReason}
                </p>
              </div>
            )}

            {/* Console Errors */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                <Terminal className="h-3.5 w-3.5 text-rose-400" />
                Console Errors ({step.telemetry.consoleErrors.length})
              </div>
              {step.telemetry.consoleErrors.length === 0 ? (
                <p className="text-xs text-zinc-500">None</p>
              ) : (
                <ul className="space-y-1.5">
                  {step.telemetry.consoleErrors.map((err, i) => (
                    <li
                      key={i}
                      className="rounded bg-rose-500/10 border border-rose-500/20 px-2 py-1 text-[11px] font-mono text-rose-200 break-all"
                    >
                      {err}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Network Errors */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                <Network className="h-3.5 w-3.5 text-amber-400" />
                Network Errors ({step.telemetry.networkErrors.length})
              </div>
              {step.telemetry.networkErrors.length === 0 ? (
                <p className="text-xs text-zinc-500">None</p>
              ) : (
                <ul className="space-y-1.5">
                  {step.telemetry.networkErrors.map((net, i) => (
                    <li
                      key={i}
                      className="rounded bg-amber-500/10 border border-amber-500/20 px-2 py-1 text-[11px] font-mono text-amber-200 break-all"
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
