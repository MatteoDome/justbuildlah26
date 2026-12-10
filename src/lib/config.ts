export const ALLOWED_GEMINI_4_MODELS = [
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-4-live",
  "gemini-4-live-translate",
] as const;

export type Gemini4Model = (typeof ALLOWED_GEMINI_4_MODELS)[number];

const ALLOWED_GEMINI_4_SET: ReadonlySet<string> = new Set(ALLOWED_GEMINI_4_MODELS);

/**
 * Enforces that only Gemini 4 models are used across the application.
 * Throws if an environment override specifies a non-Gemini-4 model.
 */
export function assertGemini4Model(modelName: string, settingName: string): Gemini4Model {
  const normalized = modelName.trim();
  if (!ALLOWED_GEMINI_4_SET.has(normalized)) {
    throw new Error(
      `Invalid ${settingName} "${modelName}": only Gemini 4 models (${ALLOWED_GEMINI_4_MODELS.join(", ")}) are permitted.`
    );
  }
  return normalized as Gemini4Model;
}

export const APP_CONFIG = {
  agentModel: assertGemini4Model(
    process.env.GEMINI_AGENT_MODEL || "gemini-4-hydrogen",
    "GEMINI_AGENT_MODEL"
  ),
  fastModel: assertGemini4Model(
    process.env.GEMINI_FAST_MODEL || "gemini-4-hydrogen",
    "GEMINI_FAST_MODEL"
  ),
  ttsModel: assertGemini4Model(
    process.env.GEMINI_TTS_MODEL || "gemini-4-live",
    "GEMINI_TTS_MODEL"
  ),
  defaultMaxSteps: Number(process.env.DEFAULT_MAX_STEPS || 12),
  storyModeAckTimeoutMs: Number(process.env.STORY_MODE_ACK_TIMEOUT_MS || 8000),
  abandonmentFrustrationThreshold: Number(process.env.ABANDONMENT_FRUSTRATION_THRESHOLD || 100),
  dataDir: process.env.PERSONAPULSE_DATA_DIR || ".data",
  screenshotResolution: (process.env.GEMINI_SCREENSHOT_RESOLUTION || "medium") as
    | "low"
    | "medium"
    | "high",
  serviceTier: (process.env.GEMINI_SERVICE_TIER || undefined) as
    | "priority"
    | "standard"
    | "flex"
    | undefined,
  enablePromptInjectionDetection: process.env.GEMINI_PROMPT_INJECTION_DETECTION !== "false",
  allowPrivateNetworkTargets: process.env.ALLOW_PRIVATE_NETWORK_TARGETS === "true",
  trustProxyHeaders: process.env.TRUST_PROXY_HEADERS === "true",
  apiToken: process.env.PERSONAPULSE_API_TOKEN?.trim() || "",
  appBaseUrl:
    process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || "3000"}`,
  assetTtlDays: Number(process.env.ASSET_TTL_DAYS || 14),
  maxConcurrentRuns: Number(process.env.MAX_CONCURRENT_RUNS || 4),
} as const;
