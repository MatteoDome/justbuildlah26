import * as dns from "node:dns/promises";
import * as fs from "node:fs/promises";
import * as net from "node:net";
import * as path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import {
  getVideosBaseDir,
  processPersonaVideo,
  type StepVideoWindow,
  type VideoSegment,
} from "@/lib/browser/videoProcessor";
import type {
  ConcordiaPersona,
  GameMasterTelemetry,
  NetworkErrorRecord,
  PersonaActionTrace,
  PersonaVideoMetadata,
  StepTrace,
} from "@/lib/types";

const BOT_GATE_PATTERNS = [
  "verify you are human",
  "cloudflare",
  "cf-turnstile",
  "hcaptcha",
  "recaptcha",
  "access denied",
  "attention required",
] as const;

const NAVIGATION_TIMEOUT_MS = 20_000;
const POST_ACTION_SETTLE_MS = 200;
const POST_DISMISS_SETTLE_MS = 380;
const VISUAL_READINESS_TIMEOUT_MS = 1_500;
const INITIAL_VISUAL_READINESS_TIMEOUT_MS = 4_000;
const VISUAL_READINESS_POLL_MS = 100;
const MAX_THROTTLED_RESOURCE_LATENCY_MS = 250;
const THROTTLED_RESOURCE_TYPES = new Set(["document", "xhr", "fetch"]);
const DEFAULT_SCROLL_DELTA = 400;
const DEFAULT_WAIT_MS = 800;
const MAX_WAIT_MS = 1_500;

const CONSOLE_NOISE_SUBSTRINGS = [
  "permissions policy violation",
  "requeststorageaccess",
  "fedcm",
  "[gsi_logger]",
  "provider's accounts list is empty",
  "mixed content:",
  "vwo-sdk",
  "net::err_name_not_resolved",
  "net::err_blocked_by_client",
  "net::err_aborted",
  "failed to load resource: the server responded with a status of 400",
  "failed to load resource: the server responded with a status of 401",
  "failed to load resource: the server responded with a status of 403",
  "failed to load resource: the server responded with a status of 404",
  "failed to load resource: the server responded with a status of 424",
  "failed to load resource: the server responded with a status of 429",
] as const;

const TWO_LEVEL_PUBLIC_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "gov.uk",
  "com.sg",
  "org.sg",
  "edu.sg",
  "gov.sg",
  "com.au",
  "net.au",
  "org.au",
  "co.jp",
  "ne.jp",
  "co.nz",
  "com.br",
  "com.hk",
  "com.tw",
]);

function normalizeHost(hostname: string): string {
  const lower = hostname.trim().toLowerCase();
  return lower === "127.0.0.1" || lower === "::1" ? "localhost" : lower;
}

function getRegistrableDomain(hostname: string): string {
  const host = normalizeHost(hostname);
  if (net.isIP(host) !== 0) {
    return host;
  }
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) {
    return host;
  }
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (TWO_LEVEL_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`;
  }
  return lastTwo;
}

/**
 * Checks whether a network URL belongs to the same first-party origin or
 * registrable site as the active page URL, filtering third-party ad/tracker calls.
 */
export function isFirstPartyUrl(requestUrl: string, pageUrl: string): boolean {
  try {
    const req = new URL(requestUrl);
    if (req.protocol !== "http:" && req.protocol !== "https:") {
      return false;
    }
    if (!pageUrl || pageUrl === "about:blank") {
      return true;
    }
    const page = new URL(pageUrl);
    if (normalizeHost(req.hostname) === normalizeHost(page.hostname)) {
      return true;
    }
    return getRegistrableDomain(req.hostname) === getRegistrableDomain(page.hostname);
  } catch {
    return false;
  }
}

/**
 * Filters browser third-party ad-tech, privacy, and FedCM noise while preserving
 * genuine runtime JavaScript exceptions and HTTP 5xx failures.
 */
export function isRelevantConsoleError(message: string): boolean {
  const lower = message.trim().toLowerCase();
  if (!lower) {
    return false;
  }
  for (const noise of CONSOLE_NOISE_SUBSTRINGS) {
    if (lower.includes(noise)) {
      return false;
    }
  }
  return true;
}

const CHROMIUM_LAUNCH_ARGS = [
  "--disable-dev-shm-usage",
  "--disable-background-networking",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-sync",
  "--no-first-run",
  "--mute-audio",
];

export interface BrowserWarmupSnapshot {
  status: "cold" | "warming" | "warm";
  warmedAt?: string;
  warmupDurationMs?: number;
}

interface SharedBrowserHolder {
  browser: Browser | null;
  launching: Promise<Browser> | null;
  warmupPromise: Promise<BrowserWarmupSnapshot> | null;
  warmedAt?: string;
  warmupDurationMs?: number;
}

const globalForBrowser = globalThis as unknown as {
  __personapulseSharedBrowser?: SharedBrowserHolder;
};

function getBrowserHolder(): SharedBrowserHolder {
  if (!globalForBrowser.__personapulseSharedBrowser) {
    globalForBrowser.__personapulseSharedBrowser = {
      browser: null,
      launching: null,
      warmupPromise: null,
      warmedAt: undefined,
      warmupDurationMs: undefined,
    };
  }
  return globalForBrowser.__personapulseSharedBrowser;
}

export async function getSharedBrowser(): Promise<Browser> {
  const holder = getBrowserHolder();
  if (holder.browser && holder.browser.isConnected()) {
    return holder.browser;
  }
  if (holder.launching) {
    return holder.launching;
  }

  holder.launching = chromium
    .launch({ headless: true, args: CHROMIUM_LAUNCH_ARGS })
    .then((browser) => {
      holder.browser = browser;
      browser.on("disconnected", () => {
        if (holder.browser === browser) {
          holder.browser = null;
          holder.warmedAt = undefined;
          holder.warmupDurationMs = undefined;
        }
      });
      return browser;
    })
    .finally(() => {
      holder.launching = null;
    });

  return holder.launching;
}

export async function closeSharedBrowser(): Promise<void> {
  const holder = getBrowserHolder();
  const active = holder.browser;
  holder.browser = null;
  holder.warmupPromise = null;
  holder.warmedAt = undefined;
  holder.warmupDurationMs = undefined;
  if (active && active.isConnected()) {
    await active.close().catch(() => undefined);
  }
}

export function getBrowserWarmupStatus(): BrowserWarmupSnapshot {
  const holder = getBrowserHolder();
  if (holder.browser && holder.browser.isConnected() && holder.warmedAt) {
    return {
      status: "warm",
      warmedAt: holder.warmedAt,
      warmupDurationMs: holder.warmupDurationMs,
    };
  }
  if (holder.warmupPromise || holder.launching) {
    return { status: "warming" };
  }
  return { status: "cold" };
}

/**
 * Eagerly launches headless Chromium, opens and closes a lightweight context/page
 * so renderer/compositor processes stay warm in RAM, and pre-resolves target DNS.
 */
export async function warmupSharedBrowser(
  targetUrl?: string
): Promise<BrowserWarmupSnapshot> {
  if (targetUrl) {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.hostname) {
        void dns.lookup(parsed.hostname).catch(() => undefined);
      }
    } catch {
      // Ignore malformed URLs during background warmup.
    }
  }

  const holder = getBrowserHolder();
  if (holder.browser && holder.browser.isConnected() && holder.warmedAt) {
    return {
      status: "warm",
      warmedAt: holder.warmedAt,
      warmupDurationMs: holder.warmupDurationMs,
    };
  }
  if (holder.warmupPromise) {
    return holder.warmupPromise;
  }

  const startedAt = Date.now();
  holder.warmupPromise = (async (): Promise<BrowserWarmupSnapshot> => {
    const browser = await getSharedBrowser();
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const page = await ctx.newPage();
      await page.goto("about:blank");
    } finally {
      await ctx.close().catch(() => undefined);
    }

    const warmedAt = new Date().toISOString();
    const warmupDurationMs = Math.max(0, Date.now() - startedAt);
    holder.warmedAt = warmedAt;
    holder.warmupDurationMs = warmupDurationMs;
    return {
      status: "warm",
      warmedAt,
      warmupDurationMs,
    };
  })().finally(() => {
    holder.warmupPromise = null;
  });

  return holder.warmupPromise;
}

export interface ResolvedComputerUseParams {
  denormX?: number;
  denormY?: number;
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
  scrollAmount: number;
  waitMs: number;
  hotkeyCombo?: string;
}

export function resolveComputerUseParams(
  actionName: string,
  args: Record<string, unknown>,
  viewportWidth: number,
  viewportHeight: number
): ResolvedComputerUseParams {
  const rawX = typeof args.x === "number" ? args.x : undefined;
  const rawY = typeof args.y === "number" ? args.y : undefined;
  const rawStartX = typeof args.start_x === "number" ? args.start_x : undefined;
  const rawStartY = typeof args.start_y === "number" ? args.start_y : undefined;
  const rawEndX = typeof args.end_x === "number" ? args.end_x : undefined;
  const rawEndY = typeof args.end_y === "number" ? args.end_y : undefined;

  const scrollAmount =
    typeof args.magnitude_in_pixels === "number" && args.magnitude_in_pixels > 0
      ? args.magnitude_in_pixels
      : typeof args.amount === "number" && args.amount > 0
        ? args.amount
        : DEFAULT_SCROLL_DELTA;

  let waitMs = DEFAULT_WAIT_MS;
  if (typeof args.seconds === "number" && Number.isFinite(args.seconds)) {
    waitMs = Math.min(Math.max(Math.round(args.seconds * 1000), 100), MAX_WAIT_MS);
  } else if (typeof args.ms === "number" && Number.isFinite(args.ms)) {
    waitMs = Math.min(Math.max(Math.round(args.ms), 100), MAX_WAIT_MS);
  }

  let hotkeyCombo: string | undefined;
  if (actionName === "hotkey" && Array.isArray(args.keys)) {
    const keys = args.keys
      .filter((k): k is string => typeof k === "string" && k.trim().length > 0)
      .map((k) => k.trim());
    if (keys.length > 0) {
      hotkeyCombo = keys.join("+");
    }
  }

  return {
    denormX: rawX !== undefined ? denormalizeCoord(rawX, viewportWidth) : undefined,
    denormY: rawY !== undefined ? denormalizeCoord(rawY, viewportHeight) : undefined,
    startX:
      rawStartX !== undefined ? denormalizeCoord(rawStartX, viewportWidth) : undefined,
    startY:
      rawStartY !== undefined ? denormalizeCoord(rawStartY, viewportHeight) : undefined,
    endX: rawEndX !== undefined ? denormalizeCoord(rawEndX, viewportWidth) : undefined,
    endY: rawEndY !== undefined ? denormalizeCoord(rawEndY, viewportHeight) : undefined,
    scrollAmount,
    waitMs,
    hotkeyCombo,
  };
}

interface DomSignature {
  textLength: number;
  elementCount: number;
  activeTag: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isContextDestroyedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("execution context was destroyed") ||
    msg.includes("most likely because of a navigation") ||
    msg.includes("cannot find context")
  );
}

/**
 * Executes a page operation and retries once after navigation settles if a
 * late client-side redirect destroys the current execution context.
 */
async function safePageOp<T>(
  page: Page,
  op: () => Promise<T>,
  fallback: T
): Promise<T> {
  try {
    return await op();
  } catch (err: unknown) {
    if (!isContextDestroyedError(err)) {
      throw err;
    }
    await page
      .waitForLoadState("domcontentloaded", { timeout: 1_500 })
      .catch(() => undefined);
    await sleep(120);
    try {
      return await op();
    } catch (retryErr: unknown) {
      if (isContextDestroyedError(retryErr)) {
        return fallback;
      }
      throw retryErr;
    }
  }
}

export function denormalizeCoord(coord: number, dimension: number): number {
  if (dimension <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(dimension - 1, Math.floor((coord / 1000) * dimension)));
}

export function detectBotGate(
  title: string,
  bodyText: string
): { detected: boolean; reason?: string } {
  const combined = `${title}\n${bodyText}`.toLowerCase();
  for (const pattern of BOT_GATE_PATTERNS) {
    if (combined.includes(pattern)) {
      return {
        detected: true,
        reason: `Detected anti-bot indicator: "${pattern}"`,
      };
    }
  }
  return { detected: false };
}

export class PlaywrightGameMaster {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private persona: ConcordiaPersona | null = null;
  private consoleErrors: string[] = [];
  private networkErrors: NetworkErrorRecord[] = [];
  private networkActivityCount = 0;
  private pendingRequests = 0;
  private recordVideoRunId: string | null = null;
  private rawVideoDir: string | null = null;
  private videoStartEpochMs = 0;
  private lastViewReadySec = 0;
  private initialLandingSec = 0;
  private activeSegments: VideoSegment[] = [];
  private stepWindows: StepVideoWindow[] = [];
  private videoFinalized = false;

  private elapsedVideoSec(): number {
    return this.videoStartEpochMs > 0
      ? Math.max(0, (Date.now() - this.videoStartEpochMs) / 1000)
      : 0;
  }

  async launch(
    persona: ConcordiaPersona,
    options?: { recordVideoRunId?: string }
  ): Promise<void> {
    if (this.browser || this.context) {
      await this.close();
    }

    this.persona = persona;
    this.consoleErrors = [];
    this.networkErrors = [];
    this.networkActivityCount = 0;
    this.pendingRequests = 0;
    this.recordVideoRunId = options?.recordVideoRunId ?? null;
    this.rawVideoDir = null;
    this.videoStartEpochMs = 0;
    this.lastViewReadySec = 0;
    this.initialLandingSec = 0;
    this.activeSegments = [];
    this.stepWindows = [];
    this.videoFinalized = false;

    this.browser = await getSharedBrowser();

    const contextOptions: Parameters<Browser["newContext"]>[0] = {
      viewport: {
        width: persona.deviceChaos.viewportWidth,
        height: persona.deviceChaos.viewportHeight,
      },
      isMobile: persona.deviceChaos.isMobile,
    };

    if (this.recordVideoRunId) {
      const safeRunId = path.basename(this.recordVideoRunId).replace(/[^a-zA-Z0-9._-]/g, "_");
      const safePersonaId = path.basename(persona.id).replace(/[^a-zA-Z0-9._-]/g, "_");
      this.rawVideoDir = path.join(getVideosBaseDir(), safeRunId, `${safePersonaId}-raw`);
      await fs.mkdir(this.rawVideoDir, { recursive: true });
      contextOptions.recordVideo = {
        dir: this.rawVideoDir,
        size: {
          width: persona.deviceChaos.viewportWidth,
          height: persona.deviceChaos.viewportHeight,
        },
      };
    }

    this.context = await this.browser.newContext(contextOptions);
    this.page = await this.context.newPage();
    this.videoStartEpochMs = Date.now();
    this.lastViewReadySec = 0;
    this.initialLandingSec = 0;

    this.page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (isRelevantConsoleError(text)) {
          this.consoleErrors.push(text);
        }
      }
    });

    this.page.on("pageerror", (error) => {
      if (isRelevantConsoleError(error.message)) {
        this.consoleErrors.push(error.message);
      }
    });

    this.page.on("request", (req) => {
      this.networkActivityCount += 1;
      const rt = req.resourceType();
      if (rt === "xhr" || rt === "fetch") {
        this.pendingRequests += 1;
      }
    });

    this.page.on("requestfinished", (req) => {
      const rt = req.resourceType();
      if (rt === "xhr" || rt === "fetch") {
        this.pendingRequests = Math.max(0, this.pendingRequests - 1);
      }
    });

    this.page.on("requestfailed", (req) => {
      const rt = req.resourceType();
      if (rt === "xhr" || rt === "fetch") {
        this.pendingRequests = Math.max(0, this.pendingRequests - 1);
      }
    });

    this.page.on("response", (response) => {
      if (response.status() < 400) {
        return;
      }
      const req = response.request();
      const rt = req.resourceType();
      if (!req.isNavigationRequest() && !THROTTLED_RESOURCE_TYPES.has(rt)) {
        return;
      }
      const pageUrl = this.page?.url() ?? "";
      if (!req.isNavigationRequest() && !isFirstPartyUrl(response.url(), pageUrl)) {
        return;
      }
      this.networkErrors.push({
        url: response.url(),
        status: response.status(),
        method: req.method(),
      });
    });

    if (persona.deviceChaos.networkLatencyMs > 0) {
      const delayMs = Math.min(
        persona.deviceChaos.networkLatencyMs,
        MAX_THROTTLED_RESOURCE_LATENCY_MS
      );
      await this.page.route("**/*", async (route) => {
        const resourceType = route.request().resourceType();
        if (THROTTLED_RESOURCE_TYPES.has(resourceType)) {
          await sleep(delayMs);
        }
        try {
          await route.continue();
        } catch {
          // Route may be aborted if the page or context closes during the simulated delay.
        }
      });
    }
  }

  async navigateAndObserve(
    url: string
  ): Promise<{ screenshotBase64: string; telemetry: GameMasterTelemetry }> {
    const { page, persona } = this.requireActiveSession();
    const startTime = Date.now();

    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: NAVIGATION_TIMEOUT_MS,
    });

    await this.waitForVisualReadiness(page, INITIAL_VISUAL_READINESS_TIMEOUT_MS);
    await this.applyZoom(page, persona.deviceChaos.zoomPercent);

    if (this.recordVideoRunId && this.videoStartEpochMs > 0) {
      // Allow Chromium's screencast pipeline to capture the painted initial page.
      await sleep(150);
      const readySec = this.elapsedVideoSec();
      const landingAnchor = Math.max(0, readySec - 0.05);
      this.lastViewReadySec = landingAnchor;
      this.initialLandingSec = landingAnchor;
      this.activeSegments.push({
        startSec: landingAnchor,
        endSec: readySec + 1.0,
      });
    }

    const loadTimeMs = Date.now() - startTime;
    const telemetry = await this.collectTelemetry(page, loadTimeMs, false);
    const screenshotBase64 = await this.captureScreenshotBase64(page);

    return { screenshotBase64, telemetry };
  }

  async executeActionAndObserve(
    actionName: string,
    args: Record<string, unknown>,
    stepIndex?: number
  ): Promise<{
    screenshotBase64: string;
    telemetry: GameMasterTelemetry;
    actionTrace: PersonaActionTrace;
  }> {
    const { page, persona } = this.requireActiveSession();
    const startTime = Date.now();

    const preUrl = page.url();
    const preNetworkCount = this.networkActivityCount;
    const preDom = await this.getDomSignature(page);

    const rawX = typeof args.x === "number" ? args.x : undefined;
    const rawY = typeof args.y === "number" ? args.y : undefined;
    const resolved = resolveComputerUseParams(
      actionName,
      args,
      persona.deviceChaos.viewportWidth,
      persona.deviceChaos.viewportHeight
    );

    const text = typeof args.text === "string" ? args.text : undefined;
    const targetUrl = typeof args.url === "string" ? args.url : undefined;
    const direction = typeof args.direction === "string" ? args.direction : undefined;
    const intent = typeof args.intent === "string" ? args.intent : actionName;

    const viewReadySec = this.lastViewReadySec;
    const actionStartSec = this.elapsedVideoSec();

    await this.performAction(page, actionName, {
      resolved,
      text,
      targetUrl,
      direction,
      args,
    });

    const actionDoneSec = this.elapsedVideoSec();

    const settleMs =
      actionName === "click" ||
      actionName === "press_key" ||
      actionName === "hotkey"
        ? POST_DISMISS_SETTLE_MS
        : POST_ACTION_SETTLE_MS;
    await sleep(settleMs);
    await this.waitForInFlightFetch(700);

    const postUrl = page.url();
    const didNavigate =
      postUrl !== preUrl ||
      actionName === "navigate" ||
      actionName === "go_back" ||
      actionName === "go_forward";

    if (didNavigate) {
      await page
        .waitForLoadState("domcontentloaded", { timeout: 1_500 })
        .catch(() => undefined);
      await this.waitForVisualReadiness(page, VISUAL_READINESS_TIMEOUT_MS);
      await this.applyZoom(page, persona.deviceChaos.zoomPercent);
      if (this.recordVideoRunId) {
        await sleep(120);
      }
    }

    if (this.recordVideoRunId && this.videoStartEpochMs > 0) {
      const postReadySec = this.elapsedVideoSec();
      const effectiveStep = stepIndex ?? this.stepWindows.length + 1;
      const preHold = effectiveStep === 1 || this.stepWindows.length === 0 ? 1.4 : 0.9;
      const preStart = Math.max(viewReadySec, actionStartSec - preHold);

      let clips: VideoSegment[];
      if (actionName === "wait") {
        clips = [
          {
            startSec: Math.max(viewReadySec, actionStartSec - 0.3),
            endSec: Math.min(postReadySec, actionStartSec + 0.5),
          },
        ];
      } else if (didNavigate && postReadySec - actionDoneSec > 0.65) {
        clips = [
          {
            startSec: preStart,
            endSec: actionDoneSec + 0.25,
          },
          {
            startSec: Math.max(actionDoneSec + 0.25, postReadySec - 0.05),
            endSec: postReadySec + 0.55,
          },
        ];
      } else {
        clips = [
          {
            startSec: preStart,
            endSec: postReadySec + 0.55,
          },
        ];
      }

      this.stepWindows.push({
        stepIndex: effectiveStep,
        viewReadySec,
        preActionDurationSec: Math.max(0, actionStartSec - preStart),
        clips,
      });
      this.activeSegments.push(...clips);
      this.lastViewReadySec = postReadySec;
    }

    const postNetworkCount = this.networkActivityCount;
    const postDom = await this.getDomSignature(page);

    const deadClickDetected =
      actionName === "click" &&
      preDom.textLength >= 0 &&
      postDom.textLength >= 0 &&
      postUrl === preUrl &&
      postDom.textLength === preDom.textLength &&
      postDom.elementCount === preDom.elementCount &&
      postDom.activeTag === preDom.activeTag &&
      postNetworkCount === preNetworkCount;

    const loadTimeMs = Date.now() - startTime;
    const telemetry = await this.collectTelemetry(page, loadTimeMs, deadClickDetected);
    const screenshotBase64 = await this.captureScreenshotBase64(page);

    const actionTrace: PersonaActionTrace = {
      name: actionName,
      x: rawX,
      y: rawY,
      denormX: resolved.denormX,
      denormY: resolved.denormY,
      text,
      url: targetUrl,
      direction,
      intent,
    };

    return { screenshotBase64, telemetry, actionTrace };
  }

  recordTerminalStepWindow(stepIndex: number): void {
    if (!this.recordVideoRunId || this.videoStartEpochMs <= 0) {
      return;
    }
    if (this.stepWindows.some((w) => w.stepIndex === stepIndex)) {
      return;
    }
    const nowSec = this.elapsedVideoSec();
    const startSec = Math.max(this.lastViewReadySec, nowSec - 0.9);
    const endSec = Math.max(this.lastViewReadySec + 0.4, nowSec);
    const clip: VideoSegment = { startSec, endSec };
    this.stepWindows.push({
      stepIndex,
      viewReadySec: this.lastViewReadySec,
      preActionDurationSec: Math.max(0, endSec - startSec),
      clips: [clip],
    });
    this.activeSegments.push(clip);
    this.lastViewReadySec = endSec;
  }

  async finalizeVideoAndClose(
    runIdOverride?: string,
    personaIdOverride?: string,
    steps?: StepTrace[]
  ): Promise<PersonaVideoMetadata | null> {
    if (this.videoFinalized) {
      return null;
    }
    this.videoFinalized = true;

    const runId = runIdOverride ?? this.recordVideoRunId;
    const personaId = personaIdOverride ?? this.persona?.id ?? null;
    const rawDir = this.rawVideoDir;
    const videoHandle = this.page?.video() ?? null;
    const rawDurationMs =
      this.videoStartEpochMs > 0 ? Math.max(0, Date.now() - this.videoStartEpochMs) : 0;

    if (runId && this.videoStartEpochMs > 0) {
      const nowSec = rawDurationMs / 1000;
      if (this.activeSegments.length > 0) {
        this.activeSegments.push({
          startSec: Math.max(0, nowSec - 0.5),
          endSec: nowSec,
        });
      } else if (nowSec > 0.1) {
        this.activeSegments.push({
          startSec: 0,
          endSec: Math.max(0.8, nowSec),
        });
      }
    }

    const segmentsCopy = [...this.activeSegments];
    const stepWindowsCopy = [...this.stepWindows];
    const initialLandingSecCopy = this.initialLandingSec;
    await this.close();

    if (!runId || !personaId || !rawDir || !videoHandle) {
      if (rawDir) {
        await fs.rm(rawDir, { recursive: true, force: true }).catch(() => undefined);
      }
      return null;
    }

    try {
      const rawVideoPath = await videoHandle.path();
      return await processPersonaVideo({
        rawVideoPath,
        rawDir,
        runId,
        personaId,
        segments: segmentsCopy,
        rawDurationMs,
        stepWindows: stepWindowsCopy,
        steps,
        initialLandingSec: initialLandingSecCopy,
      });
    } catch {
      await fs.rm(rawDir, { recursive: true, force: true }).catch(() => undefined);
      return null;
    }
  }

  async close(): Promise<void> {
    try {
      if (this.context) {
        await this.context.close().catch(() => undefined);
      }
    } finally {
      this.context = null;
      this.page = null;
      this.browser = null;
      this.persona = null;
      this.recordVideoRunId = null;
      this.rawVideoDir = null;
      this.videoStartEpochMs = 0;
      this.lastViewReadySec = 0;
      this.initialLandingSec = 0;
      this.pendingRequests = 0;
      this.activeSegments = [];
      this.stepWindows = [];
    }
  }

  private async waitForInFlightFetch(maxWaitMs = 700): Promise<void> {
    if (this.pendingRequests <= 0) {
      return;
    }
    const deadline = Date.now() + maxWaitMs;
    while (this.pendingRequests > 0 && Date.now() < deadline) {
      await sleep(40);
    }
    // Allow microtask/catch console.error callbacks from resolved fetch promises to flush.
    await sleep(50);
  }

  private async waitForVisualReadiness(
    page: Page,
    maxWaitMs = VISUAL_READINESS_TIMEOUT_MS
  ): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      try {
        const ready = await page.evaluate(() => {
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 720;
          const body = document.body;
          if (!body) {
            return false;
          }
          const textLen = body.innerText?.trim().length ?? 0;
          const candidates = document.querySelectorAll(
            "h1, h2, main, article, img, button, input, form, [role='dialog']"
          );
          let visiblePainted = 0;
          for (const el of candidates) {
            const style = window.getComputedStyle(el);
            if (
              style.display === "none" ||
              style.visibility === "hidden" ||
              Number.parseFloat(style.opacity || "1") <= 0.05
            ) {
              continue;
            }
            const rect = el.getBoundingClientRect();
            if (
              rect.width >= 24 &&
              rect.height >= 16 &&
              rect.bottom > 0 &&
              rect.top < vh &&
              rect.right > 0 &&
              rect.left < vw
            ) {
              visiblePainted += 1;
              if (visiblePainted >= 2) {
                break;
              }
            }
          }
          return visiblePainted >= 2 && (textLen >= 100 || document.readyState === "complete");
        });
        if (ready) {
          break;
        }
      } catch {
        break;
      }
      await sleep(VISUAL_READINESS_POLL_MS);
    }
    await page
      .evaluate(
        () =>
          new Promise<void>((resolve) => {
            if (typeof requestAnimationFrame === "function") {
              requestAnimationFrame(() => resolve());
            } else {
              resolve();
            }
          })
      )
      .catch(() => undefined);
  }

  private requireActiveSession(): { page: Page; persona: ConcordiaPersona } {
    if (!this.page || !this.persona) {
      throw new Error("PlaywrightGameMaster session is not launched. Call launch() first.");
    }
    return { page: this.page, persona: this.persona };
  }

  private async applyZoom(page: Page, zoomPercent: number): Promise<void> {
    if (zoomPercent === 100) {
      return;
    }
    await page
      .evaluate(
        () =>
          new Promise<void>((resolve) => {
            if (typeof requestAnimationFrame === "function") {
              requestAnimationFrame(() => resolve());
            } else {
              resolve();
            }
          })
      )
      .catch(() => undefined);
    await safePageOp(
      page,
      () =>
        page.evaluate((pct) => {
          if (document.body) {
            document.body.style.zoom = `${pct}%`;
          }
        }, zoomPercent),
      undefined
    );
  }

  private async getDomSignature(page: Page): Promise<DomSignature> {
    return safePageOp(
      page,
      () =>
        page.evaluate(() => ({
          textLength: document.body?.innerText?.length ?? 0,
          elementCount: document.querySelectorAll("*").length,
          activeTag: document.activeElement?.tagName ?? "",
        })),
      { textLength: -1, elementCount: -1, activeTag: "" }
    );
  }

  private async performAction(
    page: Page,
    actionName: string,
    params: {
      resolved: ResolvedComputerUseParams;
      text?: string;
      targetUrl?: string;
      direction?: string;
      args: Record<string, unknown>;
    }
  ): Promise<void> {
    const { resolved, text, targetUrl, direction, args } = params;
    const { denormX, denormY, startX, startY, endX, endY, scrollAmount, waitMs, hotkeyCombo } =
      resolved;

    switch (actionName) {
      case "click": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.click(x, y);
        break;
      }
      case "double_click": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.dblclick(x, y);
        break;
      }
      case "triple_click": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.click(x, y, { clickCount: 3 });
        break;
      }
      case "middle_click": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.click(x, y, { button: "middle" });
        break;
      }
      case "right_click": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.click(x, y, { button: "right" });
        break;
      }
      case "move": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.move(x, y);
        break;
      }
      case "mouse_down": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.move(x, y);
        await page.mouse.down();
        break;
      }
      case "mouse_up": {
        const { x, y } = this.requireCoords(actionName, denormX, denormY);
        await page.mouse.move(x, y);
        await page.mouse.up();
        break;
      }
      case "drag_and_drop": {
        const from = this.requireCoords(actionName, startX, startY);
        const to = this.requireCoords(actionName, endX, endY);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 6 });
        await page.mouse.up();
        break;
      }
      case "type": {
        if (denormX !== undefined && denormY !== undefined) {
          await page.mouse.click(denormX, denormY);
        }
        if (text === undefined) {
          throw new Error('Action "type" requires a string "text" argument.');
        }
        if (args.clear === true) {
          await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
          await page.keyboard.press("Backspace");
        }
        await page.keyboard.insertText(text);
        if (args.press_enter === true || args.submit === true) {
          await page.keyboard.press("Enter");
        }
        break;
      }
      case "scroll": {
        if (denormX !== undefined && denormY !== undefined) {
          await page.mouse.move(denormX, denormY);
        }
        let deltaX = 0;
        let deltaY = scrollAmount;
        if (direction === "up") {
          deltaY = -scrollAmount;
        } else if (direction === "down") {
          deltaY = scrollAmount;
        } else if (direction === "left") {
          deltaX = -scrollAmount;
          deltaY = 0;
        } else if (direction === "right") {
          deltaX = scrollAmount;
          deltaY = 0;
        }
        await page.mouse.wheel(deltaX, deltaY);
        break;
      }
      case "press_key": {
        const key =
          typeof args.key === "string"
            ? args.key
            : typeof text === "string"
              ? text
              : "Enter";
        await page.keyboard.press(key);
        break;
      }
      case "key_down": {
        const key = typeof args.key === "string" ? args.key : "Shift";
        await page.keyboard.down(key);
        break;
      }
      case "key_up": {
        const key = typeof args.key === "string" ? args.key : "Shift";
        await page.keyboard.up(key);
        break;
      }
      case "hotkey": {
        if (hotkeyCombo) {
          await page.keyboard.press(hotkeyCombo);
        }
        break;
      }
      case "take_screenshot": {
        break;
      }
      case "navigate": {
        if (!targetUrl) {
          throw new Error('Action "navigate" requires a string "url" argument.');
        }
        await page.goto(targetUrl, {
          waitUntil: "domcontentloaded",
          timeout: NAVIGATION_TIMEOUT_MS,
        });
        await this.waitForVisualReadiness(page, INITIAL_VISUAL_READINESS_TIMEOUT_MS);
        break;
      }
      case "go_back": {
        await page
          .goBack({ waitUntil: "domcontentloaded", timeout: 15_000 })
          .catch(() => undefined);
        break;
      }
      case "go_forward": {
        await page
          .goForward({ waitUntil: "domcontentloaded", timeout: 15_000 })
          .catch(() => undefined);
        break;
      }
      case "wait": {
        await sleep(waitMs);
        break;
      }
      default:
        throw new Error(`Unsupported browser action: "${actionName}"`);
    }
  }

  private requireCoords(
    actionName: string,
    x?: number,
    y?: number
  ): { x: number; y: number } {
    if (x === undefined || y === undefined) {
      throw new Error(`Action "${actionName}" requires numeric "x" and "y" coordinates.`);
    }
    return { x, y };
  }

  private async collectTelemetry(
    page: Page,
    loadTimeMs: number,
    deadClickDetected: boolean
  ): Promise<GameMasterTelemetry> {
    const { url, title, bodyText, overflowElements } = await safePageOp(
      page,
      async () => {
        const currentUrl = page.url();
        const currentTitle = await page.title();
        const metrics = await page.evaluate(() => {
          const docEl = document.documentElement;
          const body = document.body;
          const clientWidth = docEl.clientWidth;
          const docOverflowHidden =
            window.getComputedStyle(docEl).overflowX === "hidden" ||
            window.getComputedStyle(docEl).overflowX === "clip" ||
            (body !== null &&
              (window.getComputedStyle(body).overflowX === "hidden" ||
                window.getComputedStyle(body).overflowX === "clip"));

          let overflowCount =
            !docOverflowHidden && docEl.scrollWidth > clientWidth ? 1 : 0;

          if (!docOverflowHidden) {
            const children = body?.children ?? [];
            for (const el of children) {
              const style = window.getComputedStyle(el);
              if (
                style.display === "none" ||
                style.visibility === "hidden" ||
                Number.parseFloat(style.opacity || "1") <= 0.05
              ) {
                continue;
              }
              const rect = el.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0 && rect.right > clientWidth + 1) {
                overflowCount += 1;
              }
            }
          }

          return {
            bodyText: body?.innerText ?? "",
            overflowElements: overflowCount,
          };
        });
        return {
          url: currentUrl,
          title: currentTitle,
          bodyText: metrics.bodyText,
          overflowElements: metrics.overflowElements,
        };
      },
      {
        url: page.url(),
        title: "",
        bodyText: "",
        overflowElements: 0,
      }
    );

    const botGate = detectBotGate(title, bodyText);
    const consoleErrors = this.consoleErrors.splice(0);
    const networkErrors = this.networkErrors.splice(0);

    return {
      url,
      title,
      loadTimeMs,
      consoleErrors,
      networkErrors,
      overflowElements,
      deadClickDetected,
      botGateDetected: botGate.detected,
      botGateReason: botGate.reason,
    };
  }

  private async captureScreenshotBase64(page: Page): Promise<string> {
    const buffer = await safePageOp(
      page,
      () => page.screenshot({ type: "jpeg", quality: 72 }),
      Buffer.alloc(0)
    );
    return buffer.length > 0 ? buffer.toString("base64") : "";
  }
}
