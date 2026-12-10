import { APP_CONFIG } from "@/lib/config";
import type {
  ConcordiaPersona,
  GameMasterTelemetry,
  MemoryEntry,
} from "@/lib/types";
import type { AssociativeMemoryBank } from "@/lib/concordia/memory";

const TELEMETRY_PENALTIES = {
  deadClick: 15,
  networkError: 15,
  consoleError: 10,
  overflow: 10,
} as const;

const CONFIDENCE_FRUSTRATION_RATIO = 0.5;

export interface AffectState {
  frustration: number;
  confidence: number;
}

export interface AffectUpdateResult extends AffectState {
  abandoned: boolean;
  abandonReason?: string;
}

export interface PreActContext {
  promptText: string;
  retrievedMemories: MemoryEntry[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function formatIdentityComponent(persona: ConcordiaPersona): string {
  const deviceType = persona.deviceChaos.isMobile ? "mobile" : "desktop";
  const lines = [
    `[IDENTITY]`,
    `Name: ${persona.name} (Age ${persona.age})`,
    `Role: ${persona.role}`,
    `Backstory: ${persona.backstory}`,
    `Tech Literacy: ${persona.techLiteracy}`,
    `Patience Budget: ${persona.patienceBudget}/100`,
    `Device Profile: ${deviceType} ${persona.deviceChaos.viewportWidth}x${persona.deviceChaos.viewportHeight}, ${persona.deviceChaos.zoomPercent}% zoom, ${persona.deviceChaos.networkLatencyMs}ms network latency`,
    `Abandonment Triggers: ${persona.abandonmentTriggers.join("; ")}`,
  ];
  return lines.join("\n");
}

export function formatGoalComponent(
  persona: ConcordiaPersona,
  goalOverride?: string
): string {
  const effectiveGoal = goalOverride?.trim() || persona.goal;
  const lines = [
    `[GOAL]`,
    `Primary Objective: ${effectiveGoal}`,
    `Will abandon if: ${persona.abandonmentTriggers.join("; ")}`,
  ];
  return lines.join("\n");
}

export function formatPerceptionComponent(
  telemetry: GameMasterTelemetry
): string {
  const lines = [
    `[PERCEPTION]`,
    `URL: ${telemetry.url}`,
    `Page Title: ${telemetry.title || "(untitled)"}`,
    `Load Time: ${telemetry.loadTimeMs}ms`,
    `Console Errors (${telemetry.consoleErrors.length}): ${
      telemetry.consoleErrors.length > 0
        ? telemetry.consoleErrors.slice(0, 3).join(" | ")
        : "none"
    }`,
    `Network Errors (${telemetry.networkErrors.length}): ${
      telemetry.networkErrors.length > 0
        ? telemetry.networkErrors
            .slice(0, 3)
            .map((e) => `${e.method} ${e.url} -> ${e.status}`)
            .join(" | ")
        : "none"
    }`,
    `Overflow Elements: ${telemetry.overflowElements}`,
    `Dead Click Detected: ${telemetry.deadClickDetected ? "yes" : "no"}`,
    `Bot Gate Detected: ${
      telemetry.botGateDetected
        ? `yes (${telemetry.botGateReason ?? "unspecified"})`
        : "no"
    }`,
  ];

  const failureAlerts: string[] = [];
  if (telemetry.networkErrors.length > 0) {
    const netSummary = telemetry.networkErrors
      .slice(0, 3)
      .map((e) => `${e.method} ${e.url} (HTTP ${e.status})`)
      .join(", ");
    failureAlerts.push(`Failed backend requests: ${netSummary}`);
  }
  if (telemetry.consoleErrors.length > 0) {
    failureAlerts.push(
      `Uncaught runtime/console errors: ${telemetry.consoleErrors.slice(0, 2).join(" | ")}`
    );
  }
  if (telemetry.deadClickDetected) {
    failureAlerts.push("Previous click produced zero DOM or navigation response (dead click)");
  }

  if (failureAlerts.length > 0) {
    lines.push(
      "",
      "[ACTION FAILURE SIGNALS]",
      ...failureAlerts.map((a) => `- ALERT: ${a}`),
      "Your last action triggered broken behavior or a silent failure. Express genuine frustration in character, raise frustration_delta (+20 to +35), and report a ux_issue."
    );
  }

  return lines.join("\n");
}

/**
 * Produces an in-character single-sentence farewell spoken aloud when a persona
 * hits the abandonment frustration threshold or runs out of steps mid-flow.
 */
export function buildAbandonmentMonologue(
  persona: ConcordiaPersona,
  telemetry: GameMasterTelemetry,
  reason: string
): string {
  const firstName = persona.name.split(" ")[0] || persona.name;
  if (telemetry.networkErrors.length > 0) {
    const err = telemetry.networkErrors[0];
    return `Forget it, this page threw an HTTP ${err.status} error and wasted enough of my time - I am done here.`;
  }
  if (telemetry.consoleErrors.length > 0) {
    return `This site is throwing broken JavaScript errors instead of working properly, so I am giving up right now.`;
  }
  if (telemetry.deadClickDetected) {
    return `I keep clicking and nothing responds at all, so I am abandoning this broken site.`;
  }
  if (telemetry.overflowElements > 0) {
    return `The layout is overlapping and broken on my screen and I have run out of patience, so I am leaving.`;
  }
  if (reason.toLowerCase().includes("max steps")) {
    return `I have spent way too many steps trying to finish this as ${firstName}, so I am walking away.`;
  }
  return `This experience is way too frustrating and unclear, so I am giving up and leaving the site.`;
}

export function updateAffectState(
  current: AffectState,
  persona: ConcordiaPersona,
  llmFrustrationDelta: number,
  telemetry: GameMasterTelemetry
): AffectUpdateResult {
  let telemetryPenalty = 0;
  const activeSignals: string[] = [];

  if (telemetry.deadClickDetected) {
    telemetryPenalty += TELEMETRY_PENALTIES.deadClick;
    activeSignals.push("dead click");
  }
  if (telemetry.networkErrors.length > 0) {
    telemetryPenalty += TELEMETRY_PENALTIES.networkError;
    activeSignals.push(`${telemetry.networkErrors.length} network error(s)`);
  }
  if (telemetry.consoleErrors.length > 0) {
    telemetryPenalty += TELEMETRY_PENALTIES.consoleError;
    activeSignals.push(`${telemetry.consoleErrors.length} console error(s)`);
  }
  if (telemetry.overflowElements > 0) {
    telemetryPenalty += TELEMETRY_PENALTIES.overflow;
    activeSignals.push(`${telemetry.overflowElements} overflow element(s)`);
  }

  const safeLlmDelta = Number.isFinite(llmFrustrationDelta) ? llmFrustrationDelta : 0;
  const rawDelta = safeLlmDelta + telemetryPenalty;
  const patienceMultiplier = 1 + (100 - persona.patienceBudget) / 100;
  const scaledDelta =
    rawDelta > 0
      ? Math.round(rawDelta * patienceMultiplier)
      : Math.round(rawDelta);

  const nextFrustration = clamp(current.frustration + scaledDelta, 0, 100);
  const confidenceDelta =
    scaledDelta > 0
      ? -Math.round(scaledDelta * CONFIDENCE_FRUSTRATION_RATIO)
      : Math.abs(scaledDelta);
  const nextConfidence = clamp(current.confidence + confidenceDelta, 0, 100);

  const abandoned =
    nextFrustration >= APP_CONFIG.abandonmentFrustrationThreshold;

  if (!abandoned) {
    return {
      frustration: nextFrustration,
      confidence: nextConfidence,
      abandoned: false,
    };
  }

  const signalSummary =
    activeSignals.length > 0
      ? ` triggered by ${activeSignals.join(", ")}`
      : "";
  const abandonReason = `${persona.name} abandoned at frustration ${nextFrustration}/${APP_CONFIG.abandonmentFrustrationThreshold}${signalSummary}.`;

  return {
    frustration: nextFrustration,
    confidence: nextConfidence,
    abandoned: true,
    abandonReason,
  };
}

function buildMemoryQuery(
  persona: ConcordiaPersona,
  telemetry: GameMasterTelemetry,
  goalOverride?: string
): string {
  const effectiveGoal = goalOverride?.trim() || persona.goal;
  const parts = [effectiveGoal, telemetry.url, telemetry.title];
  if (telemetry.deadClickDetected) {
    parts.push("dead_click");
  }
  if (telemetry.networkErrors.length > 0 || telemetry.consoleErrors.length > 0) {
    parts.push("error");
  }
  if (telemetry.overflowElements > 0) {
    parts.push("overflow");
  }
  return parts.filter(Boolean).join(" ");
}

function formatMemories(memories: MemoryEntry[]): string {
  if (memories.length === 0) {
    return "[MEMORIES]\nNo prior memories recorded yet.";
  }

  const lines = ["[MEMORIES]"];
  for (const memory of memories) {
    const tags = memory.tags.length > 0 ? ` [${memory.tags.join(", ")}]` : "";
    lines.push(
      `- Step ${memory.stepIndex} (salience ${memory.salience}/10)${tags}: ${memory.actionSummary} -> ${memory.outcome} (obs: ${memory.observation})`
    );
  }
  return lines.join("\n");
}

export function assemblePreActContext(
  persona: ConcordiaPersona,
  memoryBank: AssociativeMemoryBank,
  affect: AffectState,
  telemetry: GameMasterTelemetry,
  stepIndex: number,
  goalOverride?: string
): PreActContext {
  const queryText = buildMemoryQuery(persona, telemetry, goalOverride);
  const retrievedMemories = memoryBank.retrieve(queryText);

  const sections = [
    formatIdentityComponent(persona),
    formatGoalComponent(persona, goalOverride),
    `[AFFECT]\nStep: ${stepIndex}\nFrustration: ${affect.frustration}/100 (Abandon threshold: ${APP_CONFIG.abandonmentFrustrationThreshold})\nConfidence: ${affect.confidence}/100`,
    formatPerceptionComponent(telemetry),
    formatMemories(retrievedMemories),
  ];

  return {
    promptText: sections.join("\n\n"),
    retrievedMemories,
  };
}
