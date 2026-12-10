import Link from "next/link";
import { ArrowRight, ArrowUpRight, Terminal } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LandingSpecimen } from "@/components/LandingSpecimen";
import { buildShowcaseRun, SHOWCASE_RUN_ID } from "@/lib/showcase/seedShowcase";

export default function LandingPage() {
  const showcaseRun = buildShowcaseRun();
  const synthesis = showcaseRun.synthesis!;

  return (
    <AppShell>
      {/* Hero Asymmetric Editorial Fold */}
      <section className="border-b border-[var(--pp-rule)]">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="inline-flex items-center gap-2 font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-ink-muted)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--pp-accent)]" />
              <span>Concordia Cognitive Agents · Gemini 4</span>
            </div>

            <h1 className="font-display text-5xl sm:text-6xl leading-[0.98] tracking-tight text-[var(--pp-ink)]">
              Watch real user friction{" "}
              <span className="italic text-[var(--pp-accent)]">before</span> you ship.
            </h1>

            <p className="text-sm sm:text-base leading-relaxed text-[var(--pp-ink-muted)] max-w-md">
              Point impatient, low-vision, and skeptical customer personas at any live or staging
              URL. They navigate real headless Chromium, surface silent HTTP/JS failures, and join
              voice debriefs after abandoning.
            </p>

            {/* Quick-Launch Form routing directly to /studio */}
            <form
              action="/studio"
              method="GET"
              className="rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)] p-2 flex flex-col sm:flex-row gap-2 shadow-[var(--pp-shadow)]"
            >
              <input
                type="url"
                name="url"
                placeholder="https://your-staging-app.com"
                aria-label="Target website URL"
                className="flex-1 bg-transparent px-3 py-2 text-xs font-mono-tabular text-[var(--pp-ink)] placeholder:text-[var(--pp-ink-faint)] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold transition shrink-0"
              >
                Open in Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
              <Link
                href="/studio?demo=1"
                className="inline-flex items-center gap-1.5 font-medium text-[var(--pp-ink)] underline underline-offset-4 decoration-[var(--pp-rule-strong)] hover:decoration-[var(--pp-accent)]"
              >
                Run live agent on Demo Store
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href={`/runs/${SHOWCASE_RUN_ID}`}
                className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
              >
                Inspect recorded CloudBean dossier
              </Link>
            </div>

            <div className="border-t border-[var(--pp-rule)] pt-4 grid grid-cols-3 gap-4 font-mono-tabular">
              <div>
                <div className="text-lg font-semibold text-[var(--pp-ink)]">
                  {synthesis.overallScore}/100
                </div>
                <div className="text-[11px] text-[var(--pp-ink-muted)]">Demo UX Score</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[var(--pp-fail)]">
                  {synthesis.totalObjectiveBugs}
                </div>
                <div className="text-[11px] text-[var(--pp-ink-muted)]">Objective Bugs</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[var(--pp-ink)]">
                  {synthesis.completionRate}%
                </div>
                <div className="text-[11px] text-[var(--pp-ink-muted)]">Goal Completion</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <LandingSpecimen showcaseRun={showcaseRun} />
          </div>
        </div>
      </section>

      {/* Numbered Dossier Sections (01 - 03) */}
      <section className="border-b border-[var(--pp-rule)]">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[var(--pp-rule)]">
          <div className="py-10 lg:pr-8 space-y-3">
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              01 / OBSERVE
            </span>
            <h2 className="font-display text-3xl text-[var(--pp-ink)]">
              Device chaos &amp; live telemetry
            </h2>
            <p className="text-xs leading-relaxed text-[var(--pp-ink-muted)]">
              Simulate 390px commuters on throttled connections or retirees at 150% browser zoom.
              Every click records network 4xx/5xx failures, console exceptions, dead clicks,
              horizontal overflow, Core Web Vitals, and accessibility gaps.
            </p>
          </div>

          <div className="py-10 lg:px-8 space-y-3">
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              02 / DIAGNOSE
            </span>
            <h2 className="font-display text-3xl text-[var(--pp-ink)]">
              Deduplicated root causes
            </h2>
            <p className="text-xs leading-relaxed text-[var(--pp-ink-muted)]">
              Instead of reading 40 raw logs, PersonaPulse clusters identical failures across every
              persona, exports GitHub/Linear/Jira tickets in one click, and compares before-vs-after
              runs in CI via webhook triggers.
            </p>
          </div>

          <div className="py-10 lg:pl-8 space-y-3">
            <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
              03 / DEBRIEF
            </span>
            <h2 className="font-display text-3xl text-[var(--pp-ink)]">
              Voice interviews &amp; video reels
            </h2>
            <p className="text-xs leading-relaxed text-[var(--pp-ink-muted)]">
              Replay narrated MP4 sessions right in the dossier, then speak directly with any
              persona over Gemini 4 Live Audio to ask why they hesitated or abandoned.
            </p>
          </div>
        </div>
      </section>

      {/* 04 / Self-Hosted Open Source Setup */}
      <section className="py-14">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--pp-rule)] pb-6">
            <div>
              <span className="font-mono-tabular text-[11px] uppercase tracking-widest text-[var(--pp-accent)]">
                04 / OPEN SOURCE &amp; SELF-HOSTED
              </span>
              <h2 className="font-display text-4xl text-[var(--pp-ink)] mt-1">
                Clone, add your Gemini key, stress-test any URL.
              </h2>
            </div>
            <p className="text-xs text-[var(--pp-ink-muted)] max-w-md">
              MIT licensed, zero SaaS dependencies, built-in Node SQLite storage, and per-tab BYOK
              support right in Studio. Built for local workflows, demos, and CI checks.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-6 space-y-3">
              <div className="font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-accent)]">
                Step 01 · Install
              </div>
              <h3 className="text-sm font-semibold text-[var(--pp-ink)]">
                Zero external database
              </h3>
              <p className="text-xs text-[var(--pp-ink-muted)] leading-relaxed">
                Uses Node 22 built-in SQLite in WAL mode plus Playwright Chromium and ffmpeg for
                narrated journey reels.
              </p>
              <pre className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-2.5 text-[11px] font-mono-tabular text-[var(--pp-ink)] overflow-x-auto">
                npm install && npx playwright install chromium
              </pre>
            </div>

            <div className="rounded-sm border border-[var(--pp-accent)] bg-[var(--pp-surface)] p-6 space-y-3 shadow-[var(--pp-shadow)]">
              <div className="font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-accent)]">
                Step 02 · Configure
              </div>
              <h3 className="text-sm font-semibold text-[var(--pp-ink)]">
                Your Gemini API key stays yours
              </h3>
              <p className="text-xs text-[var(--pp-ink-muted)] leading-relaxed">
                Put GEMINI_API_KEY in .env.local or paste it directly into the API Key modal inside
                Studio (stored per browser tab only).
              </p>
              <pre className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-2.5 text-[11px] font-mono-tabular text-[var(--pp-ink)] overflow-x-auto">
                GEMINI_API_KEY=&quot;AIza...&quot;
              </pre>
            </div>

            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-6 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-accent)]">
                  Step 03 · Run Demo
                </div>
                <h3 className="text-sm font-semibold text-[var(--pp-ink)]">
                  Includes broken Demo Store target
                </h3>
                <p className="text-xs text-[var(--pp-ink-muted)] leading-relaxed">
                  Test immediately against CloudBean Specialty Coffee at /demo-store with realistic
                  modals, dark patterns, CSS overlap, and HTTP 500 promo traps.
                </p>
              </div>
              <Link
                href="/studio?demo=1"
                className="inline-flex items-center justify-center gap-1.5 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold transition"
              >
                <Terminal className="h-3.5 w-3.5" />
                Launch Demo Store in Studio
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--pp-rule)] py-6">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono-tabular text-[var(--pp-ink-muted)]">
          <span>PersonaPulse · Autonomous UX Observation Studio</span>
          <div className="flex items-center gap-4">
            <Link href="/demo-store" className="hover:text-[var(--pp-ink)]">
              Demo Store
            </Link>
            <Link href="/runs/showcase-cloudbean-v1" className="hover:text-[var(--pp-ink)]">
              Showcase Dossier
            </Link>
            <Link href="/studio" className="hover:text-[var(--pp-ink)]">
              Studio
            </Link>
          </div>
        </div>
      </footer>
    </AppShell>
  );
}
