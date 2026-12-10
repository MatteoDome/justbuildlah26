import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { GoogleGenAI } from "@google/genai";
import { buildDeterministicSynthesis } from "@/lib/analysis/synthesis";
import { APP_CONFIG } from "@/lib/config";
import { PlaywrightGameMaster, denormalizeCoord } from "@/lib/browser/gameMaster";
import { getVideosBaseDir } from "@/lib/browser/videoProcessor";
import { sanitizePathSegment } from "@/lib/storage/assetStore";
import {
  assemblePreActContext,
  buildAbandonmentMonologue,
  updateAffectState,
  type AffectState,
} from "@/lib/concordia/components";
import { AssociativeMemoryBank } from "@/lib/concordia/memory";
import { createGeminiClient } from "@/lib/gemini/client";
import {
  createPersonaVoiceSession,
  ensurePersonaVoice,
  type PersonaVoiceSession,
} from "@/lib/gemini/voices";
import {
  clearRunEvents,
  emitRunEvent,
  getLiveRunMode,
  getRunAbortSignal,
  getRunTargetConfig,
  isRunDeleted,
  markRunActive,
  markRunInactive,
  saveRun,
  saveRunAsync,
  waitForStepAck,
} from "@/lib/store/runStore";
import type {
  ConcordiaPersona,
  GameMasterTelemetry,
  PersonaActionTrace,
  PersonaRunState,
  StepTrace,
  StressTestRun,
  TargetSiteConfig,
  UxIssueReport,
} from "@/lib/types";

export interface ExtractedFunctionCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ExtractedInteractionData {
  thoughtSummaries: string[];
  functionCalls: ExtractedFunctionCall[];
  modelText: string;
}

const REPORT_STEP_TOOL_NAME = "report_persona_step";

const REPORT_PERSONA_STEP_TOOL = {
  type: "function" as const,
  name: REPORT_STEP_TOOL_NAME,
  description:
    "Report your in-character reaction, frustration delta, 1-sentence voiceover monologue, and any UX issue observed on this step, or declare goal completion or abandonment.",
  parameters: {
    type: "object",
    properties: {
      self_perception: {
        type: "string",
        description: "First-person internal feeling right now (<= 15 words).",
      },
      situation_perception: {
        type: "string",
        description: "What you see and how it affects your goal (<= 15 words).",
      },
      frustration_delta: {
        type: "number",
        description: "Change in frustration (-20 to +40).",
      },
      voiceover_monologue: {
        type: "string",
        description:
          "Exactly one short first-person sentence spoken aloud in character.",
      },
      voice_style: {
        type: "string",
        description: "Vocal delivery style (e.g. impatient, confused, relieved).",
      },
      ux_issue: {
        type: "object",
        nullable: true,
        properties: {
          severity: {
            type: "string",
            enum: ["low", "medium", "high", "critical"],
          },
          category: {
            type: "string",
            enum: [
              "usability",
              "accessibility",
              "functional",
              "performance",
              "dark_pattern",
            ],
          },
          summary: { type: "string" },
        },
        required: ["severity", "category", "summary"],
      },
      goal_status: {
        type: "string",
        enum: ["in_progress", "completed", "abandoned"],
      },
      outcome_reason: { type: "string" },
      salience: { type: "number", description: "Memory salience 1-10." },
      tags: { type: "array", items: { type: "string" } },
    },
    required: [
      "self_perception",
      "situation_perception",
      "frustration_delta",
      "voiceover_monologue",
      "goal_status",
    ],
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractTextBlocks(blocks: unknown): string[] {
  if (!Array.isArray(blocks)) {
    return [];
  }
  const texts: string[] = [];
  for (const block of blocks) {
    if (!isRecord(block)) {
      continue;
    }
    if (typeof block.text === "string" && block.text.trim().length > 0) {
      texts.push(block.text.trim());
    }
  }
  return texts;
}

export function extractInteractionData(
  interaction: unknown
): ExtractedInteractionData {
  const thoughtSummaries: string[] = [];
  const functionCalls: ExtractedFunctionCall[] = [];
  const textParts: string[] = [];

  if (!isRecord(interaction)) {
    return { thoughtSummaries, functionCalls, modelText: "" };
  }

  const candidateArrays: unknown[] = [];
  if (Array.isArray(interaction.steps)) {
    candidateArrays.push(interaction.steps);
  }
  if (Array.isArray(interaction.outputs)) {
    candidateArrays.push(interaction.outputs);
  }

  for (const list of candidateArrays) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list) {
      if (!isRecord(item)) {
        continue;
      }

      if (item.type === "thought") {
        if (typeof item.summary === "string" && item.summary.trim().length > 0) {
          thoughtSummaries.push(item.summary.trim());
        } else if (Array.isArray(item.summary)) {
          thoughtSummaries.push(...extractTextBlocks(item.summary));
        } else if (typeof item.text === "string" && item.text.trim().length > 0) {
          thoughtSummaries.push(item.text.trim());
        }
      } else if (item.type === "function_call") {
        const name = typeof item.name === "string" ? item.name : "";
        if (!name) {
          continue;
        }
        const id = typeof item.id === "string" ? item.id : "";
        const args = isRecord(item.arguments) ? item.arguments : {};
        functionCalls.push({ id, name, arguments: args });
      } else if (item.type === "model_output") {
        textParts.push(...extractTextBlocks(item.content));
      } else if (item.type === "text") {
        if (typeof item.text === "string" && item.text.trim().length > 0) {
          textParts.push(item.text.trim());
        }
      }
    }
  }

  if (
    textParts.length === 0 &&
    typeof interaction.output_text === "string" &&
    interaction.output_text.trim().length > 0
  ) {
    textParts.push(interaction.output_text.trim());
  }

  return {
    thoughtSummaries,
    functionCalls,
    modelText: textParts.join("\n").trim(),
  };
}

function buildSystemInstruction(
  persona: ConcordiaPersona,
  targetUrl: string,
  goal: string,
  targetConfig?: TargetSiteConfig | null
): string {
  const effectiveGoal = goal.trim() || persona.goal;
  const creds = targetConfig?.testCredentials;
  const credentialLines: string[] = [];
  if (creds?.email || creds?.password || creds?.notes) {
    credentialLines.push("Staging test credentials (use ONLY if the page asks you to sign in):");
    if (creds.email) credentialLines.push(`- Email/Username: ${creds.email}`);
    if (creds.password) credentialLines.push(`- Password: ${creds.password}`);
    if (creds.notes) credentialLines.push(`- Notes: ${creds.notes}`);
  }
  const guardrailLine =
    targetConfig?.blockDestructiveSubmits !== false
      ? "5. Safety guardrail: never submit irreversible live financial charges, delete accounts, or alter production data unless on a test/staging checkout flow clearly matching your goal."
      : "";

  return [
    `You are roleplaying as ${persona.name}, a ${persona.age}-year-old ${persona.role}.`,
    `Backstory: ${persona.backstory}`,
    `Tech literacy: ${persona.techLiteracy}. Patience budget: ${persona.patienceBudget}/100.`,
    `Target site: ${targetUrl}`,
    `Primary Objective: ${effectiveGoal}`,
    `Abandonment triggers: ${persona.abandonmentTriggers.join("; ")}.`,
    ...credentialLines,
    `On every turn:`,
    `1. Call "${REPORT_STEP_TOOL_NAME}" with your honest first-person perception, frustration_delta, a 1-sentence voiceover_monologue in character, any ux_issue spotted, and goal_status ("in_progress", "completed", or "abandoned").`,
    `2. If goal_status is "in_progress", also call one browser computer_use action (click, type, scroll, navigate, wait, press_key, etc.) to advance toward your goal.`,
    `3. Never fabricate success; if blocked by broken UI, errors, or dark patterns that exceed your patience, set goal_status to "abandoned".`,
    `4. When [ACTION FAILURE SIGNALS] reports network errors (4xx/5xx), console exceptions, dead clicks, or a promo/button that silently failed to change the page total, express authentic frustration in voiceover_monologue, raise frustration_delta (+20 to +35), and report a ux_issue.`,
    guardrailLine,
  ]
    .filter(Boolean)
    .join("\n");
}

function parseUxIssue(raw: unknown): UxIssueReport | null {
  if (!isRecord(raw)) {
    return null;
  }
  const severity = raw.severity;
  const category = raw.category;
  const summary = raw.summary;

  const validSeverities = new Set(["low", "medium", "high", "critical"]);
  const validCategories = new Set([
    "usability",
    "accessibility",
    "functional",
    "performance",
    "dark_pattern",
  ]);

  if (
    typeof severity === "string" &&
    validSeverities.has(severity) &&
    typeof category === "string" &&
    validCategories.has(category) &&
    typeof summary === "string" &&
    summary.trim().length > 0
  ) {
    return {
      severity: severity as UxIssueReport["severity"],
      category: category as UxIssueReport["category"],
      summary: summary.trim(),
    };
  }
  return null;
}

function toSingleSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "Let me see what happens next on this page.";
  }
  const match = cleaned.match(/^[^.!?]+[.!?]/);
  return match ? match[0].trim() : `${cleaned}.`;
}

function buildActionTrace(
  persona: ConcordiaPersona,
  browserCall: ExtractedFunctionCall | undefined,
  goalStatus: string,
  modelText: string
): PersonaActionTrace {
  if (!browserCall) {
    return {
      name: goalStatus === "in_progress" ? "wait" : goalStatus,
      intent: modelText || `Persona marked goal as ${goalStatus}`,
    };
  }

  const args = browserCall.arguments;
  const rawX = typeof args.x === "number" ? args.x : undefined;
  const rawY = typeof args.y === "number" ? args.y : undefined;

  return {
    name: browserCall.name,
    x: rawX,
    y: rawY,
    denormX:
      rawX !== undefined
        ? denormalizeCoord(rawX, persona.deviceChaos.viewportWidth)
        : undefined,
    denormY:
      rawY !== undefined
        ? denormalizeCoord(rawY, persona.deviceChaos.viewportHeight)
        : undefined,
    text: typeof args.text === "string" ? args.text : undefined,
    url: typeof args.url === "string" ? args.url : undefined,
    direction: typeof args.direction === "string" ? args.direction : undefined,
    intent:
      typeof args.intent === "string" && args.intent.trim().length > 0
        ? args.intent.trim()
        : `${browserCall.name} action`,
  };
}

export interface FunctionResultStepPayload {
  type: "function_result";
  call_id: string;
  name: string;
  result:
    | string
    | Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mime_type: string; resolution?: string }
      >;
}

function hasSafetyConfirmationRequired(
  browserCall: ExtractedFunctionCall | undefined
): boolean {
  if (!browserCall) {
    return false;
  }
  const safetyDecision = browserCall.arguments.safety_decision;
  return (
    isRecord(safetyDecision) &&
    safetyDecision.decision === "require_confirmation"
  );
}

export function shouldBlockDestructiveBrowserCall(
  browserCall: ExtractedFunctionCall | undefined,
  targetConfig?: TargetSiteConfig | null
): boolean {
  return (
    targetConfig?.blockDestructiveSubmits !== false &&
    hasSafetyConfirmationRequired(browserCall)
  );
}

export function buildTurnFunctionResults(params: {
  reportCall?: ExtractedFunctionCall;
  browserCall?: ExtractedFunctionCall;
  stepIndex: number;
  telemetry: GameMasterTelemetry;
  screenshotBase64: string;
  preActPrompt: string;
  allowSafetyAutoAck?: boolean;
}): FunctionResultStepPayload[] {
  const {
    reportCall,
    browserCall,
    stepIndex,
    telemetry,
    screenshotBase64,
    preActPrompt,
    allowSafetyAutoAck = true,
  } = params;

  const safetyRequired = hasSafetyConfirmationRequired(browserCall);
  const requiresSafetyAck = allowSafetyAutoAck && safetyRequired;
  const safetyBlocked = !allowSafetyAutoAck && safetyRequired;
  const observationPayload = {
    url: telemetry.url,
    title: telemetry.title,
    deadClickDetected: telemetry.deadClickDetected,
    overflowElements: telemetry.overflowElements,
    consoleErrors: telemetry.consoleErrors.length,
    networkErrors: telemetry.networkErrors.length,
    ...(requiresSafetyAck ? { safety_acknowledgement: true } : {}),
    ...(safetyBlocked
      ? {
          safety_acknowledgement: false,
          blocked_by_guardrail: true,
          reason: "Destructive action blocked by blockDestructiveSubmits guardrail.",
        }
      : {}),
    concordiaPreAct: preActPrompt,
  };

  const observationContent: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mime_type: string; resolution?: string }
  > = [
    { type: "text", text: JSON.stringify(observationPayload) },
    {
      type: "image",
      data: screenshotBase64,
      mime_type: "image/jpeg",
      resolution: APP_CONFIG.screenshotResolution,
    },
  ];

  const results: FunctionResultStepPayload[] = [];

  if (reportCall?.id) {
    results.push({
      type: "function_result",
      call_id: reportCall.id,
      name: reportCall.name,
      result: browserCall?.id
        ? JSON.stringify({ recorded: true, stepIndex })
        : observationContent,
    });
  }

  if (browserCall?.id) {
    results.push({
      type: "function_result",
      call_id: browserCall.id,
      name: browserCall.name,
      result: observationContent,
    });
  }

  return results;
}

class SafetyFilterBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyFilterBlockedError";
  }
}

/**
 * Extracts diagnostic status and response body details from `@google/genai`
 * errors so upstream HTTP 4xx/5xx failures surface actionable messages.
 */
export function formatGeminiApiError(err: unknown): string {
  if (!isRecord(err)) {
    return err instanceof Error ? err.message : String(err);
  }
  const status =
    typeof err.statusCode === "number" ? err.statusCode : undefined;
  const nestedError = isRecord(err.error) ? err.error : undefined;
  const nestedMessage =
    nestedError && typeof nestedError.message === "string"
      ? nestedError.message.trim()
      : "";
  const rawBody = typeof err.body === "string" ? err.body.trim() : "";

  let bodyDetail = "";
  if (rawBody) {
    try {
      const parsedBody = JSON.parse(rawBody) as unknown;
      if (
        isRecord(parsedBody) &&
        isRecord(parsedBody.error) &&
        typeof parsedBody.error.message === "string"
      ) {
        bodyDetail = parsedBody.error.message.trim();
      } else {
        bodyDetail = rawBody.slice(0, 400);
      }
    } catch {
      bodyDetail = rawBody.slice(0, 400);
    }
  }

  const baseMessage =
    nestedMessage ||
    bodyDetail ||
    (err instanceof Error
      ? err.message
      : typeof err.message === "string"
        ? err.message
        : String(err));

  if (status !== undefined && !baseMessage.startsWith(String(status))) {
    return `${status}: ${baseMessage}`;
  }
  return baseMessage;
}

function isHttp400Error(err: unknown): boolean {
  if (isRecord(err) && err.statusCode === 400) {
    return true;
  }
  const msg = formatGeminiApiError(err);
  return /^400\b/.test(msg);
}

function isSafetyFilterError(err: unknown): boolean {
  const message = formatGeminiApiError(err).toLowerCase();
  const isUnsupportedParam =
    message.includes("enable_prompt_injection_detection") ||
    message.includes("not supported") ||
    message.includes("unsupported") ||
    message.includes("invalid argument") ||
    message.includes("unknown");
  if (isUnsupportedParam) {
    return false;
  }
  return (
    message.includes("safety violation") ||
    message.includes("harmful content") ||
    message.includes("prompt injection") ||
    (message.includes("400") && message.includes("blocked"))
  );
}

function buildFullChainOfThought(params: {
  thoughtSummaries: string[];
  preActPrompt: string;
  selfPerception: string;
  situationPerception: string;
  decisionIntent: string;
}): string {
  const parts: string[] = [];

  if (params.thoughtSummaries.length > 0) {
    parts.push(`[MODEL THOUGHTS]\n${params.thoughtSummaries.join("\n")}`);
  } else {
    parts.push(
      `[MODEL THOUGHTS]\nSelf: ${params.selfPerception}\nSituation: ${params.situationPerception}`
    );
  }

  parts.push(`[CONCORDIA PRE-ACT]\n${params.preActPrompt}`);
  parts.push(`[DECISION INTENT]\n${params.decisionIntent}`);

  return parts.join("\n\n");
}

async function runSinglePersona(params: {
  run: StressTestRun;
  persona: ConcordiaPersona;
  ai: GoogleGenAI;
  targetConfig?: TargetSiteConfig | null;
  ssrfOptions?: { requestOrigin?: string; allowPrivate?: boolean };
}): Promise<void> {
  const { run, persona, ai, targetConfig, ssrfOptions } = params;
  if (!Object.prototype.hasOwnProperty.call(run.personaRuns, persona.id)) {
    throw new Error(`Persona ${persona.id} missing from run.personaRuns`);
  }
  const personaRun: PersonaRunState = run.personaRuns[persona.id];
  const abortSignal = getRunAbortSignal(run.runId);
  const gameMaster = new PlaywrightGameMaster();
  const memoryBank = new AssociativeMemoryBank();
  let affect: AffectState = { frustration: 0, confidence: 100 };
  let pendingAudioGate: Promise<void> = Promise.resolve();
  let voiceSession: PersonaVoiceSession | null = null;
  let teardownStarted = false;
  const stepTtsPromises: Array<Promise<unknown>> = [];
  let videoFinalized = false;

  const finalizePersonaVideoOnce = async () => {
    if (videoFinalized) {
      return;
    }
    videoFinalized = true;
    if (abortSignal?.aborted && voiceSession) {
      voiceSession.close();
      voiceSession = null;
    }
    await Promise.allSettled(stepTtsPromises);
    if (isRunDeleted(run.runId)) {
      await gameMaster.close();
      return;
    }
    personaRun.video = await gameMaster
      .finalizeVideoAndClose(run.runId, persona.id, personaRun.steps)
      .catch(() => null);
    if (isRunDeleted(run.runId)) {
      personaRun.video = null;
      const safeRunId = sanitizePathSegment(run.runId, "");
      if (safeRunId) {
        await fs
          .rm(path.join(getVideosBaseDir(), safeRunId), { recursive: true, force: true })
          .catch(() => undefined);
      }
    }
  };

  const finishPersonaRun = async (
    status: PersonaRunState["status"],
    reason: string
  ) => {
    await finalizePersonaVideoOnce();
    personaRun.status = status;
    personaRun.outcomeReason = reason;
    personaRun.endedAt = new Date().toISOString();
    emitRunEvent(run.runId, {
      type: "persona_status",
      personaId: persona.id,
      status,
      outcomeReason: personaRun.outcomeReason,
      video: personaRun.video,
    });
  };

  personaRun.status = "running";
  personaRun.startedAt = new Date().toISOString();
  emitRunEvent(run.runId, {
    type: "persona_status",
    personaId: persona.id,
    status: "running",
  });
  saveRunAsync(run);

  try {
    const [voiceSetup, initialObs] = await Promise.all([
      (async () => {
        const voiceId = await ensurePersonaVoice(ai, persona);
        const session = await createPersonaVoiceSession(ai, voiceId, persona);
        if (teardownStarted || abortSignal?.aborted) {
          session.close();
        } else {
          voiceSession = session;
        }
        return { voiceId, session };
      })(),
      (async () => {
        await gameMaster.launch(persona, {
          recordVideoRunId: run.runId,
          targetConfig,
          ssrfOptions: { enforceSsrf: true, ...ssrfOptions },
        });
        return gameMaster.navigateAndObserve(run.targetUrl);
      })(),
    ]);
    if (!teardownStarted && !abortSignal?.aborted) {
      voiceSession = voiceSetup.session;
    }
    let { screenshotBase64, telemetry } = initialObs;

    if (telemetry.botGateDetected) {
      await finishPersonaRun(
        "blocked_by_bot_gate",
        telemetry.botGateReason ?? "Blocked by anti-bot gate on initial load."
      );
      await saveRun(run);
      return;
    }

    if (screenshotBase64) {
      personaRun.initialScreenshotBase64 = screenshotBase64;
      personaRun.initialTelemetry = telemetry;
      emitRunEvent(run.runId, {
        type: "persona_ready",
        personaId: persona.id,
        screenshotBase64,
        telemetry,
      });
    }

    const effectiveGoal = run.goal.trim() || persona.goal;
    const systemInstruction = buildSystemInstruction(
      persona,
      run.targetUrl,
      effectiveGoal,
      targetConfig
    );
    let previousInteractionId: string | undefined;
    let promptInjectionEnabled = APP_CONFIG.enablePromptInjectionDetection;
    let lastTurnCalls: {
      reportCall?: ExtractedFunctionCall;
      browserCall?: ExtractedFunctionCall;
    } | null = null;

    for (let stepIndex = 1; stepIndex <= run.maxSteps; stepIndex += 1) {
      if (abortSignal?.aborted) {
        await finishPersonaRun("abandoned", "Run stopped by user.");
        break;
      }

      const preAct = assemblePreActContext(
        persona,
        memoryBank,
        affect,
        telemetry,
        stepIndex,
        effectiveGoal
      );

      const functionResults = lastTurnCalls
        ? buildTurnFunctionResults({
            reportCall: lastTurnCalls.reportCall,
            browserCall: lastTurnCalls.browserCall,
            stepIndex: stepIndex - 1,
            telemetry,
            screenshotBase64,
            preActPrompt: preAct.promptText,
            allowSafetyAutoAck: targetConfig?.blockDestructiveSubmits === false,
          })
        : [];

      const freshUserInput: Array<Record<string, unknown>> = [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text: `${preAct.promptText}\n\nInspect the current screenshot and execute your next step.`,
            },
            {
              type: "image",
              data: screenshotBase64,
              mime_type: "image/jpeg",
              resolution: APP_CONFIG.screenshotResolution,
            },
          ],
        },
      ];

      const inputItems: Array<Record<string, unknown>> =
        functionResults.length > 0
          ? (functionResults as unknown as Array<Record<string, unknown>>)
          : freshUserInput;

      const makeRequest = (
        input: Array<Record<string, unknown>>,
        prevId?: string,
        usePromptInjection = promptInjectionEnabled
      ): Record<string, unknown> => {
        const req: Record<string, unknown> = {
          model: APP_CONFIG.agentModel,
          input,
          tools: [
            {
              type: "computer_use",
              environment: "browser",
              enable_prompt_injection_detection: usePromptInjection,
            },
            REPORT_PERSONA_STEP_TOOL,
          ],
          system_instruction: systemInstruction,
          generation_config: {
            thinking_summaries: "auto",
            thinking_level: "low",
          },
        };
        if (APP_CONFIG.serviceTier) {
          req.service_tier = APP_CONFIG.serviceTier;
        }
        if (prevId) {
          req.previous_interaction_id = prevId;
        }
        return req;
      };

      const callInteractionsCreate = async (
        input: Array<Record<string, unknown>>,
        prevId?: string
      ): Promise<unknown> => {
        try {
          return await ai.interactions.create(
            makeRequest(input, prevId, promptInjectionEnabled) as unknown as Parameters<
              GoogleGenAI["interactions"]["create"]
            >[0]
          );
        } catch (err: unknown) {
          if (
            stepIndex === 1 &&
            promptInjectionEnabled &&
            !isSafetyFilterError(err) &&
            isHttp400Error(err)
          ) {
            console.warn(
              "[agentLoop] Interactions API 400 with enable_prompt_injection_detection=true; retrying with false:",
              formatGeminiApiError(err)
            );
            promptInjectionEnabled = false;
            return ai.interactions.create(
              makeRequest(input, prevId, false) as unknown as Parameters<
                GoogleGenAI["interactions"]["create"]
              >[0]
            );
          }
          throw err;
        }
      };

      let rawInteraction: unknown;
      try {
        rawInteraction = await callInteractionsCreate(inputItems, previousInteractionId);
      } catch (err: unknown) {
        if (!isSafetyFilterError(err)) {
          throw err;
        }
        if (previousInteractionId) {
          previousInteractionId = undefined;
          try {
            rawInteraction = await callInteractionsCreate(freshUserInput, undefined);
          } catch (retryErr: unknown) {
            if (isSafetyFilterError(retryErr)) {
              throw new SafetyFilterBlockedError(
                "Page content triggered model safety filter."
              );
            }
            throw retryErr;
          }
        } else {
          throw new SafetyFilterBlockedError(
            "Page content triggered model safety filter."
          );
        }
      }

      if (
        isRecord(rawInteraction) &&
        typeof rawInteraction.id === "string" &&
        rawInteraction.id.length > 0
      ) {
        previousInteractionId = rawInteraction.id;
      }

      if (abortSignal?.aborted) {
        await pendingAudioGate;
        await finishPersonaRun("abandoned", "Run stopped by user.");
        break;
      }

      const extracted = extractInteractionData(rawInteraction);
      const reportCall = extracted.functionCalls.find(
        (call) => call.name === REPORT_STEP_TOOL_NAME
      );
      const browserCall = extracted.functionCalls.find(
        (call) => call.name !== REPORT_STEP_TOOL_NAME
      );

      const reportArgs = reportCall?.arguments ?? {};
      const selfPerception =
        typeof reportArgs.self_perception === "string" &&
        reportArgs.self_perception.trim().length > 0
          ? reportArgs.self_perception.trim()
          : `Navigating ${telemetry.title || telemetry.url} as ${persona.name}.`;
      const situationPerception =
        typeof reportArgs.situation_perception === "string" &&
        reportArgs.situation_perception.trim().length > 0
          ? reportArgs.situation_perception.trim()
          : `On ${telemetry.url} (${telemetry.loadTimeMs}ms load).`;
      const rawFrustrationDelta =
        typeof reportArgs.frustration_delta === "number" &&
        Number.isFinite(reportArgs.frustration_delta)
          ? reportArgs.frustration_delta
          : 0;
      const llmFrustrationDelta = Math.max(-20, Math.min(40, rawFrustrationDelta));
      const goalStatus =
        typeof reportArgs.goal_status === "string"
          ? reportArgs.goal_status
          : "in_progress";
      const outcomeReason =
        typeof reportArgs.outcome_reason === "string" &&
        reportArgs.outcome_reason.trim().length > 0
          ? reportArgs.outcome_reason.trim()
          : "";
      let voiceStyle =
        typeof reportArgs.voice_style === "string" &&
        reportArgs.voice_style.trim().length > 0
          ? reportArgs.voice_style.trim()
          : persona.voice.baselineStyle;
      const rawMonologue =
        typeof reportArgs.voiceover_monologue === "string" &&
        reportArgs.voiceover_monologue.trim().length > 0
          ? reportArgs.voiceover_monologue
          : situationPerception;
      let voiceoverMonologue = toSingleSentence(rawMonologue);
      const safetyBlocked = shouldBlockDestructiveBrowserCall(browserCall, targetConfig);
      const rawUxIssue = parseUxIssue(reportArgs.ux_issue);
      const uxIssue: UxIssueReport | null =
        rawUxIssue ??
        (safetyBlocked && browserCall
          ? {
              severity: "high",
              category: "functional",
              summary: `Blocked potentially destructive submission (${browserCall.name}) requiring confirmation`,
            }
          : null);
      const salience =
        typeof reportArgs.salience === "number"
          ? Math.min(10, Math.max(1, Math.round(reportArgs.salience)))
          : uxIssue
            ? 8
            : 5;
      const tags = Array.isArray(reportArgs.tags)
        ? reportArgs.tags.filter((t): t is string => typeof t === "string")
        : [];

      const affectResult = updateAffectState(
        affect,
        persona,
        llmFrustrationDelta,
        telemetry
      );
      affect = {
        frustration: affectResult.frustration,
        confidence: affectResult.confidence,
      };

      const forcedAbandonment =
        goalStatus === "in_progress" &&
        (affectResult.abandoned || stepIndex === run.maxSteps);
      const effectiveGoalStatus = forcedAbandonment ? "abandoned" : goalStatus;
      const forcedReason =
        affectResult.abandonReason ||
        (stepIndex === run.maxSteps
          ? `Reached max steps (${run.maxSteps}) without completing goal.`
          : `${persona.name} abandoned the flow.`);

      let actionTrace = buildActionTrace(
        persona,
        browserCall,
        effectiveGoalStatus,
        extracted.modelText
      );

      if (safetyBlocked && !forcedAbandonment && browserCall) {
        actionTrace = {
          name: "blocked_destructive_action",
          intent: `Blocked destructive action (${browserCall.name}) requiring user confirmation (blockDestructiveSubmits enabled).`,
        };
      }

      if (forcedAbandonment) {
        voiceStyle = "frustrated and giving up";
        voiceoverMonologue = buildAbandonmentMonologue(
          persona,
          telemetry,
          forcedReason
        );
        actionTrace = {
          name: "abandoned",
          intent: outcomeReason || forcedReason,
        };
      }

      const fullChainOfThought = buildFullChainOfThought({
        thoughtSummaries: extracted.thoughtSummaries,
        preActPrompt: preAct.promptText,
        selfPerception,
        situationPerception,
        decisionIntent: actionTrace.intent,
      });

      const isTerminalGoal =
        effectiveGoalStatus === "completed" || effectiveGoalStatus === "abandoned";

      // Stream voiceover over the persona's warm Gemini 4 Live session and execute
      // the browser action concurrently so first PCM chunks arrive within ~550ms.
      let stepEmitted = false;
      let streamCompleted = false;
      const bufferedChunks: Array<{ pcmBase64: string; sampleRate: number }> = [];

      const activeVoiceSession = voiceSession;
      const ttsHandle = activeVoiceSession
        ? activeVoiceSession.speakStream(
            voiceoverMonologue,
            voiceStyle,
            (pcmBase64, sampleRate) => {
              if (!stepEmitted) {
                bufferedChunks.push({ pcmBase64, sampleRate });
              } else {
                emitRunEvent(run.runId, {
                  type: "step_audio_chunk",
                  personaId: persona.id,
                  stepIndex,
                  pcmBase64,
                  sampleRate,
                });
              }
            }
          )
        : {
            firstChunkReady: Promise.resolve(),
            completed: Promise.resolve({
              audioBase64: null,
              mimeType: "audio/wav",
              fallbackReason: "Voice session unavailable",
            }),
          };

      const ttsDonePromise = ttsHandle.completed.then((voiceoverResult) => {
        streamCompleted = true;
        return voiceoverResult;
      });
      stepTtsPromises.push(ttsDonePromise);

      const actionPromise: Promise<
        | {
            ok: true;
            value: Awaited<ReturnType<PlaywrightGameMaster["executeActionAndObserve"]>>;
          }
        | { ok: false; error: unknown }
      > | null =
        !isTerminalGoal && !abortSignal?.aborted && browserCall && !safetyBlocked
          ? gameMaster
              .executeActionAndObserve(
                browserCall.name,
                browserCall.arguments,
                stepIndex
              )
              .then(
                (value) => ({ ok: true as const, value }),
                (error: unknown) => ({ ok: false as const, error })
              )
          : null;

      const stepTrace: StepTrace = {
        stepIndex,
        timestamp: new Date().toISOString(),
        screenshotBase64,
        screenshotMimeType: "image/jpeg",
        action: actionTrace,
        fullChainOfThought,
        components: {
          selfPerception,
          situationPerception,
          retrievedMemories: preAct.retrievedMemories,
          frustration: affect.frustration,
          confidence: affect.confidence,
        },
        voiceover: {
          monologue: voiceoverMonologue,
          style: voiceStyle,
          audioBase64: null,
          mimeType: "audio/wav",
          audioPending: true,
        },
        telemetry,
        uxIssue,
      };

      const publishStepWithStreamingAudio = (streamingNow: boolean) => {
        stepTrace.voiceover = {
          monologue: voiceoverMonologue,
          style: voiceStyle,
          audioBase64: null,
          mimeType: "audio/wav",
          audioPending: false,
          audioStreaming: streamingNow,
        };

        delete personaRun.initialScreenshotBase64;
        delete personaRun.initialTelemetry;
        personaRun.steps.push(stepTrace);
        personaRun.peakFrustration = Math.max(
          personaRun.peakFrustration,
          affect.frustration
        );
        personaRun.finalFrustration = affect.frustration;
        personaRun.finalConfidence = affect.confidence;
        if (uxIssue) {
          personaRun.uxIssues.push(uxIssue);
        }

        stepEmitted = true;
        emitRunEvent(run.runId, {
          type: "step",
          personaId: persona.id,
          step: stepTrace,
        });
        for (const chunk of bufferedChunks.splice(0)) {
          emitRunEvent(run.runId, {
            type: "step_audio_chunk",
            personaId: persona.id,
            stepIndex,
            pcmBase64: chunk.pcmBase64,
            sampleRate: chunk.sampleRate,
          });
        }
        saveRunAsync(run);

        void ttsDonePromise.then((voiceoverResult) => {
          stepTrace.voiceover = {
            monologue: voiceoverMonologue,
            style: voiceStyle,
            audioBase64: voiceoverResult.audioBase64,
            mimeType: voiceoverResult.mimeType,
            audioPending: false,
            audioStreaming: false,
            fallbackReason: voiceoverResult.fallbackReason,
          };
          emitRunEvent(run.runId, {
            type: "step_audio",
            personaId: persona.id,
            stepIndex,
            voiceover: stepTrace.voiceover,
          });
          saveRunAsync(run);
        });
      };

      const isStoryMode = getLiveRunMode(run.runId) === "story";
      if (isStoryMode && !abortSignal?.aborted) {
        await Promise.all([pendingAudioGate, ttsHandle.firstChunkReady]);
        if (abortSignal?.aborted) {
          if (actionPromise) {
            await actionPromise;
          }
          await finishPersonaRun("abandoned", "Run stopped by user.");
          break;
        }

        const initialChunkAvailable = bufferedChunks.length > 0;
        publishStepWithStreamingAudio(initialChunkAvailable || !streamCompleted);

        pendingAudioGate =
          initialChunkAvailable || voiceoverMonologue.length > 0
            ? waitForStepAck(
                run.runId,
                persona.id,
                stepIndex,
                APP_CONFIG.storyModeAckTimeoutMs
              )
            : Promise.resolve();
      } else {
        await pendingAudioGate;
        publishStepWithStreamingAudio(bufferedChunks.length > 0 || !streamCompleted);
        pendingAudioGate = Promise.resolve();
      }

      if (isTerminalGoal) {
        gameMaster.recordTerminalStepWindow(stepIndex);
        await ttsDonePromise.catch(() => undefined);
        await pendingAudioGate;
        if (abortSignal?.aborted) {
          await finishPersonaRun("abandoned", "Run stopped by user.");
        } else if (effectiveGoalStatus === "completed") {
          await finishPersonaRun(
            "completed",
            outcomeReason || `${persona.name} completed the goal.`
          );
        } else {
          await finishPersonaRun(
            "abandoned",
            outcomeReason || forcedReason
          );
        }
        break;
      }

      let obsResult: Awaited<
        ReturnType<PlaywrightGameMaster["executeActionAndObserve"]>
      > | null = null;
      if (actionPromise) {
        const settledAction = await actionPromise;
        if (!settledAction.ok) {
          throw settledAction.error;
        }
        obsResult = settledAction.value;
      }
      if (!obsResult) {
        gameMaster.recordTerminalStepWindow(stepIndex);
      }

      let nextTelemetry: GameMasterTelemetry = telemetry;
      let actionOutcome = safetyBlocked
        ? "Blocked destructive action requiring confirmation; did not execute in browser."
        : "Observed page without browser action";

      if (obsResult) {
        screenshotBase64 = obsResult.screenshotBase64;
        nextTelemetry = obsResult.telemetry;
        telemetry = obsResult.telemetry;
        actionOutcome = `Navigated/updated to ${nextTelemetry.url} (deadClick=${nextTelemetry.deadClickDetected}, overflow=${nextTelemetry.overflowElements})`;
      }

      lastTurnCalls = { reportCall, browserCall };

      const memoryEntry = {
        stepIndex,
        timestamp: new Date().toISOString(),
        observation: situationPerception,
        actionSummary: `${actionTrace.name}: ${actionTrace.intent}`,
        outcome: actionOutcome,
        frustrationDelta: llmFrustrationDelta,
        salience,
        tags,
      };
      memoryBank.add(memoryEntry);
      personaRun.memories.push(memoryEntry);

      if (nextTelemetry.botGateDetected) {
        await pendingAudioGate;
        await finishPersonaRun(
          "blocked_by_bot_gate",
          nextTelemetry.botGateReason ?? "Blocked by anti-bot gate."
        );
        break;
      }
    }

    await pendingAudioGate.catch(() => undefined);

    if (personaRun.status === "running") {
      await finishPersonaRun(
        "abandoned",
        `Reached max steps (${run.maxSteps}) without completing goal.`
      );
    }
  } catch (err: unknown) {
    await pendingAudioGate.catch(() => undefined);
    if (err instanceof SafetyFilterBlockedError) {
      await finishPersonaRun("abandoned", err.message);
    } else {
      const formatted = formatGeminiApiError(err);
      console.error(`[agentLoop] Persona "${persona.id}" failed:`, formatted);
      await finishPersonaRun("error", formatted);
    }
  } finally {
    teardownStarted = true;
    await pendingAudioGate.catch(() => undefined);
    voiceSession?.close();
    voiceSession = null;
    await finalizePersonaVideoOnce();
    await gameMaster.close();
    await saveRun(run);
  }
}

export function startStressTestRun(params: {
  run: StressTestRun;
  apiKeyOverride?: string;
  targetConfig?: TargetSiteConfig | null;
  ssrfOptions?: { requestOrigin?: string; allowPrivate?: boolean };
}): void {
  const { run, apiKeyOverride, ssrfOptions } = params;
  const targetConfig = params.targetConfig ?? getRunTargetConfig(run.runId);
  markRunActive(run.runId);

  void (async () => {
    try {
      const ai = createGeminiClient(apiKeyOverride);
      const abortSignal = getRunAbortSignal(run.runId);

      emitRunEvent(run.runId, { type: "run_snapshot", run });
      await saveRun(run);

      if (getLiveRunMode(run.runId) === "story") {
        for (const persona of run.personas) {
          if (abortSignal?.aborted) {
            break;
          }
          await runSinglePersona({ run, persona, ai, targetConfig, ssrfOptions });
        }
      } else {
        await Promise.all(
          run.personas.map((persona) =>
            runSinglePersona({ run, persona, ai, targetConfig, ssrfOptions })
          )
        );
      }

      const personaStates = Object.values(run.personaRuns);
      const allPersonasErrored =
        personaStates.length > 0 && personaStates.every((p) => p.status === "error");
      run.status = abortSignal?.aborted
        ? "stopped"
        : allPersonasErrored
          ? "error"
          : "completed";
      run.completedAt = new Date().toISOString();
      run.synthesis = buildDeterministicSynthesis(run);

      await saveRun(run);
      emitRunEvent(run.runId, { type: "run_complete", run });
    } catch (err: unknown) {
      run.status = "error";
      run.completedAt = new Date().toISOString();
      const message = formatGeminiApiError(err);
      console.error(`[agentLoop] Run ${run.runId} failed fatally:`, message);
      for (const personaRun of Object.values(run.personaRuns)) {
        if (personaRun.status === "pending" || personaRun.status === "running") {
          personaRun.status = "error";
          personaRun.outcomeReason = message;
          personaRun.endedAt = run.completedAt;
        }
      }
      await saveRun(run).catch(() => undefined);
      emitRunEvent(run.runId, { type: "run_complete", run });
    } finally {
      markRunInactive(run.runId);
      clearRunEvents(run.runId);
    }
  })();
}
