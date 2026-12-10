import * as fs from "node:fs/promises";
import * as os from "node:os";
import { afterAll, describe, expect, it, vi } from "vitest";

const { isolatedDataDir } = vi.hoisted(() => {
  const osMod = process.getBuiltinModule("node:os") as typeof import("node:os");
  const pathMod = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = pathMod.join(
    osMod.tmpdir(),
    `personapulse-agentloop-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  process.env.PERSONAPULSE_DATA_DIR = dir;
  return { isolatedDataDir: dir };
});

import {
  denormalizeCoord,
  detectBotGate,
  isFirstPartyUrl,
  isRelevantConsoleError,
  resolveComputerUseParams,
} from "@/lib/browser/gameMaster";
import {
  buildTurnFunctionResults,
  extractInteractionData,
} from "@/lib/concordia/agentLoop";
import { PRESET_PERSONAS } from "@/lib/concordia/presets";
import { closeDb } from "@/lib/db/sqlite";
import {
  ackStep,
  createRunRecord,
  emitRunEvent,
  getLiveRunMode,
  getRun,
  getRunAbortSignal,
  saveRun,
  saveRunAsync,
  setRunMode,
  stopRun,
  subscribeToRun,
  waitForStepAck,
} from "@/lib/store/runStore";
import type { RunStreamEvent } from "@/lib/types";

const createdRunIds: string[] = [];

afterAll(async () => {
  closeDb();
  await fs.rm(isolatedDataDir, { recursive: true, force: true }).catch(() => undefined);
  void os;
});

describe("runStore Story-to-Fast gate unblocking", () => {
  it("immediately resolves all pending waitForStepAck promises when setRunMode switches to fast", async () => {
    const personas = PRESET_PERSONAS.slice(0, 2);
    const run = createRunRecord({
      targetUrl: "https://example.com",
      goal: "Complete checkout",
      mode: "story",
      maxSteps: 5,
      personas,
    });
    createdRunIds.push(run.runId);

    const events: RunStreamEvent[] = [];
    const { unsubscribe } = subscribeToRun(run.runId, (event) => {
      events.push(event);
    });

    let resolvedCount = 0;
    const ackPromises = personas.map((persona, idx) =>
      waitForStepAck(run.runId, persona.id, idx + 1, 10_000).then(() => {
        resolvedCount += 1;
      })
    );

    expect(ackPromises.length).toBeGreaterThan(0);
    expect(resolvedCount).toBe(0);
    expect(getLiveRunMode(run.runId)).toBe("story");

    const switched = setRunMode(run.runId, "fast");
    expect(switched).toBe(true);
    expect(getLiveRunMode(run.runId)).toBe("fast");

    await Promise.all(ackPromises);
    expect(resolvedCount).toBe(personas.length);
    expect(
      events.some((e) => e.type === "mode_changed" && e.mode === "fast")
    ).toBe(true);

    // Subsequent waitForStepAck in fast mode resolves immediately.
    await expect(
      waitForStepAck(run.runId, personas[0].id, 99, 10_000)
    ).resolves.toBeUndefined();

    unsubscribe();
  });

  it("resolves a single pending step via ackStep and unblocks on stopRun", async () => {
    const persona = PRESET_PERSONAS[0];
    const run = createRunRecord({
      targetUrl: "https://example.com",
      goal: "Sign up",
      mode: "story",
      maxSteps: 3,
      personas: [persona],
    });
    createdRunIds.push(run.runId);

    const step1Promise = waitForStepAck(run.runId, persona.id, 1, 10_000);
    expect(ackStep(run.runId, persona.id, 1)).toBe(true);
    expect(ackStep(run.runId, persona.id, 1)).toBe(false);
    await expect(step1Promise).resolves.toBeUndefined();

    const step2Promise = waitForStepAck(run.runId, persona.id, 2, 10_000);
    expect(stopRun(run.runId)).toBe(true);
    expect(getRunAbortSignal(run.runId)?.aborted).toBe(true);
    await expect(step2Promise).resolves.toBeUndefined();
  });

  it("persists runs to disk and replays pastEvents on subscribeToRun", async () => {
    const persona = PRESET_PERSONAS[0];
    const run = createRunRecord({
      targetUrl: "https://example.com",
      goal: "Test persistence",
      mode: "fast",
      maxSteps: 4,
      personas: [persona],
    });
    createdRunIds.push(run.runId);

    emitRunEvent(run.runId, { type: "run_snapshot", run });
    await saveRun(run);

    const loaded = await getRun(run.runId);
    expect(loaded).not.toBeNull();
    expect(loaded?.runId).toBe(run.runId);

    const { pastEvents, unsubscribe } = subscribeToRun(run.runId, () => undefined);
    expect(pastEvents.length).toBeGreaterThan(0);
    expect(pastEvents[0].type).toBe("run_snapshot");
    unsubscribe();
  });
});

describe("extractInteractionData", () => {
  it("extracts populated thought.summary blocks, function_calls, and model_output text", () => {
    const interaction = {
      id: "int-123",
      steps: [
        {
          type: "thought",
          summary: [
            { type: "text", text: "The signup button is below the fold." },
            { type: "text", text: "I should scroll down to inspect pricing." },
          ],
        },
        {
          type: "function_call",
          id: "call-1",
          name: "report_persona_step",
          arguments: {
            self_perception: "Impatient on mobile",
            situation_perception: "Button is hidden",
            frustration_delta: 10,
            voiceover_monologue: "Where did the signup button go?",
            goal_status: "in_progress",
          },
        },
        {
          type: "function_call",
          id: "call-2",
          name: "scroll",
          arguments: { direction: "down", amount: 400, intent: "Find CTA" },
        },
        {
          type: "model_output",
          content: [{ type: "text", text: "Scrolling down now." }],
        },
      ],
    };

    const result = extractInteractionData(interaction);
    expect(result.thoughtSummaries).toEqual([
      "The signup button is below the fold.",
      "I should scroll down to inspect pricing.",
    ]);
    expect(result.functionCalls).toHaveLength(2);
    expect(result.functionCalls[0].name).toBe("report_persona_step");
    expect(result.functionCalls[1].name).toBe("scroll");
    expect(result.modelText).toBe("Scrolling down now.");
  });

  it("handles empty thought.summary gracefully without throwing", () => {
    const interaction = {
      id: "int-empty",
      steps: [
        {
          type: "thought",
          summary: [],
        },
        {
          type: "function_call",
          id: "call-click",
          name: "click",
          arguments: { x: 500, y: 250 },
        },
      ],
      output_text: "Clicking primary button.",
    };

    const result = extractInteractionData(interaction);
    expect(result.thoughtSummaries).toEqual([]);
    expect(result.functionCalls).toHaveLength(1);
    expect(result.functionCalls[0]).toEqual({
      id: "call-click",
      name: "click",
      arguments: { x: 500, y: 250 },
    });
    expect(result.modelText).toBe("Clicking primary button.");
  });
});

describe("denormalizeCoord", () => {
  it("converts 0-1000 normalized coordinates to pixel bounds", () => {
    const probes = [
      { coord: 0, dim: 1440, expected: 0 },
      { coord: 500, dim: 1000, expected: 500 },
      { coord: 1000, dim: 390, expected: 389 },
      { coord: -50, dim: 800, expected: 0 },
      { coord: 500, dim: 0, expected: 0 },
    ];
    expect(probes.length).toBeGreaterThan(0);

    for (const probe of probes) {
      expect(denormalizeCoord(probe.coord, probe.dim)).toBe(probe.expected);
    }
  });
});

describe("detectBotGate", () => {
  it("detects common anti-bot gates and ignores normal pages", () => {
    const positiveProbes = [
      { title: "Just a moment...", body: "Verify you are human to continue." },
      { title: "Attention Required! | Cloudflare", body: "Please enable cookies." },
      { title: "Security Check", body: "Powered by cf-turnstile widget" },
      { title: "Login", body: "Complete the reCAPTCHA challenge" },
    ];
    expect(positiveProbes.length).toBeGreaterThan(0);

    for (const probe of positiveProbes) {
      const result = detectBotGate(probe.title, probe.body);
      expect(result.detected).toBe(true);
      expect(result.reason).toBeTruthy();
    }

    const negative = detectBotGate(
      "Acme SaaS - Pricing",
      "Choose your plan and start a 14-day free trial."
    );
    expect(negative.detected).toBe(false);
    expect(negative.reason).toBeUndefined();
  });
});

describe("buildTurnFunctionResults", () => {
  it("builds pure function_result items with JPEG screenshot and safety_acknowledgement", () => {
    const results = buildTurnFunctionResults({
      reportCall: {
        id: "call-report-1",
        name: "report_persona_step",
        arguments: {},
      },
      browserCall: {
        id: "call-click-1",
        name: "click",
        arguments: {
          x: 950,
          y: 60,
          safety_decision: {
            decision: "require_confirmation",
            explanation: "Dismiss ad overlay",
          },
        },
      },
      stepIndex: 1,
      telemetry: {
        url: "https://www.straitstimes.com/",
        title: "Straits Times",
        loadTimeMs: 420,
        consoleErrors: [],
        networkErrors: [],
        overflowElements: 0,
        deadClickDetected: false,
        botGateDetected: false,
      },
      screenshotBase64: "ZmFrZS1qcGVn",
      preActPrompt: "[IDENTITY]\nName: Maya Lin",
    });

    expect(results).toHaveLength(2);
    expect(results.every((r) => r.type === "function_result")).toBe(true);
    expect(results[0].call_id).toBe("call-report-1");
    expect(results[1].call_id).toBe("call-click-1");
    expect(Array.isArray(results[1].result)).toBe(true);
    const blocks = results[1].result as Array<Record<string, unknown>>;
    expect(blocks[0]?.type).toBe("text");
    expect(String(blocks[0]?.text)).toContain("safety_acknowledgement");
    expect(String(blocks[0]?.text)).toContain("Maya Lin");
    expect(blocks[1]).toEqual({
      type: "image",
      data: "ZmFrZS1qcGVn",
      mime_type: "image/jpeg",
      resolution: "medium",
    });
  });
});

describe("resolveComputerUseParams", () => {
  it("normalizes scroll magnitude_in_pixels, wait seconds, drag_and_drop, and hotkey keys", () => {
    const scrollParams = resolveComputerUseParams(
      "scroll",
      { x: 500, y: 500, direction: "down", magnitude_in_pixels: 650 },
      1440,
      900
    );
    expect(scrollParams.scrollAmount).toBe(650);
    expect(scrollParams.denormX).toBe(720);
    expect(scrollParams.denormY).toBe(450);

    const waitParams = resolveComputerUseParams(
      "wait",
      { seconds: 3 },
      1440,
      900
    );
    expect(waitParams.waitMs).toBe(1500);

    const dragParams = resolveComputerUseParams(
      "drag_and_drop",
      { start_x: 100, start_y: 200, end_x: 900, end_y: 800 },
      1000,
      1000
    );
    expect(dragParams.startX).toBe(100);
    expect(dragParams.startY).toBe(200);
    expect(dragParams.endX).toBe(900);
    expect(dragParams.endY).toBe(800);

    const hotkeyParams = resolveComputerUseParams(
      "hotkey",
      { keys: ["Control", "k"] },
      1440,
      900
    );
    expect(hotkeyParams.hotkeyCombo).toBe("Control+k");
  });
});

describe("saveRunAsync", () => {
  it("updates in-memory store immediately without blocking caller", async () => {
    const persona = PRESET_PERSONAS[0];
    const run = createRunRecord({
      targetUrl: "https://example.com",
      goal: "Fast save test",
      mode: "fast",
      maxSteps: 4,
      personas: [persona],
    });
    createdRunIds.push(run.runId);

    run.status = "completed";
    saveRunAsync(run);

    const loaded = await getRun(run.runId);
    expect(loaded?.status).toBe("completed");
  });
});

describe("First-party network & console error filtering", () => {
  it("matches first-party origins/roots and ignores third-party ad-tech trackers", () => {
    expect(
      isFirstPartyUrl(
        "http://localhost:3000/api/demo-store/coupon",
        "http://localhost:3000/demo-store"
      )
    ).toBe(true);
    expect(
      isFirstPartyUrl(
        "https://api.straitstimes.com/graphql",
        "https://www.straitstimes.com/"
      )
    ).toBe(true);
    expect(
      isFirstPartyUrl(
        "https://t.adx.opera.com/pub/sync?pubid=123",
        "https://www.straitstimes.com/"
      )
    ).toBe(false);
    expect(
      isFirstPartyUrl(
        "https://match.prod.bidr.io/cookie-sync/richaudience",
        "https://www.straitstimes.com/"
      )
    ).toBe(false);
    expect(
      isFirstPartyUrl("http://10.0.1.5/api", "http://192.168.1.5/demo-store")
    ).toBe(false);
    expect(
      isFirstPartyUrl("http://192.168.1.5/api", "http://192.168.1.5/demo-store")
    ).toBe(true);
  });

  it("ignores noisy third-party ad/privacy console messages while preserving real app failures", () => {
    const noiseMessages = [
      "Permissions policy violation: unload is not allowed in this document.",
      "requestStorageAccess: Permission denied.",
      "[GSI_LOGGER]: FedCM get() rejects with NetworkError: Error retrieving a token.",
      "Provider's accounts list is empty.",
      "[ERROR]: VWO-SDK 2026-12-05T07:14:23.084Z Invalid user context in useGetFlag hook.",
      "Failed to load resource: net::ERR_NAME_NOT_RESOLVED",
      "Failed to load resource: the server responded with a status of 424 (Failed Dependency)",
      "Mixed Content: The page at 'https://www.straitstimes.com/' was loaded over HTTPS, but requested an insecure frame",
    ];
    expect(noiseMessages.length).toBeGreaterThan(0);
    for (const msg of noiseMessages) {
      expect(isRelevantConsoleError(msg)).toBe(false);
    }

    const appFailures = [
      "TypeError: Cannot read properties of undefined (reading 'discount')",
      "Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
      "ReferenceError: applyCoupon is not defined",
    ];
    for (const msg of appFailures) {
      expect(isRelevantConsoleError(msg)).toBe(true);
    }
  });
});
