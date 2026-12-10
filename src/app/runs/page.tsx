"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, GitCompare, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { RunSummary } from "@/lib/types";

export default function RunsHistoryPage() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [selectedCompare, setSelectedCompare] = useState<string[]>([]);

  const loadRuns = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/runs", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { runs?: RunSummary[] };
        setRuns(data.runs ?? []);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadRuns();
  }, []);

  const toggleCompare = (runId: string) => {
    setSelectedCompare((prev) => {
      if (prev.includes(runId)) {
        return prev.filter((id) => id !== runId);
      }
      if (prev.length >= 2) {
        return [prev[1], runId];
      }
      return [...prev, runId];
    });
  };

  const handleDelete = async (runId: string) => {
    const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setRuns((prev) => prev.filter((r) => r.runId !== runId));
      setSelectedCompare((prev) => prev.filter((id) => id !== runId));
    }
  };

  const filtered = runs.filter((r) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      r.targetUrl.toLowerCase().includes(q) ||
      r.goal.toLowerCase().includes(q) ||
      r.runId.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--pp-rule)] pb-5">
          <div>
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              Run Ledger
            </span>
            <h1 className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              Recorded Stress Tests
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedCompare.length === 2 && (
              <Link
                href={`/runs/compare?base=${encodeURIComponent(selectedCompare[0])}&target=${encodeURIComponent(selectedCompare[1])}`}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--pp-accent)]"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Compare Selected (2)
              </Link>
            )}
            <Link
              href="/studio"
              className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-3.5 py-1.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              New Stress Test
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter by URL, goal, or run ID..."
            className="w-full sm:w-80 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs text-[var(--pp-ink)] focus:border-[var(--pp-accent)] focus:outline-none"
          />
          <span className="font-mono-tabular text-[11px] text-[var(--pp-ink-muted)]">
            Select any 2 runs to view a before/after regression diff.
          </span>
        </div>

        <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-muted)]">
                <th className="px-4 py-3 w-10">Diff</th>
                <th className="px-4 py-3">Target &amp; Goal</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Personas</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Dossier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pp-rule)] text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--pp-ink-muted)]">
                    Loading run ledger...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--pp-ink-muted)]">
                    No runs match this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const checked = selectedCompare.includes(r.runId);
                  return (
                    <tr key={r.runId} className="hover:bg-[var(--pp-surface-2)]/40">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompare(r.runId)}
                          aria-label={`Select ${r.runId} for comparison`}
                        />
                      </td>
                      <td className="px-4 py-3 max-w-md">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-medium text-[var(--pp-ink)] truncate">
                            {r.targetUrl}
                          </span>
                          {r.isShowcase && (
                            <span className="rounded-sm border border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)]">
                              SHOWCASE
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--pp-ink-muted)] truncate mt-0.5">
                          {r.goal}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular">
                        <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[11px]">
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular">
                        {r.overallScore !== null ? `${r.overallScore}/100` : "-"}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[var(--pp-ink-muted)]">
                        {r.completedCount}/{r.personaCount} ok
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-[var(--pp-ink-muted)]">
                        {new Date(r.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/runs/${r.runId}`}
                            className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
                          >
                            Open
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                          {!r.isShowcase && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(r.runId)}
                              className="rounded-sm border border-[var(--pp-rule)] p-1 text-[var(--pp-ink-faint)] hover:text-[var(--pp-fail)]"
                              aria-label="Delete run"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
