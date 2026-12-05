"use client";

import { useState } from "react";
import {
  Activity,
  KeyRound,
  Monitor,
  Play,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Users,
  Zap,
  BookOpen,
  BarChart3,
  Eye,
  X,
} from "lucide-react";
import type {
  ConcordiaPersona,
  DeviceMode,
  RunMode,
  StressTestRun,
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
}

const MAX_STEP_OPTIONS = [6, 10, 12, 16] as const;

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
}: SetupBarProps) {
  const [isKeyOpen, setIsKeyOpen] = useState(false);
  const [draftKey, setDraftKey] = useState(apiKey);

  const isRunning = run?.status === "running";
  const isFinished = run?.status === "completed" || run?.status === "stopped";

  const handleSaveKey = () => {
    onApiKeyChange(draftKey.trim());
    setIsKeyOpen(false);
  };

  const handleClearKey = () => {
    setDraftKey("");
    onApiKeyChange("");
    setIsKeyOpen(false);
  };

  return (
    <header className="border-b border-zinc-800 bg-zinc-950/95 backdrop-blur sticky top-0 z-30">
      <div className="mx-auto max-w-[1600px] px-4 py-3 flex flex-col gap-3">
        {/* Top Row: Brand, Controls, Launch */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-zinc-100">
                  PersonaPulse
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                  Stress-Test Studio
                </span>
              </div>
              <p className="text-[11px] text-zinc-500">
                Concordia Cognitive Agents + Gemini Computer Use + Voice Design
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Desktop / Mobile / Persona Device Toggle */}
            <div
              className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5"
              role="group"
              aria-label="Browser viewport mode"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("desktop")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "desktop"
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Desktop Browser (1440x900)"
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("mobile")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "mobile"
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Mobile Browser (390x844)"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onDeviceModeChange("persona")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                  deviceMode === "persona"
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Use each persona's native preset device"
              >
                Per-Persona
              </button>
            </div>

            {/* Story / Fast Mode Toggle */}
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
              <button
                type="button"
                onClick={() => onModeChange("story")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  mode === "story"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Story Mode: pauses for voiceover narration on each step"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Story Mode
              </button>
              <button
                type="button"
                onClick={() => onModeChange("fast")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  mode === "fast"
                    ? "bg-amber-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Fast Mode: runs steps continuously without audio wait"
              >
                <Zap className="h-3.5 w-3.5" />
                Fast Mode
              </button>
            </div>

            {/* Max Steps Selector */}
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300">
              <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />
              <span className="text-zinc-400">Steps:</span>
              <select
                value={maxSteps}
                disabled={isRunning}
                onChange={(e) => onMaxStepsChange(Number(e.target.value))}
                className="bg-transparent font-medium text-zinc-100 focus:outline-none disabled:opacity-50"
              >
                {MAX_STEP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-zinc-900 text-zinc-100">
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            {/* API Key Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDraftKey(apiKey);
                  setIsKeyOpen((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  apiKey
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {apiKey ? "API Key Set" : "API Key"}
              </button>

              {isKeyOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl z-50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      Optional GEMINI_API_KEY Override
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsKeyOpen(false)}
                      className="text-zinc-500 hover:text-zinc-300"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-400 mb-2">
                    Stored only in browser sessionStorage and sent via x-gemini-api-key header.
                  </p>
                  <input
                    type="password"
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    placeholder="AIza..."
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:border-indigo-500 focus:outline-none mb-2"
                  />
                  <div className="flex items-center justify-end gap-2">
                    {apiKey && (
                      <button
                        type="button"
                        onClick={handleClearKey}
                        className="rounded-md px-2.5 py-1 text-xs text-rose-400 hover:bg-rose-500/10"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveKey}
                      className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Personas Button */}
            <button
              type="button"
              disabled={isRunning}
              onClick={onOpenPersonaModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800/80 disabled:opacity-50 transition"
            >
              <Users className="h-3.5 w-3.5 text-indigo-400" />
              Personas ({selectedPersonas.length}/3)
            </button>

            {/* View Toggle when finished */}
            {isFinished && (
              <button
                type="button"
                onClick={() =>
                  onViewModeChange(viewMode === "scorecard" ? "stage" : "scorecard")
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20 transition"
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

            {/* Launch / Stop Button */}
            {isRunning ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 shadow-sm transition"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Run
              </button>
            ) : (
              <button
                type="button"
                disabled={isLaunching || selectedPersonas.length === 0 || !targetUrl.trim() || !goal.trim()}
                onClick={onLaunch}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {isLaunching ? "Launching..." : "Launch Stress Test"}
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Target URL, Load Demo Store, Goal */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-5 flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="url"
                value={targetUrl}
                disabled={isRunning}
                onChange={(e) => onTargetUrlChange(e.target.value)}
                placeholder="https://example.com or click Load Demo Store"
                aria-label="Target URL"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
              />
            </div>
            <button
              type="button"
              disabled={isRunning}
              onClick={onLoadDemoStore}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Demo Store
            </button>
          </div>

          <div className="lg:col-span-7">
            <input
              type="text"
              value={goal}
              disabled={isRunning}
              onChange={(e) => onGoalChange(e.target.value)}
              placeholder="User goal (e.g. Dismiss popups, apply promo SAVE20, and complete checkout)"
              aria-label="User Goal"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            />
          </div>
        </div>
      </div>
    </header>
  );
}
