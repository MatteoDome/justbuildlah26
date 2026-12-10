"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, AlertTriangle, Minus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { RunDiffReport } from "@/lib/types";

function CompareInner() {
  const params = useSearchParams();
  const baseId = params.get("base") ?? "";
  const targetId = params.get("target") ?? "";

  const [diff, setDiff] = useState<RunDiffReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!baseId || !targetId) {
      setError("Missing base or target run ID.");
      return;
    }
    void fetch(
      `/api/runs/compare?base=${encodeURIComponent(baseId)}&target=${encodeURIComponent(targetId)}`
    )
      .then(async (r) => {
        const body = (await r.json()) as { diff?: RunDiffReport; error?: string };
        if (!r.ok || !body.diff) {
          setError(body.error || "Could not compare runs.");
        } else {
          setDiff(body.diff);
        }
      })
      .catch(() => setError("Network error loading diff."));
  }, [baseId, targetId]);

  const fmtDelta = (val: number, suffix = "") =>
    `${val > 0 ? "+" : ""}${val}${suffix}`;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center justify-between border-b border-[var(--pp-rule)] pb-4">
          <div>
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              Before / After Regression Diff
            </span>
            <h1 className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              Run Comparison
            </h1>
          </div>
          <Link
            href="/runs"
            className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Runs
          </Link>
        </div>

        {error && (
          <div className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-4 text-xs text-[var(--pp-fail)]">
            {error}
          </div>
        )}

        {diff && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5">
                <div className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  UX Health Score Delta
                </div>
                <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
                  {fmtDelta(diff.overallScoreDelta)} pts
                </div>
              </div>
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5">
                <div className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  Completion Rate Delta
                </div>
                <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
                  {fmtDelta(diff.completionRateDelta, "%")}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5">
                <div className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  Avg Frustration Delta
                </div>
                <div className="font-display text-4xl text-[var(--pp-ink)] mt-1">
                  {fmtDelta(diff.avgPeakFrustrationDelta, "%")}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pp-pass)]">
                  <CheckCircle2 className="h-4 w-4" />
                  Resolved Issues ({diff.resolvedIssues.length})
                </div>
                {diff.resolvedIssues.length === 0 ? (
                  <p className="text-xs text-[var(--pp-ink-faint)]">None</p>
                ) : (
                  diff.resolvedIssues.map((iss) => (
                    <div
                      key={iss.id}
                      className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-2.5 text-xs"
                    >
                      <div className="font-medium text-[var(--pp-ink)]">{iss.title}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pp-fail)]">
                  <AlertTriangle className="h-4 w-4" />
                  New Regressions ({diff.newIssues.length})
                </div>
                {diff.newIssues.length === 0 ? (
                  <p className="text-xs text-[var(--pp-ink-faint)]">None</p>
                ) : (
                  diff.newIssues.map((iss) => (
                    <div
                      key={iss.id}
                      className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-2.5 text-xs"
                    >
                      <div className="font-medium text-[var(--pp-ink)]">{iss.title}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pp-ink-muted)]">
                  <Minus className="h-4 w-4" />
                  Persistent ({diff.persistentIssues.length})
                </div>
                {diff.persistentIssues.length === 0 ? (
                  <p className="text-xs text-[var(--pp-ink-faint)]">None</p>
                ) : (
                  diff.persistentIssues.map((iss) => (
                    <div
                      key={iss.id}
                      className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-2.5 text-xs"
                    >
                      <div className="font-medium text-[var(--pp-ink)]">{iss.title}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

export default function CompareRunsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs font-mono-tabular">Loading Diff...</div>}>
      <CompareInner />
    </Suspense>
  );
}
