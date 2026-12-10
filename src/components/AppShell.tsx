"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, KeyRound, Moon, Sun } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "@/components/ThemeProvider";

const NAV_ITEMS = [
  { href: "/studio", label: "Studio" },
  { href: "/runs", label: "Runs" },
  { href: "/personas", label: "Personas" },
  { href: "/suites", label: "Suites" },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const { byokKey, hasServerKey } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--pp-bg)] text-[var(--pp-ink)]">
      <header className="sticky top-0 z-40 border-b border-[var(--pp-rule)] bg-[var(--pp-bg)]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2.5 shrink-0 group"
              aria-label="PersonaPulse Home"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface)]">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 text-[var(--pp-accent)]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M2 12h4l3-7 5 14 3-7h5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="text-sm font-semibold tracking-tight text-[var(--pp-ink)]">
                PersonaPulse
              </span>
              <span className="hidden sm:inline-block font-mono-tabular text-[10px] uppercase tracking-widest text-[var(--pp-ink-faint)] border border-[var(--pp-rule)] px-1.5 py-0.5 rounded-sm">
                OPEN SOURCE
              </span>
            </Link>

            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href !== "/studio" && pathname?.startsWith(item.href + "/"));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-sm transition ${
                      active
                        ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
                        : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Dual Theme Switcher (Paper Lab vs Obsidian Booth) */}
            <div
              role="group"
              aria-label="Visual theme switcher"
              className="inline-flex items-center rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setTheme("paper")}
                className={`inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium ${
                  theme === "paper"
                    ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] shadow-xs"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
                title="Theme 1: Swiss Usability Lab (Paper)"
              >
                <Sun className="h-3 w-3" />
                <span className="hidden sm:inline">Paper Lab</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme("booth")}
                className={`inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium ${
                  theme === "booth"
                    ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] shadow-xs"
                    : "text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                }`}
                title="Theme 3: Observation Booth (Dark)"
              >
                <Moon className="h-3 w-3" />
                <span className="hidden sm:inline">Obsidian Booth</span>
              </button>
            </div>

            {/* Gemini API Key Status Pill */}
            <Link
              href="/studio"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] px-2.5 py-1 text-[11px] font-mono-tabular text-[var(--pp-ink-muted)] hover:border-[var(--pp-rule-strong)] hover:text-[var(--pp-ink)] transition"
            >
              <KeyRound
                className={`h-3 w-3 ${
                  byokKey || hasServerKey ? "text-[var(--pp-pass)]" : "text-[var(--pp-warn)]"
                }`}
              />
              <span>
                {byokKey ? "BYOK Key" : hasServerKey ? "Env Key Ready" : "Set API Key"}
              </span>
            </Link>

            <Link
              href="/studio?demo=1"
              className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-2.5 py-1.5 text-xs font-semibold transition"
            >
              <span>Run Demo</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[var(--pp-rule)] px-4 py-1.5 flex items-center gap-2 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`shrink-0 px-2.5 py-1 text-xs font-medium rounded-sm ${
                  active
                    ? "bg-[var(--pp-surface)] text-[var(--pp-ink)] border border-[var(--pp-rule-strong)]"
                    : "text-[var(--pp-ink-muted)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
