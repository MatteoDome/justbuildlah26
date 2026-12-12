"use client";

import { useEffect, useState } from "react";
import { Download, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import {
  PersonaUploadControl,
  triggerTextDownload,
} from "@/components/PersonaUploadControl";
import { serializePersonasToJson } from "@/lib/personas/importExport";
import type { ConcordiaPersona } from "@/lib/types";

function blankPersona(): ConcordiaPersona {
  return {
    id: "custom-draft",
    name: "",
    age: 34,
    role: "",
    backstory: "",
    techLiteracy: "medium",
    patienceBudget: 50,
    goal: "Complete the primary signup or checkout flow smoothly.",
    abandonmentTriggers: ["Silent errors or unresponsive buttons"],
    deviceChaos: {
      viewportWidth: 390,
      viewportHeight: 844,
      networkLatencyMs: 250,
      zoomPercent: 100,
      isMobile: true,
    },
    voice: {
      voiceId: null,
      voiceDescription: "Clear, natural adult voice with attentive pacing.",
      gender: "female",
      languageCode: "en-US",
      baselineStyle: "focused and candid",
    },
  };
}

export default function PersonasPage() {
  const { byokKey } = useAuth();
  const [presets, setPresets] = useState<ConcordiaPersona[]>([]);
  const [customs, setCustoms] = useState<ConcordiaPersona[]>([]);
  const [draft, setDraft] = useState<ConcordiaPersona>(blankPersona);
  const [ageInput, setAgeInput] = useState<string>("34");
  const [triggersText, setTriggersText] = useState(
    "Silent errors or unresponsive buttons"
  );
  const [aiPrompt, setAiPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPersonas = async () => {
    const res = await fetch("/api/personas", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        presets?: ConcordiaPersona[];
        customPersonas?: ConcordiaPersona[];
      };
      setPresets(data.presets ?? []);
      setCustoms(data.customPersonas ?? []);
    }
  };

  useEffect(() => {
    void loadPersonas();
  }, []);

  const selectForEdit = (p: ConcordiaPersona, asCopy = false) => {
    const next = asCopy
      ? { ...structuredClone(p), id: `custom-${Date.now().toString(36)}` }
      : structuredClone(p);
    setDraft(next);
    setAgeInput(String(next.age));
    setTriggersText(next.abandonmentTriggers.join("\n"));
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || isGenerating) return;
    setIsGenerating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (byokKey) headers["x-gemini-api-key"] = byokKey;
      const res = await fetch("/api/personas/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({ description: aiPrompt.trim(), saveToLibrary: true }),
      });
      const data = (await res.json()) as {
        persona?: ConcordiaPersona;
        error?: string;
      };
      if (!res.ok || !data.persona) {
        setErrorMsg(data.error || "Failed to generate persona.");
        return;
      }
      selectForEdit(data.persona, false);
      setAiPrompt("");
      setStatusMsg("Generated persona via Gemini 4.");
      await loadPersonas();
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const triggers = triggersText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    const finalId =
      draft.id === "custom-draft"
        ? `custom-${Date.now().toString(36)}`
        : draft.id;

    const parsedAge = Number.parseInt(ageInput, 10);
    const normalizedAge = Number.isFinite(parsedAge)
      ? Math.min(100, Math.max(16, parsedAge))
      : draft.age;

    const payload: ConcordiaPersona = {
      ...draft,
      age: normalizedAge,
      id: finalId,
      abandonmentTriggers:
        triggers.length > 0 ? triggers : ["Broken flow or unclear feedback"],
    };

    const isExistingCustom = customs.some((c) => c.id === payload.id);
    const res = await fetch(
      isExistingCustom
        ? `/api/personas/${encodeURIComponent(payload.id)}`
        : "/api/personas",
      {
        method: isExistingCustom ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );

    const data = (await res.json()) as {
      persona?: ConcordiaPersona;
      error?: string;
      issues?: string[];
    };
    if (!res.ok || !data.persona) {
      setErrorMsg(
        data.issues?.join("; ") || data.error || "Could not save persona."
      );
      return;
    }

    setDraft(data.persona);
    setStatusMsg(`Saved "${data.persona.name}" to your library.`);
    await loadPersonas();
  };

  const handleDelete = async (personaId: string) => {
    const res = await fetch(`/api/personas/${encodeURIComponent(personaId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadPersonas();
      if (draft.id === personaId) {
        const fresh = blankPersona();
        setDraft(fresh);
        setAgeInput(String(fresh.age));
        setTriggersText(fresh.abandonmentTriggers.join("\n"));
      }
    }
  };

  const handleExportCustom = () => {
    if (customs.length === 0) return;
    triggerTextDownload(
      "personapulse-custom-personas.json",
      serializePersonasToJson(customs),
      "application/json"
    );
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--pp-rule)] pb-5">
          <div>
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              Concordia Profiles
            </span>
            <h1 className="font-display text-4xl text-[var(--pp-ink)] mt-1">
              Persona Library &amp; Chaos Editor
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {customs.length > 0 && (
              <button
                type="button"
                onClick={handleExportCustom}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON ({customs.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const fresh = {
                  ...blankPersona(),
                  id: `custom-${Date.now().toString(36)}`,
                };
                setDraft(fresh);
                setAgeInput(String(fresh.age));
                setTriggersText(fresh.abandonmentTriggers.join("\n"));
              }}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--pp-ink)]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Blank Persona
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Library List */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-mono-tabular text-xs uppercase tracking-wider text-[var(--pp-ink-muted)]">
                  Saved Custom Personas ({customs.length})
                </h2>
              </div>

              {customs.length === 0 ? (
                <p className="text-xs text-[var(--pp-ink-faint)]">
                  No custom personas saved yet. Create one using the editor or AI generator.
                </p>
              ) : (
                <div className="space-y-2">
                  {customs.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3 flex items-start justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => selectForEdit(p, false)}
                        className="text-left flex-1 min-w-0"
                      >
                        <div className="text-xs font-semibold text-[var(--pp-ink)]">
                          {p.name} · <span className="text-[var(--pp-accent)]">{p.role}</span>
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[var(--pp-ink-muted)] mt-0.5">
                          {p.deviceChaos.viewportWidth}x{p.deviceChaos.viewportHeight} ·{" "}
                          {p.deviceChaos.networkLatencyMs}ms · patience {p.patienceBudget}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        className="rounded-sm p-1 text-[var(--pp-ink-faint)] hover:text-[var(--pp-fail)]"
                        aria-label={`Delete ${p.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-2.5">
              <h2 className="font-mono-tabular text-xs uppercase tracking-wider text-[var(--pp-ink-muted)]">
                Built-in Concordia Presets ({presets.length})
              </h2>
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/40 p-3 flex items-start justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-[var(--pp-ink)]">
                      {p.name} · <span className="text-[var(--pp-accent)]">{p.role}</span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--pp-ink-muted)] mt-0.5">
                      {p.deviceChaos.viewportWidth}x{p.deviceChaos.viewportHeight} ·{" "}
                      {p.deviceChaos.zoomPercent}% zoom · patience {p.patienceBudget}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectForEdit(p, true)}
                    className="rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-2 py-1 text-[11px] text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
                  >
                    Clone
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Right: AI Generator + Upload + Visual Editor */}
          <div className="lg:col-span-7 space-y-5">
            <PersonaUploadControl
              apiKey={byokKey}
              onImported={({ personas, warnings }) => {
                if (personas.length > 0) {
                  selectForEdit(personas[0], false);
                  setStatusMsg(
                    `Imported ${personas.length} ${
                      personas.length === 1 ? "persona" : "personas"
                    } into your library.` +
                      (warnings.length > 0 ? ` ${warnings[0]}` : "")
                  );
                }
                void loadPersonas();
              }}
            />

            <form
              onSubmit={handleGenerate}
              className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-2.5"
            >
              <label className="block font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                Generate via Gemini 4
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="e.g. Impatient CFO on iPad Pro checking SOC2 docs and annual pricing"
                  className="flex-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-2 text-xs text-[var(--pp-ink)]"
                />
                <button
                  type="submit"
                  disabled={isGenerating || !aiPrompt.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isGenerating ? "Generating..." : "Generate"}
                </button>
              </div>
            </form>

            <form
              onSubmit={handleSave}
              className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-[var(--pp-rule)] pb-3">
                <h2 className="font-display text-2xl text-[var(--pp-ink)]">
                  Attribute &amp; Device Chaos Editor
                </h2>
                <span className="font-mono-tabular text-[11px] text-[var(--pp-ink-faint)]">
                  ID: {draft.id}
                </span>
              </div>

              {statusMsg && (
                <div className="rounded-sm border border-[var(--pp-pass)]/40 bg-[var(--pp-pass-soft)] p-2.5 text-[var(--pp-pass)]">
                  {statusMsg}
                </div>
              )}
              {errorMsg && (
                <div className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-2.5 text-[var(--pp-fail)]">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Name</span>
                  <input
                    required
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="Elena Vance"
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Age</span>
                  <input
                    type="number"
                    min={16}
                    max={100}
                    value={ageInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAgeInput(val);
                      const parsed = Number.parseInt(val, 10);
                      if (Number.isFinite(parsed)) {
                        setDraft({ ...draft, age: parsed });
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number.parseInt(ageInput, 10);
                      const clamped = Number.isFinite(parsed)
                        ? Math.min(100, Math.max(16, parsed))
                        : 30;
                      setAgeInput(String(clamped));
                      setDraft({ ...draft, age: clamped });
                    }}
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Role</span>
                  <input
                    required
                    value={draft.role}
                    onChange={(e) => setDraft({ ...draft, role: e.target.value })}
                    placeholder="First-Time Buyer"
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">Backstory</span>
                <textarea
                  required
                  rows={2}
                  value={draft.backstory}
                  onChange={(e) => setDraft({ ...draft, backstory: e.target.value })}
                  placeholder="Busy founder evaluating tools on mobile between meetings..."
                  className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">
                    Patience Budget ({draft.patienceBudget}/100)
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={draft.patienceBudget}
                    onChange={(e) =>
                      setDraft({ ...draft, patienceBudget: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">
                    Tech Literacy
                  </span>
                  <select
                    value={draft.techLiteracy}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        techLiteracy: e.target.value as ConcordiaPersona["techLiteracy"],
                      })
                    }
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Width (px)</span>
                  <input
                    type="number"
                    min={320}
                    max={2560}
                    value={draft.deviceChaos.viewportWidth}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        deviceChaos: {
                          ...draft.deviceChaos,
                          viewportWidth: Number(e.target.value) || 390,
                        },
                      })
                    }
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 font-mono-tabular text-[var(--pp-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Height (px)</span>
                  <input
                    type="number"
                    min={480}
                    max={1600}
                    value={draft.deviceChaos.viewportHeight}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        deviceChaos: {
                          ...draft.deviceChaos,
                          viewportHeight: Number(e.target.value) || 844,
                        },
                      })
                    }
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 font-mono-tabular text-[var(--pp-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Latency (ms)</span>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={draft.deviceChaos.networkLatencyMs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        deviceChaos: {
                          ...draft.deviceChaos,
                          networkLatencyMs: Number(e.target.value) || 0,
                        },
                      })
                    }
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 font-mono-tabular text-[var(--pp-ink)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--pp-ink-muted)]">Zoom (%)</span>
                  <input
                    type="number"
                    min={50}
                    max={250}
                    value={draft.deviceChaos.zoomPercent}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        deviceChaos: {
                          ...draft.deviceChaos,
                          zoomPercent: Number(e.target.value) || 100,
                        },
                      })
                    }
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 font-mono-tabular text-[var(--pp-ink)]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--pp-ink-muted)]">
                  Abandonment Triggers (one per line)
                </span>
                <textarea
                  rows={2}
                  value={triggersText}
                  onChange={(e) => setTriggersText(e.target.value)}
                  className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-[var(--pp-ink)]"
                />
              </label>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Persona to Library
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
