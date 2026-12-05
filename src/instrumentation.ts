/**
 * Next.js server startup hook that pre-warms headless Chromium outside build and test runs.
 */
export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.PERSONAPULSE_DISABLE_WARMUP !== "1" &&
    !process.env.VITEST
  ) {
    const { warmupSharedBrowser } = await import("@/lib/browser/gameMaster");
    void warmupSharedBrowser().catch(() => undefined);
  }
}
