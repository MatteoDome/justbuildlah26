import { z } from "zod";

export const TechLiteracySchema = z.enum(["low", "medium", "high"]);
export type TechLiteracy = z.infer<typeof TechLiteracySchema>;

export const RunModeSchema = z.enum(["story", "fast"]);
export type RunMode = z.infer<typeof RunModeSchema>;

export const DeviceModeSchema = z.enum(["desktop", "mobile", "persona"]);
export type DeviceMode = z.infer<typeof DeviceModeSchema>;

export const DeviceChaosProfileSchema = z.object({
  viewportWidth: z.number().int().min(320).max(2560),
  viewportHeight: z.number().int().min(480).max(1600),
  networkLatencyMs: z.number().int().min(0).max(5000),
  zoomPercent: z.number().int().min(50).max(250),
  isMobile: z.boolean(),
});
export type DeviceChaosProfile = z.infer<typeof DeviceChaosProfileSchema>;

export const VoiceProfileSchema = z.object({
  voiceId: z.string().nullable().default(null),
  voiceDescription: z.string().min(5),
  gender: z.enum(["female", "male", "neutral"]),
  languageCode: z.string().default("en-US"),
  baselineStyle: z.string().min(2),
});
export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export const SAFE_PERSONA_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export const RESERVED_OBJECT_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
]);

export function isSafePersonaId(id: string): boolean {
  return SAFE_PERSONA_ID_REGEX.test(id) && !RESERVED_OBJECT_KEYS.has(id);
}

export const ConcordiaPersonaSchema = z.object({
  id: z
    .string()
    .trim()
    .refine(
      (val) => isSafePersonaId(val),
      "Persona ID must be 1-64 alphanumeric/._- characters starting with a letter or digit and not a reserved key."
    ),
  name: z.string().min(1),
  age: z.number().int().min(16).max(100),
  role: z.string().min(1),
  backstory: z.string().min(5),
  techLiteracy: TechLiteracySchema,
  patienceBudget: z.number().int().min(10).max(100),
  goal: z.string().min(3),
  abandonmentTriggers: z.array(z.string()).min(1),
  deviceChaos: DeviceChaosProfileSchema,
  voice: VoiceProfileSchema,
});
export type ConcordiaPersona = z.infer<typeof ConcordiaPersonaSchema>;

export interface MemoryEntry {
  stepIndex: number;
  timestamp: string;
  observation: string;
  actionSummary: string;
  outcome: string;
  frustrationDelta: number;
  salience: number;
  tags: string[];
}

export interface NetworkErrorRecord {
  url: string;
  status: number;
  method: string;
}

export interface CoreWebVitals {
  ttfbMs: number;
  lcpMs?: number;
  cls?: number;
}

export interface AccessibilityIssue {
  code: "missing_alt" | "unlabeled_button" | "unlabeled_input" | "missing_lang" | "low_contrast";
  count: number;
  sample: string;
}

export interface AccessibilityTelemetry {
  missingAltCount: number;
  unlabeledButtonsCount: number;
  unlabeledInputsCount: number;
  issues: AccessibilityIssue[];
}

export interface GameMasterTelemetry {
  url: string;
  title: string;
  loadTimeMs: number;
  consoleErrors: string[];
  networkErrors: NetworkErrorRecord[];
  overflowElements: number;
  deadClickDetected: boolean;
  botGateDetected: boolean;
  botGateReason?: string;
  webVitals?: CoreWebVitals;
  accessibility?: AccessibilityTelemetry;
}

export interface TargetSiteCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  url?: string;
}

export interface TargetSiteConfig {
  headers?: Record<string, string>;
  cookies?: TargetSiteCookie[];
  testCredentials?: {
    email?: string;
    password?: string;
    notes?: string;
  };
  domainLock?: boolean;
  blockDestructiveSubmits?: boolean;
}

export interface RedactedTargetSiteConfig {
  headerKeys: string[];
  cookieNames: string[];
  hasTestCredentials: boolean;
  domainLock: boolean;
  blockDestructiveSubmits: boolean;
}

export interface PersonaActionTrace {
  name: string;
  x?: number;
  y?: number;
  denormX?: number;
  denormY?: number;
  text?: string;
  url?: string;
  direction?: string;
  intent: string;
}

export interface ConcordiaComponentSnapshot {
  selfPerception: string;
  situationPerception: string;
  retrievedMemories: MemoryEntry[];
  frustration: number;
  confidence: number;
}

export interface VoiceoverPayload {
  monologue: string;
  style: string;
  audioBase64: string | null;
  mimeType: string;
  audioPending?: boolean;
  audioStreaming?: boolean;
  fallbackReason?: string;
}

export interface UxIssueReport {
  severity: "low" | "medium" | "high" | "critical";
  category: "usability" | "accessibility" | "functional" | "performance" | "dark_pattern";
  summary: string;
}

export interface StepTrace {
  stepIndex: number;
  timestamp: string;
  screenshotBase64: string;
  screenshotMimeType?: string;
  action: PersonaActionTrace;
  fullChainOfThought: string;
  components: ConcordiaComponentSnapshot;
  voiceover: VoiceoverPayload;
  telemetry: GameMasterTelemetry;
  uxIssue: UxIssueReport | null;
}

export type PersonaRunStatus =
  | "pending"
  | "running"
  | "completed"
  | "abandoned"
  | "blocked_by_bot_gate"
  | "error";

export interface PersonaVideoMetadata {
  filePath: string;
  fileName: string;
  mimeType: "video/mp4" | "video/webm";
  sizeBytes: number;
  rawDurationMs?: number;
  trimmedDurationMs?: number;
}

export interface PersonaRunState {
  personaId: string;
  personaName: string;
  status: PersonaRunStatus;
  startedAt?: string;
  endedAt?: string;
  peakFrustration: number;
  finalFrustration: number;
  finalConfidence: number;
  outcomeReason: string;
  steps: StepTrace[];
  memories: MemoryEntry[];
  uxIssues: UxIssueReport[];
  video?: PersonaVideoMetadata | null;
  initialScreenshotBase64?: string;
  initialTelemetry?: GameMasterTelemetry;
}

export interface SynthesizedIssue {
  id: string;
  signature?: string;
  title: string;
  severity: "low" | "medium" | "high" | "critical";
  category: "usability" | "accessibility" | "functional" | "performance" | "dark_pattern";
  affectedPersonas: string[];
  affectedPersonaNames: string[];
  occurrenceCount: number;
  firstSeenStep: number;
  url: string;
  evidence: string;
  recommendedFix: string;
}

export interface ExecutiveSynthesis {
  overallScore: number;
  completionRate: number;
  avgPeakFrustration: number;
  totalObjectiveBugs: number;
  narrativeSummary: string;
  topRecommendation: string;
  issues: SynthesizedIssue[];
  generatedAt: string;
}

export interface StressTestRun {
  runId: string;
  ownerUserId?: string | null;
  suiteId?: string | null;
  targetUrl: string;
  goal: string;
  mode: RunMode;
  deviceMode?: DeviceMode;
  maxSteps: number;
  status: "running" | "completed" | "stopped" | "error";
  isShowcase?: boolean;
  shareToken?: string | null;
  targetConfig?: RedactedTargetSiteConfig | null;
  synthesis?: ExecutiveSynthesis | null;
  createdAt: string;
  completedAt?: string;
  personas: ConcordiaPersona[];
  personaRuns: Record<string, PersonaRunState>;
}

export interface RunSummary {
  runId: string;
  ownerUserId: string | null;
  suiteId: string | null;
  targetUrl: string;
  goal: string;
  mode: RunMode;
  maxSteps: number;
  status: StressTestRun["status"];
  isShowcase: boolean;
  shareToken: string | null;
  personaCount: number;
  completedCount: number;
  abandonedCount: number;
  peakFrustration: number;
  overallScore: number | null;
  totalIssues: number;
  createdAt: string;
  completedAt?: string;
}

export interface TestSuite {
  id: string;
  ownerUserId: string;
  name: string;
  targetUrl: string;
  goal: string;
  mode: RunMode;
  deviceMode: DeviceMode;
  maxSteps: number;
  personaIds: string[];
  targetConfig?: TargetSiteConfig | null;
  lastRunId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RunDiffReport {
  baseRunId: string;
  targetRunId: string;
  baseCreatedAt: string;
  targetCreatedAt: string;
  completionRateDelta: number;
  avgPeakFrustrationDelta: number;
  overallScoreDelta: number;
  resolvedIssues: SynthesizedIssue[];
  newIssues: SynthesizedIssue[];
  persistentIssues: SynthesizedIssue[];
  personaShifts: Array<{
    personaId: string;
    personaName: string;
    baseStatus: PersonaRunStatus | "missing";
    targetStatus: PersonaRunStatus | "missing";
    frustrationDelta: number;
    stepsDelta: number;
  }>;
}

export interface DebriefRecord {
  id: string;
  runId: string;
  personaId: string;
  question: string;
  answer: string;
  speechStyle: string;
  audioDataUrl?: string | null;
  audioAssetPath?: string | null;
  source: "live" | "fallback" | "showcase";
  createdAt: string;
}

export type RunStreamEvent =
  | { type: "run_snapshot"; run: StressTestRun }
  | {
      type: "persona_status";
      personaId: string;
      status: PersonaRunStatus;
      outcomeReason?: string;
      video?: PersonaVideoMetadata | null;
    }
  | {
      type: "persona_ready";
      personaId: string;
      screenshotBase64: string;
      telemetry: GameMasterTelemetry;
    }
  | { type: "step"; personaId: string; step: StepTrace }
  | {
      type: "step_audio_chunk";
      personaId: string;
      stepIndex: number;
      pcmBase64: string;
      sampleRate: number;
    }
  | { type: "step_audio"; personaId: string; stepIndex: number; voiceover: VoiceoverPayload }
  | { type: "mode_changed"; mode: RunMode }
  | { type: "run_complete"; run: StressTestRun };
