"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Play, Plus, Terminal, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { PRESET_PERSONAS } from "@/lib/concordia/presets";
import type { TestSuite } from "@/lib/types";

export default function SuitesPage() {
  const router = useRouter();
  const { byokKey } = useAuth();
  const [suites, setSuites] = useState<TestSuite[]>([]);
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [goal, setGoal] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(["maya-commuter", "priya-revops"]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSuites = async () => {
    const res = await fetch("/api/suites", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { suites?: TestSuite[] };
      setSuites(data.suites ?? []);
    }
  };

  useEffect(() => {
    void loadSuites();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await fetch("/api/suites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        targetUrl,
        goal,
        mode: "fast",
        deviceMode: "persona",
        maxSteps: 12,
        personaIds: selectedIds,
      }),
    });
    const data = (await res.json()) as { suite?: TestSuite; error?: string };
    if (!res.ok || !data.suite) {
      setErrorMsg(data.error || "Could not create suite.");
      return;
    }
    setName("");
    setTargetUrl("");
    setGoal("");
    await loadSuites();
  };

  const handleRunSuite = async (suiteId: string) => {
    setErrorMsg(null);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (byokKey) headers["x-gemini-api-key"] = byokKey;
    const res = await fetch(`/api/suites/${encodeURIComponent(suiteId)}/trigger`, {
      method: "POST",
      headers,
      body: "{}",
    });
    const data = (await res.json()) as { runId?: string; error?: string };
    if (!res.ok || !data.runId) {
      setErrorMsg(data.error || "Could not trigger suite.");
      return;
    }
    router.push(`/studio?runId=${encodeURIComponent(data.runId)}`);
  };

  const handleDelete = async (suiteId: string) => {
    const res = await fetch(`/api/suites/${encodeURIComponent(suiteId)}`, {
      method: "DELETE",
    });
    if (res.ok) await loadSuites();
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--pp-rule)] pb-5">
          <div>
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              Regression Automation
            </span>
            <h1 className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              Saved Suites &amp; CI Webhooks
            </h1>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-3 text-xs text-[var(--pp-fail)]">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {suites.length === 0 ? (
              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-6 text-xs text-[var(--pp-ink-muted)]">
                No saved suites yet. Create one on the right to re-run flows with one click or trigger from CI.
              </div>
            ) : (
              suites.map((suite) => (
                <div
                  key={suite.id}
                  className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--pp-ink)]">
                        {suite.name}
                      </h3>
                      <p className="font-mono-tabular text-[11px] text-[var(--pp-ink-muted)] mt-0.5">
                        {suite.targetUrl}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRunSuite(suite.id)}
                        className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-3 py-1.5 text-xs font-semibold"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Run Now
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(suite.id)}
                        className="rounded-sm border border-[var(--pp-rule)] p-1.5 text-[var(--pp-ink-faint)] hover:text-[var(--pp-fail)]"
                        aria-label={`Delete ${suite.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--pp-ink-muted)]">{suite.goal}</p>
                  <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-2.5 font-mono-tabular text-[11px] text-[var(--pp-ink-muted)] overflow-x-auto">
                    curl -X POST &quot;{typeof window !== "undefined" ? window.location.origin : "https://your-host"}/api/suites/{suite.id}/trigger&quot; -H &quot;Authorization: Bearer $PERSONAPULSE_API_TOKEN&quot;
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleCreate}
              className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5 space-y-3 text-xs"
            >
              <h2 className="font-display text-2xl text-[var(--pp-ink)]">
                Create Regression Suite
              </h2>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Suite Name (e.g. Checkout Smoke Check)"
                className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-2 text-[var(--pp-ink)]"
              />
              <input
                required
                type="url"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://staging.example.com/checkout"
                className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-2 font-mono-tabular text-[var(--pp-ink)]"
              />
              <textarea
                required
                rows={2}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="User goal for every deployment check..."
                className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-2 text-[var(--pp-ink)]"
              />
              <div className="space-y-1.5">
                <span className="font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  Cohort Personas
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_PERSONAS.map((p) => {
                    const active = selectedIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setSelectedIds((prev) =>
                            prev.includes(p.id)
                              ? prev.filter((id) => id !== p.id)
                              : [...prev, p.id]
                          )
                        }
                        className={`rounded-sm border px-2 py-1 text-[11px] ${
                          active
                            ? "border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] text-[var(--pp-accent)]"
                            : "border-[var(--pp-rule)] text-[var(--pp-ink-muted)]"
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="submit"
                disabled={selectedIds.length === 0}
                className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Suite
              </button>
            </form>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5 space-y-2.5 text-xs">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[var(--pp-accent)]" />
                <h3 className="font-semibold text-[var(--pp-ink)]">
                  CI Webhook Authentication
                </h3>
              </div>
              <p className="text-[var(--pp-ink-muted)] leading-relaxed">
                For local usage, suite triggers work out of the box. When deploying to a server, set{" "}
                <code className="font-mono-tabular text-[var(--pp-ink)]">PERSONAPULSE_API_TOKEN</code>{" "}
                to require an <code className="font-mono-tabular text-[var(--pp-ink)]">Authorization: Bearer</code>{" "}
                header on webhook triggers.
              </p>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
