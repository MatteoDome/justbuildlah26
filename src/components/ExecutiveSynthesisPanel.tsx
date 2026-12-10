"use client";

import { useState } from "react";
import { Check, Copy, Download, FileText, Film, ShieldAlert } from "lucide-react";
import {
  buildDeterministicSynthesis,
  formatIssueTicket,
  formatMarkdownReport,
} from "@/lib/analysis/synthesis";
import type { StressTestRun, SynthesizedIssue } from "@/lib/types";

function severityBadge(severity: SynthesizedIssue["severity"]) {
  switch (severity) {
    case "critical":
      return "border-[var(--pp-fail)]/50 bg-[var(--pp-fail-soft)] text-[var(--pp-fail)]";
    case "high":
      return "border-[var(--pp-accent)]/50 bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]";
    case "medium":
      return "border-[var(--pp-warn)]/50 bg-[var(--pp-warn-soft)] text-[var(--pp-warn)]";
    default:
      return "border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)]";
  }
}

export function ExecutiveSynthesisPanel({
  run,
  shareToken = null,
}: {
  run: StressTestRun;
  shareToken?: string | null;
}) {
  const synthesis = run.synthesis ?? buildDeterministicSynthesis(run);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ticketFormat, setTicketFormat] = useState<"github" | "linear" | "jira">("github");

  const videoPersonas = run.personas.filter((p) => run.personaRuns[p.id]?.video);
  const [activeVideoPersonaId, setActiveVideoPersonaId] = useState<string>(
    videoPersonas[0]?.id ?? ""
  );

  const handleCopyTicket = async (issue: SynthesizedIssue) => {
    const text = formatIssueTicket(issue, run, ticketFormat);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(issue.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard permission errors.
    }
  };

  const handleDownloadMarkdown = () => {
    const md = formatMarkdownReport(run);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `personapulse-${run.runId.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const clean = {
      ...run,
      personaRuns: Object.fromEntries(
        Object.entries(run.personaRuns).map(([pid, pr]) => [
          pid,
          {
            ...pr,
            steps: pr.steps.map((s) => ({
              ...s,
              screenshotBase64: s.screenshotBase64 ? "[omitted]" : "",
              voiceover: { ...s.voiceover, audioBase64: null },
            })),
          },
        ])
      ),
    };
    const blob = new Blob([JSON.stringify(clean, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `personapulse-${run.runId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Executive Metrics Strip */}
      <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--pp-rule)]">
          <div className="p-5">
            <div className="font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--pp-ink-muted)]">
              UX Health Score
            </div>
            <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              {synthesis.overallScore}
              <span className="text-lg text-[var(--pp-ink-faint)]">/100</span>
            </div>
          </div>

          <div className="p-5">
            <div className="font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--pp-ink-muted)]">
              Goal Completion
            </div>
            <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              {synthesis.completionRate}%
            </div>
          </div>

          <div className="p-5">
            <div className="font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--pp-ink-muted)]">
              Avg Peak Frustration
            </div>
            <div
              className={`font-display text-4xl mt-1 ${
                synthesis.avgPeakFrustration >= 70
                  ? "text-[var(--pp-fail)]"
                  : "text-[var(--pp-ink)]"
              }`}
            >
              {synthesis.avgPeakFrustration}%
            </div>
          </div>

          <div className="p-5">
            <div className="font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--pp-ink-muted)]">
              Deduplicated Issues
            </div>
            <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              {synthesis.issues.length}
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--pp-rule)] p-5 bg-[var(--pp-surface-2)]/50 space-y-2">
          <p className="text-xs sm:text-sm text-[var(--pp-ink)] leading-relaxed">
            {synthesis.narrativeSummary}
          </p>
          <p className="text-xs font-medium text-[var(--pp-accent)]">
            {synthesis.topRecommendation}
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
            >
              <FileText className="h-3.5 w-3.5" />
              Export Markdown Report
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Telemetry JSON
            </button>
          </div>
        </div>
      </div>

      {/* Inline Video Player (HTTP Range 206 streaming) */}
      {videoPersonas.length > 0 && (
        <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--pp-ink)]">
              <Film className="h-4 w-4 text-[var(--pp-accent)]" />
              <span>Inline Narrated Journey Replay</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {videoPersonas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveVideoPersonaId(p.id)}
                  className={`rounded-sm px-2.5 py-1 text-xs font-medium border transition ${
                    activeVideoPersonaId === p.id
                      ? "pp-btn-accent border-transparent"
                      : "border-[var(--pp-rule)] bg-[var(--pp-surface)] text-[var(--pp-ink-muted)]"
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
          {activeVideoPersonaId && (
            <div className="bg-black p-3 flex justify-center">
              <video
                key={activeVideoPersonaId}
                controls
                preload="metadata"
                className="max-h-[420px] w-auto rounded-sm"
                src={`/api/runs/${run.runId}/video/${activeVideoPersonaId}${
                  shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : ""
                }`}
              />
            </div>
          )}
        </div>
      )}

      {/* Clustered Issues + Ticket Export */}
      <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-5 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[var(--pp-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--pp-ink)]">
              Prioritized Root-Cause Findings ({synthesis.issues.length})
            </h3>
          </div>

          <div className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-0.5 text-[11px]">
            {(["github", "linear", "jira"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setTicketFormat(fmt)}
                className={`rounded-sm px-2 py-0.5 uppercase font-mono-tabular ${
                  ticketFormat === fmt
                    ? "pp-btn-accent font-semibold"
                    : "text-[var(--pp-ink-muted)]"
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
        </div>

        {synthesis.issues.length === 0 ? (
          <div className="p-6 text-xs text-[var(--pp-ink-muted)]">
            No cross-persona bugs or friction issues were logged on this run.
          </div>
        ) : (
          <div className="divide-y divide-[var(--pp-rule)]">
            {synthesis.issues.map((issue) => (
              <div key={issue.id} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-mono-tabular uppercase ${severityBadge(
                          issue.severity
                        )}`}
                      >
                        {issue.severity}
                      </span>
                      <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                        {issue.category}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[var(--pp-ink-muted)]">
                        {issue.affectedPersonaNames.join(", ")} · {issue.occurrenceCount}x · Step{" "}
                        {issue.firstSeenStep}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-[var(--pp-ink)]">
                      {issue.title}
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyTicket(issue)}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)] transition shrink-0"
                  >
                    {copiedId === issue.id ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--pp-pass)]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy {ticketFormat.toUpperCase()} Ticket
                      </>
                    )}
                  </button>
                </div>

                <p className="text-xs text-[var(--pp-ink-muted)]">{issue.evidence}</p>
                <p className="text-xs text-[var(--pp-ink)] bg-[var(--pp-surface-2)]/70 border border-[var(--pp-rule)] rounded-sm px-3 py-2">
                  <strong className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-pass)] mr-2">
                    Fix:
                  </strong>
                  {issue.recommendedFix}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
