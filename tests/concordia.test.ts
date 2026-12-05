import { describe, expect, it } from "vitest";
import {
  ALLOWED_GEMINI_4_MODELS,
  APP_CONFIG,
  assertGemini4Model,
} from "@/lib/config";
import { AssociativeMemoryBank } from "@/lib/concordia/memory";
import {
  assemblePreActContext,
  buildAbandonmentMonologue,
  formatGoalComponent,
  formatIdentityComponent,
  formatPerceptionComponent,
  updateAffectState,
} from "@/lib/concordia/components";
import {
  PRESET_PERSONAS,
  applyDeviceModeToPersona,
  getPresetById,
} from "@/lib/concordia/presets";
import {
  ConcordiaPersonaSchema,
  type GameMasterTelemetry,
  type MemoryEntry,
} from "@/lib/types";

function makeMemory(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    stepIndex: 1,
    timestamp: "2026-12-05T03:00:00Z",
    observation: "Viewed landing page",
    actionSummary: "Scrolled down",
    outcome: "Saw pricing section",
    frustrationDelta: 0,
    salience: 5,
    tags: [],
    ...overrides,
  };
}

function makeTelemetry(
  overrides: Partial<GameMasterTelemetry> = {}
): GameMasterTelemetry {
  return {
    url: "https://example.com/checkout",
    title: "Checkout",
    loadTimeMs: 320,
    consoleErrors: [],
    networkErrors: [],
    overflowElements: 0,
    deadClickDetected: false,
    botGateDetected: false,
    ...overrides,
  };
}

describe("AssociativeMemoryBank", () => {
  it("ranks memories by salience when keyword overlap, tags, and recency are equal", () => {
    const bank = new AssociativeMemoryBank([
      makeMemory({
        stepIndex: 2,
        observation: "Clicked pricing tab",
        salience: 2,
      }),
      makeMemory({
        stepIndex: 2,
        observation: "Clicked pricing tab",
        salience: 9,
      }),
    ]);

    expect(bank.size()).toBeGreaterThan(0);
    const results = bank.retrieve("pricing tab", 2);
    expect(results.length).toBe(2);
    expect(results[0].salience).toBe(9);
    expect(results[1].salience).toBe(2);
  });

  it("ranks more recent memories higher via recency decay when other factors match", () => {
    const bank = new AssociativeMemoryBank([
      makeMemory({
        stepIndex: 1,
        observation: "Opened cart drawer",
        salience: 5,
      }),
      makeMemory({
        stepIndex: 8,
        observation: "Opened cart drawer",
        salience: 5,
      }),
    ]);

    expect(bank.size()).toBeGreaterThan(0);
    const results = bank.retrieve("cart drawer", 2);
    expect(results.length).toBe(2);
    expect(results[0].stepIndex).toBe(8);
    expect(results[1].stepIndex).toBe(1);
  });

  it("boosts memories with failure tags over neutral memories", () => {
    const bank = new AssociativeMemoryBank([
      makeMemory({
        stepIndex: 4,
        observation: "Clicked submit button on form",
        outcome: "Button hovered",
        salience: 5,
        tags: ["navigation"],
      }),
      makeMemory({
        stepIndex: 4,
        observation: "Clicked submit button on form",
        outcome: "No response from button",
        salience: 5,
        tags: ["dead_click", "frustration"],
      }),
    ]);

    expect(bank.size()).toBeGreaterThan(0);
    const results = bank.retrieve("submit button form", 2);
    expect(results.length).toBe(2);
    expect(results[0].tags).toContain("dead_click");
  });

  it("respects topK and returns empty array when bank is empty", () => {
    const emptyBank = new AssociativeMemoryBank();
    expect(emptyBank.retrieve("checkout")).toEqual([]);

    const bank = new AssociativeMemoryBank();
    for (let i = 1; i <= 6; i += 1) {
      bank.add(makeMemory({ stepIndex: i, observation: `Step ${i} checkout` }));
    }
    expect(bank.size()).toBe(6);
    const top4 = bank.retrieve("checkout");
    expect(top4.length).toBe(4);
  });
});

describe("Concordia affect state & Game Master penalties", () => {
  it("applies deterministic Game Master penalties and scales inversely by patienceBudget", () => {
    const maya = getPresetById("maya-commuter");
    const priya = getPresetById("priya-revops");
    expect(maya).toBeDefined();
    expect(priya).toBeDefined();
    if (!maya || !priya) {
      return;
    }

    const telemetry = makeTelemetry({
      deadClickDetected: true, // +15
      networkErrors: [{ url: "https://example.com/api", status: 500, method: "POST" }], // +15
      consoleErrors: ["TypeError: undefined"], // +10
      overflowElements: 3, // +10
    });
    // Total deterministic penalty = 50, plus llmFrustrationDelta = 5 => rawDelta = 55
    // Maya patienceBudget = 35 -> multiplier 1.65 -> round(55 * 1.65) = 91
    // Priya patienceBudget = 60 -> multiplier 1.40 -> round(55 * 1.40) = 77
    const mayaNext = updateAffectState(
      { frustration: 0, confidence: 80 },
      maya,
      5,
      telemetry
    );
    const priyaNext = updateAffectState(
      { frustration: 0, confidence: 80 },
      priya,
      5,
      telemetry
    );

    expect(mayaNext.frustration).toBe(91);
    expect(priyaNext.frustration).toBe(77);
    expect(mayaNext.frustration).toBeGreaterThan(priyaNext.frustration);
    expect(mayaNext.abandoned).toBe(false);
    expect(priyaNext.abandoned).toBe(false);
  });

  it("accumulates frustration across steps and triggers abandonment at threshold >= 100", () => {
    const maya = getPresetById("maya-commuter");
    expect(maya).toBeDefined();
    if (!maya) {
      return;
    }

    const telemetry = makeTelemetry({
      deadClickDetected: true,
      overflowElements: 2,
    });
    // rawDelta = 15 + 10 + 10 = 35; scaled = round(35 * 1.65) = 58
    const step1 = updateAffectState(
      { frustration: 0, confidence: 80 },
      maya,
      10,
      telemetry
    );
    expect(step1.frustration).toBe(58);
    expect(step1.abandoned).toBe(false);

    const step2 = updateAffectState(
      { frustration: step1.frustration, confidence: step1.confidence },
      maya,
      10,
      telemetry
    );
    expect(step2.frustration).toBe(APP_CONFIG.abandonmentFrustrationThreshold);
    expect(step2.frustration).toBeGreaterThanOrEqual(100);
    expect(step2.abandoned).toBe(true);
    expect(step2.abandonReason).toBeTruthy();
    expect(step2.confidence).toBeGreaterThanOrEqual(0);
    expect(step2.confidence).toBeLessThanOrEqual(100);
  });

  it("clamps frustration and confidence to [0, 100] on relief deltas", () => {
    const arthur = getPresetById("arthur-retiree");
    expect(arthur).toBeDefined();
    if (!arthur) {
      return;
    }

    const result = updateAffectState(
      { frustration: 5, confidence: 95 },
      arthur,
      -20,
      makeTelemetry()
    );

    expect(result.frustration).toBe(0);
    expect(result.confidence).toBe(100);
    expect(result.abandoned).toBe(false);
  });
});

describe("Concordia component formatting and assemblePreActContext", () => {
  it("formats identity, goal, perception, and retrieves memories into promptText", () => {
    const sam = getPresetById("sam-bargain");
    expect(sam).toBeDefined();
    if (!sam) {
      return;
    }

    const bank = new AssociativeMemoryBank([
      makeMemory({
        stepIndex: 1,
        observation: "Promo code input was obscured on mobile",
        actionSummary: "Tapped promo field",
        outcome: "Field did not focus",
        salience: 8,
        tags: ["dead_click", "overflow"],
      }),
      makeMemory({
        stepIndex: 2,
        observation: "Pricing page loaded",
        actionSummary: "Scrolled to plans",
        outcome: "Found starter tier",
        salience: 4,
        tags: ["navigation"],
      }),
    ]);

    const telemetry = makeTelemetry({
      url: "https://shop.example.com/cart",
      title: "Your Cart",
      overflowElements: 2,
      deadClickDetected: true,
    });

    const identity = formatIdentityComponent(sam);
    const goal = formatGoalComponent(sam);
    const perception = formatPerceptionComponent(telemetry);
    expect(identity).toContain("Sam Rivera");
    expect(goal).toContain(sam.goal);
    expect(perception).toContain("Dead Click Detected: yes");

    const context = assemblePreActContext(
      sam,
      bank,
      { frustration: 42, confidence: 55 },
      telemetry,
      3
    );

    expect(context.retrievedMemories.length).toBeGreaterThan(0);
    expect(context.promptText).toContain("[IDENTITY]");
    expect(context.promptText).toContain("[GOAL]");
    expect(context.promptText).toContain("[AFFECT]");
    expect(context.promptText).toContain("[PERCEPTION]");
    expect(context.promptText).toContain("[MEMORIES]");
    expect(context.promptText).toContain("Frustration: 42/100");
    expect(context.promptText).toContain("Promo code input was obscured on mobile");
  });
});

describe("Preset personas", () => {
  it("exports 4 valid presets matching ConcordiaPersonaSchema", () => {
    expect(PRESET_PERSONAS.length).toBe(4);
    for (const preset of PRESET_PERSONAS) {
      const parsed = ConcordiaPersonaSchema.safeParse(preset);
      expect(parsed.success).toBe(true);
    }

    expect(getPresetById("maya-commuter")?.patienceBudget).toBe(35);
    expect(getPresetById("arthur-retiree")?.deviceChaos.zoomPercent).toBe(150);
    expect(getPresetById("priya-revops")?.techLiteracy).toBe("high");
    expect(getPresetById("sam-bargain")?.deviceChaos.isMobile).toBe(true);
    expect(getPresetById("non-existent-id")).toBeUndefined();
  });

  it("applies desktop, mobile, and persona deviceMode overrides cleanly", () => {
    const maya = getPresetById("maya-commuter");
    const arthur = getPresetById("arthur-retiree");
    expect(maya).toBeDefined();
    expect(arthur).toBeDefined();
    if (!maya || !arthur) {
      return;
    }

    const mayaDesktop = applyDeviceModeToPersona(maya, "desktop");
    expect(mayaDesktop.deviceChaos.isMobile).toBe(false);
    expect(mayaDesktop.deviceChaos.viewportWidth).toBe(1440);
    expect(mayaDesktop.deviceChaos.viewportHeight).toBe(900);
    expect(mayaDesktop.deviceChaos.networkLatencyMs).toBeLessThanOrEqual(150);

    const arthurMobile = applyDeviceModeToPersona(arthur, "mobile");
    expect(arthurMobile.deviceChaos.isMobile).toBe(true);
    expect(arthurMobile.deviceChaos.viewportWidth).toBe(390);
    expect(arthurMobile.deviceChaos.viewportHeight).toBe(844);
    expect(arthurMobile.deviceChaos.zoomPercent).toBe(150);

    const mayaPersona = applyDeviceModeToPersona(maya, "persona");
    expect(mayaPersona.deviceChaos).toEqual(maya.deviceChaos);
  });

  it("replaces preset goal with custom run goal override in assemblePreActContext", () => {
    const maya = getPresetById("maya-commuter");
    expect(maya).toBeDefined();
    if (!maya) {
      return;
    }

    const customGoal = "Search for Jensen Huang articles on Straits Times";
    const ctx = assemblePreActContext(
      maya,
      new AssociativeMemoryBank(),
      { frustration: 0, confidence: 100 },
      makeTelemetry({ url: "https://www.straitstimes.com/" }),
      1,
      customGoal
    );

    expect(ctx.promptText).toContain(`Primary Objective: ${customGoal}`);
    expect(ctx.promptText).not.toContain(maya.goal);
  });
});

describe("Gemini 4 model enforcement", () => {
  it("configures agentModel, fastModel, and ttsModel exclusively with Gemini 4 models", () => {
    const allowed: readonly string[] = ALLOWED_GEMINI_4_MODELS;
    expect(allowed).toContain(APP_CONFIG.agentModel);
    expect(allowed).toContain(APP_CONFIG.fastModel);
    expect(allowed).toContain(APP_CONFIG.ttsModel);
    expect(APP_CONFIG.ttsModel).toBe("gemini-4-live");
  });

  it("rejects non-Gemini-4 models such as 3.5 flash lite and 3.8 flash", () => {
    expect(() => assertGemini4Model("gemini-3.5-flash-lite", "GEMINI_FAST_MODEL")).toThrow(
      /only Gemini 4 models/
    );
    expect(() => assertGemini4Model("gemini-3.8-flash-lite-tts", "GEMINI_TTS_MODEL")).toThrow(
      /only Gemini 4 models/
    );
    expect(() => assertGemini4Model("gemini-3.8-flash-tts", "GEMINI_TTS_MODEL")).toThrow(
      /only Gemini 4 models/
    );
    expect(() => assertGemini4Model("gemini-2.5-flash", "GEMINI_AGENT_MODEL")).toThrow(
      /only Gemini 4 models/
    );
  });
});

describe("Failure salience & spoken abandonment", () => {
  it("formatPerceptionComponent highlights [ACTION FAILURE SIGNALS] when HTTP/console/dead-click bugs occur", () => {
    const telemetry = makeTelemetry({
      networkErrors: [
        { url: "http://localhost:3000/api/demo-store/coupon", status: 500, method: "POST" },
      ],
      consoleErrors: ["TypeError: Cannot read properties of undefined (reading 'discount')"],
    });
    const text = formatPerceptionComponent(telemetry);
    expect(text).toContain("[ACTION FAILURE SIGNALS]");
    expect(text).toContain("HTTP 500");
    expect(text).toContain("Cannot read properties of undefined");
  });

  it("buildAbandonmentMonologue generates an in-character single-sentence farewell referencing active failures", () => {
    const maya = getPresetById("maya-commuter")!;
    const telemetry = makeTelemetry({
      networkErrors: [
        { url: "http://localhost:3000/api/demo-store/coupon", status: 500, method: "POST" },
      ],
      consoleErrors: ["TypeError: boom"],
    });

    const monologue = buildAbandonmentMonologue(
      maya,
      telemetry,
      "Maya Lin abandoned at frustration 100/100."
    );
    expect(monologue.length).toBeGreaterThan(20);
    expect(monologue.endsWith(".") || monologue.endsWith("!")).toBe(true);
    expect(monologue.toLowerCase()).toMatch(/500|broken|error|giving up|done|waste/);
  });
});
