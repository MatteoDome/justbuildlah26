"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  Cpu,
  Gauge,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
  Wifi,
  X,
  ZoomIn,
} from "lucide-react";
import { PRESET_PERSONAS, applyDeviceModeToPersona } from "@/lib/concordia/presets";
import { PersonaUploadControl } from "@/components/PersonaUploadControl";
import type { ConcordiaPersona, DeviceMode } from "@/lib/types";

interface PersonaSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPersonas: ConcordiaPersona[];
  onSelectionChange: (personas: ConcordiaPersona[]) => void;
  customPersonas: ConcordiaPersona[];
  onAddCustomPersona: (persona: ConcordiaPersona) => void;
  onImportCustomPersonas?: (personas: ConcordiaPersona[]) => void;
  deviceMode: DeviceMode;
  onCustomizePersonaDevice: (personaId: string, targetDevice: "desktop" | "mobile") => void;
  apiKey: string;
  maxSelectable?: number;
}

export function PersonaSelectorModal({
  isOpen,
  onClose,
  selectedPersonas,
  onSelectionChange,
  customPersonas,
  onAddCustomPersona,
  onImportCustomPersonas,
  deviceMode,
  onCustomizePersonaDevice,
  apiKey,
  maxSelectable = 6,
}: PersonaSelectorModalProps) {
  const [description, setDescription] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  if (!isOpen) {
    return null;
  }

  const allPersonas = [...customPersonas, ...PRESET_PERSONAS];
  const selectedIds = new Set(selectedPersonas.map((p) => p.id));

  const togglePersona = (persona: ConcordiaPersona) => {
    if (selectedIds.has(persona.id)) {
      onSelectionChange(selectedPersonas.filter((p) => p.id !== persona.id));
      return;
    }
    if (selectedPersonas.length >= maxSelectable) {
      return;
    }
    onSelectionChange([...selectedPersonas, persona]);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = description.trim();
    if (!trimmed || isGenerating) {
      return;
    }

    setIsGenerating(true);
    setGenError(null);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey) {
        headers["x-gemini-api-key"] = apiKey;
      }

      const res = await fetch("/api/personas/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({ description: trimmed }),
      });

      const data = (await res.json()) as {
        persona?: ConcordiaPersona;
        error?: string;
      };

      if (!res.ok || !data.persona) {
        setGenError(data.error || "Failed to generate custom persona.");
        return;
      }

      const generated = data.persona;
      onAddCustomPersona(generated);

      if (selectedPersonas.length < maxSelectable) {
        onSelectionChange([...selectedPersonas, generated]);
      } else {
        onSelectionChange([...selectedPersonas.slice(1), generated]);
      }
      setDescription("");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Network error generating persona.";
      setGenError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--pp-rule)] bg-[var(--pp-surface)] px-5 py-4">
          <div>
            <h2 className="font-display text-2xl text-[var(--pp-ink)]">
              Select Stress-Test Personas (1-{maxSelectable})
            </h2>
            <p className="text-xs text-[var(--pp-ink-muted)]">
              Each persona runs in an isolated Playwright browser with authentic Device Chaos.{" "}
              <Link href="/personas" className="text-[var(--pp-accent)] underline">
                Open Persona Library
              </Link>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-0.5 text-xs font-mono-tabular text-[var(--pp-ink)]">
              {selectedPersonas.length} / {maxSelectable} Selected
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm border border-[var(--pp-rule)] p-1.5 text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 px-5 py-3.5">
          <form onSubmit={handleGenerate}>
            <label className="block text-xs font-medium text-[var(--pp-ink)] mb-1.5">
              Generate Custom Persona via Gemini 4
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Colorblind QA engineer on slow 3G mobile hunting for broken checkout buttons"
                className="flex-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-3 py-2 text-xs text-[var(--pp-ink)] placeholder:text-[var(--pp-ink-faint)] focus:border-[var(--pp-accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isGenerating || !description.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold disabled:opacity-40 transition"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Generate Persona
                  </>
                )}
              </button>
            </div>
            {genError && (
              <p className="mt-2 text-xs text-[var(--pp-fail)]">{genError}</p>
            )}
          </form>
          <PersonaUploadControl
            apiKey={apiKey}
            compact
            onImported={({ personas }) => {
              if (onImportCustomPersonas) {
                onImportCustomPersonas(personas);
                return;
              }
              for (const imported of personas) {
                onAddCustomPersona(imported);
              }
              const nextSelected = [...selectedPersonas];
              for (const imported of personas) {
                const existingIdx = nextSelected.findIndex(
                  (p) => p.id === imported.id
                );
                if (existingIdx >= 0) {
                  nextSelected[existingIdx] = imported;
                } else if (nextSelected.length < maxSelectable) {
                  nextSelected.push(imported);
                }
              }
              onSelectionChange(nextSelected);
            }}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {allPersonas.map((basePersona) => {
            const selectedMatch = selectedPersonas.find((p) => p.id === basePersona.id);
            const persona = applyDeviceModeToPersona(
              selectedMatch ?? basePersona,
              deviceMode
            );
            const isSelected = Boolean(selectedMatch);
            const isDisabled = !isSelected && selectedPersonas.length >= maxSelectable;
            const isCustom = customPersonas.some((c) => c.id === basePersona.id);

            return (
              <div
                key={persona.id}
                role="button"
                tabIndex={isDisabled ? -1 : 0}
                aria-disabled={isDisabled}
                onClick={() => {
                  if (!isDisabled) {
                    togglePersona(selectedMatch ?? basePersona);
                  }
                }}
                onKeyDown={(e) => {
                  if (!isDisabled && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    togglePersona(selectedMatch ?? basePersona);
                  }
                }}
                className={`text-left rounded-sm border p-4 transition flex flex-col gap-2.5 ${
                  isSelected
                    ? "border-[var(--pp-accent)] bg-[var(--pp-accent-soft)] cursor-pointer"
                    : isDisabled
                      ? "border-[var(--pp-rule)] bg-[var(--pp-surface)] opacity-45 cursor-not-allowed"
                      : "border-[var(--pp-rule)] bg-[var(--pp-surface)] hover:border-[var(--pp-rule-strong)] cursor-pointer"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--pp-ink)]">
                        {persona.name}
                      </span>
                      <span className="text-xs font-mono-tabular text-[var(--pp-ink-faint)]">
                        Age {persona.age}
                      </span>
                      {isCustom && (
                        <span className="rounded-sm border border-[var(--pp-accent)]/40 bg-[var(--pp-surface)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)]">
                          Custom
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-[var(--pp-accent)]">
                      {persona.role}
                    </p>
                  </div>
                  <div
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${
                      isSelected
                        ? "border-[var(--pp-accent)] bg-[var(--pp-accent)] text-[var(--pp-accent-ink)]"
                        : "border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)]"
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                  </div>
                </div>

                <p className="text-xs text-[var(--pp-ink-muted)] line-clamp-2 leading-relaxed">
                  {persona.backstory}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] font-mono-tabular text-[var(--pp-ink)]">
                    {persona.deviceChaos.isMobile ? (
                      <Smartphone className="h-3 w-3 text-[var(--pp-accent)]" />
                    ) : (
                      <Monitor className="h-3 w-3 text-[var(--pp-accent)]" />
                    )}
                    {persona.deviceChaos.viewportWidth}x{persona.deviceChaos.viewportHeight}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] font-mono-tabular text-[var(--pp-ink)]">
                    <Wifi className="h-3 w-3 text-[var(--pp-warn)]" />
                    {persona.deviceChaos.networkLatencyMs}ms
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] font-mono-tabular text-[var(--pp-ink)]">
                    <ZoomIn className="h-3 w-3 text-[var(--pp-pass)]" />
                    {persona.deviceChaos.zoomPercent}% zoom
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] font-mono-tabular text-[var(--pp-ink)]">
                    <Gauge className="h-3 w-3 text-[var(--pp-fail)]" />
                    patience {persona.patienceBudget}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] text-[var(--pp-ink-muted)]">
                    <Cpu className="h-3 w-3" />
                    {persona.techLiteracy}
                  </span>

                  <div
                    className="ml-auto inline-flex rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onCustomizePersonaDevice(persona.id, "desktop")}
                      className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium transition ${
                        !persona.deviceChaos.isMobile
                          ? "pp-btn-accent"
                          : "text-[var(--pp-ink-muted)]"
                      }`}
                    >
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => onCustomizePersonaDevice(persona.id, "mobile")}
                      className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium transition ${
                        persona.deviceChaos.isMobile
                          ? "pp-btn-accent"
                          : "text-[var(--pp-ink-muted)]"
                      }`}
                    >
                      Mobile
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--pp-rule)] px-5 py-3 bg-[var(--pp-surface)]">
          <span className="text-xs text-[var(--pp-ink-muted)]">
            Select at least 1 persona (max {maxSelectable} per run).
          </span>
          <button
            type="button"
            disabled={selectedPersonas.length === 0}
            onClick={onClose}
            className="rounded-sm pp-btn-accent px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
