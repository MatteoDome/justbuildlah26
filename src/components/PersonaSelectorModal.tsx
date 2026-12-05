"use client";

import { useState } from "react";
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
import type { ConcordiaPersona, DeviceMode } from "@/lib/types";

interface PersonaSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPersonas: ConcordiaPersona[];
  onSelectionChange: (personas: ConcordiaPersona[]) => void;
  customPersonas: ConcordiaPersona[];
  onAddCustomPersona: (persona: ConcordiaPersona) => void;
  deviceMode: DeviceMode;
  onCustomizePersonaDevice: (personaId: string, targetDevice: "desktop" | "mobile") => void;
  apiKey: string;
}

export function PersonaSelectorModal({
  isOpen,
  onClose,
  selectedPersonas,
  onSelectionChange,
  customPersonas,
  onAddCustomPersona,
  deviceMode,
  onCustomizePersonaDevice,
  apiKey,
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
    if (selectedPersonas.length >= 3) {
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

      if (selectedPersonas.length < 3) {
        onSelectionChange([...selectedPersonas, generated]);
      } else {
        // Replace the oldest selected persona so the newly generated one is active.
        onSelectionChange([...selectedPersonas.slice(1), generated]);
      }
      setDescription("");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Network error generating persona.";
      setGenError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Select Stress-Test Personas (1-3)
            </h2>
            <p className="text-xs text-zinc-400">
              Each persona runs concurrently in an isolated Playwright browser with custom Device Chaos.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
              {selectedPersonas.length} / 3 Selected
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Custom Persona Generator */}
        <form
          onSubmit={handleGenerate}
          className="border-b border-zinc-800 bg-zinc-900/50 px-5 py-3.5"
        >
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
            Generate Custom Persona (1 sentence)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Colorblind QA engineer on slow 3G mobile hunting for broken checkout buttons"
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isGenerating || !description.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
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
            <p className="mt-2 text-xs text-rose-400">{genError}</p>
          )}
        </form>

        {/* Persona Cards Grid */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {allPersonas.map((basePersona) => {
            const selectedMatch = selectedPersonas.find((p) => p.id === basePersona.id);
            const persona = applyDeviceModeToPersona(
              selectedMatch ?? basePersona,
              deviceMode
            );
            const isSelected = Boolean(selectedMatch);
            const isDisabled = !isSelected && selectedPersonas.length >= 3;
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
                className={`text-left rounded-xl border p-4 transition flex flex-col gap-2.5 ${
                  isSelected
                    ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40 cursor-pointer"
                    : isDisabled
                    ? "border-zinc-800/60 bg-zinc-900/30 opacity-45 cursor-not-allowed"
                    : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700 hover:bg-zinc-900 cursor-pointer"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-100">
                        {persona.name}
                      </span>
                      <span className="text-xs text-zinc-500">
                        Age {persona.age}
                      </span>
                      {isCustom && (
                        <span className="rounded bg-purple-500/20 border border-purple-500/30 px-1.5 py-0.5 text-[10px] font-medium text-purple-300">
                          Custom
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-indigo-300">
                      {persona.role}
                    </p>
                  </div>
                  <div
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-600 text-white"
                        : "border-zinc-700 bg-zinc-950"
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                  </div>
                </div>

                <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                  {persona.backstory}
                </p>

                {/* Device Chaos Badges */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                    {persona.deviceChaos.isMobile ? (
                      <Smartphone className="h-3 w-3 text-sky-400" />
                    ) : (
                      <Monitor className="h-3 w-3 text-sky-400" />
                    )}
                    {persona.deviceChaos.viewportWidth}x{persona.deviceChaos.viewportHeight}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                    <Wifi className="h-3 w-3 text-amber-400" />
                    {persona.deviceChaos.networkLatencyMs}ms
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                    <ZoomIn className="h-3 w-3 text-emerald-400" />
                    {persona.deviceChaos.zoomPercent}% zoom
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                    <Gauge className="h-3 w-3 text-rose-400" />
                    patience {persona.patienceBudget}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400">
                    <Cpu className="h-3 w-3 text-zinc-400" />
                    tech: {persona.techLiteracy}
                  </span>

                  <div
                    className="ml-auto inline-flex rounded-md border border-zinc-700/80 bg-zinc-950 p-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onCustomizePersonaDevice(persona.id, "desktop")}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                        !persona.deviceChaos.isMobile
                          ? "bg-sky-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => onCustomizePersonaDevice(persona.id, "mobile")}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                        persona.deviceChaos.isMobile
                          ? "bg-sky-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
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

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3 bg-zinc-900/40">
          <span className="text-xs text-zinc-500">
            Select at least 1 persona and up to 3 personas.
          </span>
          <button
            type="button"
            disabled={selectedPersonas.length === 0}
            onClick={onClose}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
