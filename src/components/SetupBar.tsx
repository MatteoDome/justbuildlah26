"use client";

import { useState } from "react";
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Eye,
  KeyRound,
  Lock,
  Monitor,
  Play,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Users,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import type {
  ConcordiaPersona,
  DeviceMode,
  RunMode,
  StressTestRun,
  TargetSiteConfig,
} from "@/lib/types";

interface SetupBarProps {
  targetUrl: string;
  onTargetUrlChange: (url: string) => void;
  goal: string;
  onGoalChange: (goal: string) => void;
  mode: RunMode;
  onModeChange: (mode: RunMode) => void;
  deviceMode: DeviceMode;
  onDeviceModeChange: (mode: DeviceMode) => void;
  maxSteps: number;
  onMaxStepsChange: (steps: number) => void;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  selectedPersonas: ConcordiaPersona[];
  onOpenPersonaModal: () => void;
  onLoadDemoStore: () => void;
  onLaunch: () => void;
  onStop: () => void;
  isLaunching: boolean;
  run: StressTestRun | null;
  viewMode: "stage" | "scorecard";
  onViewModeChange: (view: "stage" | "scorecard") => void;
  targetConfig: TargetSiteConfig;
  onTargetConfigChange: (next: TargetSiteConfig) => void;
  keyStatusText: string;
  maxSelectablePersonas: number;
}

const MAX_STEP_OPTIONS = [6, 10, 12, 16, 24] as const;

export function SetupBar({
  targetUrl,
  onTargetUrlChange,
  goal,
  onGoalChange,
  mode,
  onModeChange,
  deviceMode,
  onDeviceModeChange,
  maxSteps,
  onMaxStepsChange,
  apiKey,
  onApiKeyChange,
  selectedPersonas,
  onOpenPersonaModal,
  onLoadDemoStore,
  onLaunch,
  onStop,
  isLaunching,
  run,
  viewMode,
  onViewModeChange,
  targetConfig,
  onTargetConfigChange,
  keyStatusText,
  maxSelectablePersonas,
}: SetupBarProps) {
  const [isKeyOpen, setIsKeyOpen] = useState(false);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [isStagingOpen, setIsStagingOpen] = useState(false);
  const [headerText, setHeaderText] = useState("");
  const [cookieText, setCookieText] = useState("");
  const [suggestedGoals, setSuggestedGoals] = useState<string[]>([]);
  const [isSuggesting, setIsSuggesting] = useState(false);

  const isRunning = run?.status === "running";
  const isFinished =
    run?.status === "completed" || run?.status === "stopped" || run?.status === "error";

  const handleSaveKey = () => {
    const trimmed = draftKey.trim().replace(/^["'\s]+|["'\s]+$/g, "");
    if (trimmed.length > 0 && trimmed.length < 16) {
      setKeyError("Gemini API keys must be at least 16 characters.");
      return;
    }
    setKeyError(null);
    onApiKeyChange(trimmed);
    setIsKeyOpen(false);
  };

  const handleClearKey = () => {
    setDraftKey("");
    setKeyError(null);
    onApiKeyChange("");
    setIsKeyOpen(false);
  };

  const handleSuggestGoals = async () => {
    const trimmed = targetUrl.trim();
    if (!trimmed || isSuggesting) return;
    setIsSuggesting(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey) headers["x-gemini-api-key"] = apiKey;
      const res = await fetch("/api/url/analyze", {
        method: "POST",
        headers,
        body: JSON.stringify({ targetUrl: trimmed }),
      });
      if (res.ok) {
        const data = (await res.json()) as { goals?: string[] };
        if (Array.isArray(data.goals) && data.goals.length > 0) {
          setSuggestedGoals(data.goals);
          if (!goal.trim()) {
            onGoalChange(data.goals[0]);
          }
        }
      }
    } catch {
      // Ignore transient suggestion failures.
    } finally {
      setIsSuggesting(false);
    }
  };

  const syncHeadersFromText = (raw: string) => {
    setHeaderText(raw);
    const parsed: Record<string, string> = {};
    for (const line of raw.split("\n")) {
      const idx = line.indexOf(":");
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) parsed[k] = v;
      }
    }
    onTargetConfigChange({ ...targetConfig, headers: parsed });
  };

  const syncCookiesFromText = (raw: string) => {
    setCookieText(raw);
    const cookies = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const eq = line.indexOf("=");
        if (eq <= 0) return null;
        return {
          name: line.slice(0, eq).trim(),
          value: line.slice(eq + 1).trim(),
        };
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    onTargetConfigChange({ ...targetConfig, cookies });
  };

  return (
    <section className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface)]">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 space-y-2.5">
        {/* Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Viewport Mode */}
            <div
              className="inline-flex rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-0.5"
              role="group"
              aria-label="Browser viewport mode"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("desktop")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "desktop"
                    ? "pp-btn-accent"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("mobile")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "mobile"
                    ? "pp-btn-accent"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("persona")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "persona"
                    ? "pp-btn-accent"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                Per-Persona
              </button>
            </div>

            {/* Story / Fast Mode */}
            <div className="inline-flex rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-0.5">
              <button
                type="button"
                onClick={() => onModeChange("story")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition ${
                  mode === "story"
                    ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Story Mode
              </button>
              <button
                type="button"
                onClick={() => onModeChange("fast")}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition ${
                  mode === "fast"
                    ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                Fast Mode
              </button>
            </div>

            {/* Max Steps */}
            <label className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-xs text-[var(--pp-ink)]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--pp-ink-muted)] shrink-0" />
              <span className="text-[var(--pp-ink-muted)]">Steps:</span>
              <select
                value={maxSteps}
                disabled={isRunning}
                onChange={(e) => onMaxStepsChange(Number(e.target.value))}
                className="bg-transparent font-mono-tabular font-medium text-[var(--pp-ink)] focus:outline-none disabled:opacity-50"
              >
                {MAX_STEP_OPTIONS.map((opt) => (
                  <option
                    key={opt}
                    value={opt}
                    className="bg-[var(--pp-surface)] text-[var(--pp-ink)]"
                  >
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            {/* Staging Auth Drawer Toggle */}
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setIsStagingOpen((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-xs font-medium text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)] transition"
            >
              <Lock className="h-3 w-3" />
              <span>Staging Auth</span>
              {isStagingOpen ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* BYOK API Key Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDraftKey(apiKey);
                  setKeyError(null);
                  setIsKeyOpen((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition ${
                  apiKey
                    ? "border-[var(--pp-pass)]/50 bg-[var(--pp-pass-soft)] text-[var(--pp-pass)]"
                    : "border-[var(--pp-rule)] bg-[var(--pp-surface-2)] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {apiKey ? "BYOK Set" : "API Key (BYOK)"}
              </button>

              {isKeyOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] p-3 shadow-xl z-50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[var(--pp-ink)]">
                      Bring Your Own GEMINI_API_KEY
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsKeyOpen(false)}
                      className="text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--pp-ink-muted)] mb-2">
                    Stored in browser sessionStorage for this tab and sent via x-gemini-api-key,
                    overriding the server GEMINI_API_KEY env var.
                  </p>
                  <input
                    type="password"
                    value={draftKey}
                    onChange={(e) => {
                      setDraftKey(e.target.value);
                      if (keyError) setKeyError(null);
                    }}
                    placeholder="AIza..."
                    className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1.5 text-xs text-[var(--pp-ink)] focus:border-[var(--pp-accent)] focus:outline-none mb-2"
                  />
                  {keyError && (
                    <p className="text-[11px] text-[var(--pp-fail)] mb-2">{keyError}</p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    {apiKey && (
                      <button
                        type="button"
                        onClick={handleClearKey}
                        className="rounded-sm px-2.5 py-1 text-xs text-[var(--pp-fail)]"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveKey}
                      className="rounded-sm pp-btn-accent px-3 py-1 text-xs font-medium"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isRunning}
              onClick={onOpenPersonaModal}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-3 py-1 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-rule-strong)] disabled:opacity-50 transition"
            >
              <Users className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
              Personas ({selectedPersonas.length}/{maxSelectablePersonas})
            </button>

            {isFinished && (
              <button
                type="button"
                onClick={() =>
                  onViewModeChange(viewMode === "scorecard" ? "stage" : "scorecard")
                }
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-3 py-1 text-xs font-medium text-[var(--pp-ink)]"
              >
                {viewMode === "scorecard" ? (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Stage View
                  </>
                ) : (
                  <>
                    <BarChart3 className="h-3.5 w-3.5" />
                    Scorecard
                  </>
                )}
              </button>
            )}

            <span className="hidden xl:inline-block font-mono-tabular text-[11px] text-[var(--pp-ink-muted)] px-2">
              {keyStatusText}
            </span>

            {isRunning ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[var(--pp-fail)] px-3.5 py-1.5 text-xs font-semibold text-white transition"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Run
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  isLaunching ||
                  selectedPersonas.length === 0 ||
                  !targetUrl.trim() ||
                  !goal.trim()
                }
                onClick={onLaunch}
                className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {isLaunching ? "Launching..." : "Launch Stress Test"}
              </button>
            )}
          </div>
        </div>

        {/* Target URL + Goal Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-5 flex items-center gap-2">
            <input
              type="url"
              value={targetUrl}
              disabled={isRunning}
              onChange={(e) => onTargetUrlChange(e.target.value)}
              placeholder="https://example.com or click Load Demo Store"
              aria-label="Target URL"
              className="flex-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-1.5 text-xs font-mono-tabular text-[var(--pp-ink)] placeholder:text-[var(--pp-ink-faint)] focus:border-[var(--pp-accent)] focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isRunning}
              onClick={onLoadDemoStore}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--pp-warn)] hover:border-[var(--pp-warn)] disabled:opacity-50 transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Demo Store
            </button>
          </div>

          <div className="lg:col-span-7 flex items-center gap-2">
            <input
              type="text"
              value={goal}
              disabled={isRunning}
              onChange={(e) => onGoalChange(e.target.value)}
              placeholder="User goal (e.g. Dismiss popups, apply promo SAVE20, and complete checkout)"
              aria-label="User Goal"
              className="flex-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-1.5 text-xs text-[var(--pp-ink)] placeholder:text-[var(--pp-ink-faint)] focus:border-[var(--pp-accent)] focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isRunning || !targetUrl.trim() || isSuggesting}
              onClick={() => void handleSuggestGoals()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1.5 text-xs font-medium text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)] disabled:opacity-40 transition"
              title="Crawl URL and suggest user goals"
            >
              <Wand2 className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
              {isSuggesting ? "Scanning..." : "Suggest Goals"}
            </button>
          </div>
        </div>

        {/* Suggested Goals Chips */}
        {suggestedGoals.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--pp-ink-faint)]">
              Suggested:
            </span>
            {suggestedGoals.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => onGoalChange(g)}
                className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[11px] text-[var(--pp-ink-muted)] hover:border-[var(--pp-accent)] hover:text-[var(--pp-ink)] text-left"
              >
                {g}
              </button>
            ))}
          </div>
        )}

        {/* Collapsible Staging Auth & Guardrails Panel */}
        {isStagingOpen && (
          <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)] mb-1">
                Custom HTTP Headers (Key: Value per line)
              </label>
              <textarea
                rows={3}
                value={headerText}
                onChange={(e) => syncHeadersFromText(e.target.value)}
                placeholder={"x-vercel-protection-bypass: token\nAuthorization: Bearer staging"}
                className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] p-2 font-mono-tabular text-[11px] text-[var(--pp-ink)] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)] mb-1">
                Session Cookies (name=value per line)
              </label>
              <textarea
                rows={3}
                value={cookieText}
                onChange={(e) => syncCookiesFromText(e.target.value)}
                placeholder={"session_id=abc123\nab_variant=checkout_v2"}
                className="w-full rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] p-2 font-mono-tabular text-[11px] text-[var(--pp-ink)] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <span className="block font-mono-tabular text-[10px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
                Sandbox Test Account &amp; Guardrails
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={targetConfig.testCredentials?.email ?? ""}
                  onChange={(e) =>
                    onTargetConfigChange({
                      ...targetConfig,
                      testCredentials: {
                        ...targetConfig.testCredentials,
                        email: e.target.value,
                      },
                    })
                  }
                  placeholder="Test email"
                  className="rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-2 py-1 text-[11px] text-[var(--pp-ink)]"
                />
                <input
                  type="password"
                  value={targetConfig.testCredentials?.password ?? ""}
                  onChange={(e) =>
                    onTargetConfigChange({
                      ...targetConfig,
                      testCredentials: {
                        ...targetConfig.testCredentials,
                        password: e.target.value,
                      },
                    })
                  }
                  placeholder="Test password"
                  className="rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] px-2 py-1 text-[11px] text-[var(--pp-ink)]"
                />
              </div>
              <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[var(--pp-ink-muted)]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(targetConfig.domainLock)}
                    onChange={(e) =>
                      onTargetConfigChange({ ...targetConfig, domainLock: e.target.checked })
                    }
                  />
                  Domain Lock
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={targetConfig.blockDestructiveSubmits !== false}
                    onChange={(e) =>
                      onTargetConfigChange({
                        ...targetConfig,
                        blockDestructiveSubmits: e.target.checked,
                      })
                    }
                  />
                  Guard Destructive Actions
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
