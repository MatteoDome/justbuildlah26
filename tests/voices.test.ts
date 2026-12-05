import { describe, expect, it, vi } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import {
  LiveVoiceAudioEngine,
  StepStreamAudioPlayer,
  base64ToFloat32Pcm,
  computeRmsLevel,
  downsampleFloat32ToInt16Pcm,
  int16ToBase64,
} from "@/lib/audio/liveAudioBridge";
import { getPresetById } from "@/lib/concordia/presets";
import { createGeminiClient } from "@/lib/gemini/client";
import { buildPersonaDebriefSystemInstruction } from "@/lib/gemini/personaGenerator";
import {
  LIVE_PREBUILT_VOICES,
  createPersonaVoiceSession,
  ensurePersonaVoice,
  resolveLiveVoiceName,
  selectPrebuiltVoiceForPersona,
  synthesizeVoiceover,
} from "@/lib/gemini/voices";
import type { ConcordiaPersona, PersonaRunState } from "@/lib/types";

describe("Gemini 4 Live voice selection & synthesis", () => {
  it("assigns distinct valid prebuilt voices across the 4 preset personas", () => {
    const maya = getPresetById("maya-commuter")!;
    const arthur = getPresetById("arthur-retiree")!;
    const priya = getPresetById("priya-revops")!;
    const sam = getPresetById("sam-bargain")!;

    const assigned = [
      selectPrebuiltVoiceForPersona(maya),
      selectPrebuiltVoiceForPersona(arthur),
      selectPrebuiltVoiceForPersona(priya),
      selectPrebuiltVoiceForPersona(sam),
    ];

    expect(assigned).toEqual(["Aoede", "Charon", "Kore", "Puck"]);
    expect(new Set(assigned).size).toBe(4);
    for (const v of assigned) {
      expect((LIVE_PREBUILT_VOICES as readonly string[]).includes(v)).toBe(true);
    }

    const customMale: ConcordiaPersona = {
      ...arthur,
      id: "custom-male-tester",
      voice: { ...arthur.voice, gender: "male", voiceId: null },
    };
    const customVoice = selectPrebuiltVoiceForPersona(customMale);
    expect((LIVE_PREBUILT_VOICES as readonly string[]).includes(customVoice)).toBe(true);
    expect(selectPrebuiltVoiceForPersona(customMale)).toBe(customVoice);
  });

  it("rejects cached voice_... prompted IDs and keeps valid prebuilt names", () => {
    const maya = getPresetById("maya-commuter")!;
    expect(resolveLiveVoiceName("voice_gd0q0pm0x9ib", maya)).toBe("Aoede");
    expect(resolveLiveVoiceName(null, maya)).toBe("Aoede");
    expect(resolveLiveVoiceName("Fenrir", maya)).toBe("Fenrir");
  });

  it("ensurePersonaVoice ignores prompted voice IDs under gemini-4-live without calling voices.create", async () => {
    const maya = getPresetById("maya-commuter")!;
    const createVoiceSpy = vi.fn();
    const mockAi = {
      voices: { create: createVoiceSpy },
    } as unknown as GoogleGenAI;

    const voiceName = await ensurePersonaVoice(mockAi, {
      ...maya,
      voice: { ...maya.voice, voiceId: "voice_gd0q0pm0x9ib" },
    });

    expect(voiceName).toBe("Aoede");
    expect(createVoiceSpy).not.toHaveBeenCalled();
  });

  it("synthesizeVoiceover resolves prebuilt voice, puts style in systemInstruction, sends clean transcript, and recovers after transient errors", async () => {
    const maya = getPresetById("maya-commuter")!;
    const connectCalls: Array<Record<string, unknown>> = [];
    const sentPayloads: Array<Record<string, unknown>> = [];
    let attempt = 0;

    const fakePcm = Buffer.alloc(1600, 1).toString("base64");
    const mockAi = {
      live: {
        connect: vi.fn(async (params: Record<string, unknown>) => {
          attempt += 1;
          connectCalls.push(params);
          const callbacks = params.callbacks as {
            onmessage?: (msg: unknown) => void;
            onerror?: (err: unknown) => void;
            onclose?: (ev?: unknown) => void;
          };

          if (attempt === 1) {
            throw new Error("400 transient websocket error");
          }

          return {
            sendClientContent: (payload: Record<string, unknown>) => {
              sentPayloads.push(payload);
              queueMicrotask(() => {
                callbacks.onmessage?.({
                  serverContent: {
                    modelTurn: {
                      parts: [{ inlineData: { data: fakePcm } }],
                    },
                    turnComplete: true,
                  },
                });
              });
            },
            close: () => undefined,
          };
        }),
      },
    } as unknown as GoogleGenAI;

    const first = await synthesizeVoiceover(
      mockAi,
      "Where is checkout?",
      "brisk and impatient",
      "voice_gd0q0pm0x9ib",
      maya
    );
    expect(first.audioBase64).toBeNull();
    expect(first.fallbackReason).toContain("transient websocket error");

    const second = await synthesizeVoiceover(
      mockAi,
      "Where is checkout?",
      "brisk and impatient",
      "voice_gd0q0pm0x9ib",
      maya
    );
    expect(second.audioBase64).not.toBeNull();
    expect(second.mimeType).toBe("audio/wav");

    const config = connectCalls[1].config as {
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
      systemInstruction: { parts: Array<{ text: string }> };
    };
    expect(config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Aoede");
    expect(config.systemInstruction.parts[0].text).toContain(maya.voice.voiceDescription);
    expect(config.systemInstruction.parts[0].text).toContain("brisk and impatient");

    const turns = sentPayloads[0].turns as Array<{
      role: string;
      parts: Array<{ text: string }>;
    }>;
    expect(turns[0].parts[0].text).toBe("Where is checkout?");
    expect(turns[0].parts[0].text).not.toContain("[Style:");
  });

  it("strips surrounding quotes in createGeminiClient", () => {
    const client = createGeminiClient('"AIzaTestQuotedKey"') as unknown as {
      apiKey?: string;
    };
    expect(client.apiKey).toBe("AIzaTestQuotedKey");
  });

  it("salvages streamed PCM chunks if session closes or times out before turnComplete", async () => {
    const maya = getPresetById("maya-commuter")!;
    const fakePcm = Buffer.alloc(3200, 7).toString("base64");
    const mockAi = {
      live: {
        connect: vi.fn(async (params: Record<string, unknown>) => {
          const callbacks = params.callbacks as {
            onmessage?: (msg: unknown) => void;
            onerror?: (err: unknown) => void;
          };
          return {
            sendClientContent: () => {
              queueMicrotask(() => {
                callbacks.onmessage?.({
                  serverContent: {
                    modelTurn: {
                      parts: [{ inlineData: { data: fakePcm } }],
                    },
                  },
                });
                callbacks.onerror?.(new Error("stream interrupted before turnComplete"));
              });
            },
            close: () => undefined,
          };
        }),
      },
    } as unknown as GoogleGenAI;

    const result = await synthesizeVoiceover(
      mockAi,
      "That coupon field totally broke on me.",
      "frustrated",
      "Aoede",
      maya
    );
    expect(result.audioBase64).not.toBeNull();
    expect(result.mimeType).toBe("audio/wav");
  });

  it("createPersonaVoiceSession reuses one WebSocket connection and resolves firstChunkReady before turnComplete", async () => {
    const maya = getPresetById("maya-commuter")!;
    const chunkA = Buffer.alloc(1600, 3).toString("base64");
    const chunkB = Buffer.alloc(1600, 4).toString("base64");
    const callbackHolder: {
      callbacks: { onmessage?: (msg: unknown) => void } | null;
    } = { callbacks: null };

    const connectSpy = vi.fn(async (params: Record<string, unknown>) => {
      callbackHolder.callbacks = params.callbacks as { onmessage?: (msg: unknown) => void };
      return {
        sendClientContent: vi.fn(() => undefined),
        close: vi.fn(() => undefined),
      };
    });

    const mockAi = {
      live: { connect: connectSpy },
    } as unknown as GoogleGenAI;

    const session = await createPersonaVoiceSession(mockAi, "Aoede", maya);
    expect(connectSpy).toHaveBeenCalledTimes(1);

    const emittedTurn1: string[] = [];
    const handle1 = session.speakStream(
      "Dismissing this popup first.",
      "rushed",
      (pcmBase64, sampleRate) => {
        expect(sampleRate).toBe(24000);
        emittedTurn1.push(pcmBase64);
      }
    );

    // Emit first chunk before turnComplete arrives
    await Promise.resolve();
    await Promise.resolve();
    callbackHolder.callbacks?.onmessage?.({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: chunkA } }] },
      },
    });

    await handle1.firstChunkReady;
    expect(emittedTurn1).toEqual([chunkA]);

    callbackHolder.callbacks?.onmessage?.({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: chunkB } }] },
        turnComplete: true,
      },
    });
    const completed1 = await handle1.completed;
    expect(completed1.audioBase64).not.toBeNull();
    expect(completed1.mimeType).toBe("audio/wav");

    // Second turn must reuse the same connection without calling live.connect again
    const emittedTurn2: string[] = [];
    const handle2 = session.speakStream("Clicking apply now.", "focused", (b64) => {
      emittedTurn2.push(b64);
    });
    await Promise.resolve();
    await Promise.resolve();
    callbackHolder.callbacks?.onmessage?.({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: chunkA } }] },
        turnComplete: true,
      },
    });
    await handle2.firstChunkReady;
    const completed2 = await handle2.completed;
    expect(emittedTurn2).toEqual([chunkA]);
    expect(completed2.audioBase64).not.toBeNull();
    expect(connectSpy).toHaveBeenCalledTimes(1);

    session.close();
  });
});

describe("Debrief instruction & live PCM audio bridge", () => {
  it("downsamples 48kHz Float32 audio to 16kHz Int16 and round-trips base64 PCM", () => {
    const srcRate = 48000;
    const srcSamples = new Float32Array(4800);
    for (let i = 0; i < srcSamples.length; i += 1) {
      srcSamples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / srcRate);
    }

    const downsampled = downsampleFloat32ToInt16Pcm(srcSamples, srcRate, 16000);
    expect(downsampled.length).toBe(1600);

    const encoded = int16ToBase64(downsampled);
    const decoded = base64ToFloat32Pcm(encoded);
    expect(decoded.length).toBe(1600);
    expect(computeRmsLevel(decoded)).toBeGreaterThan(0.2);

    for (let i = 0; i < decoded.length; i += 1) {
      expect(Math.abs(decoded[i] - downsampled[i] / 32768)).toBeLessThan(0.001);
    }
  });

  it("buildPersonaDebriefSystemInstruction embeds persona voice, memories, and UX issues", () => {
    const maya = getPresetById("maya-commuter")!;
    const personaRun: PersonaRunState = {
      personaId: maya.id,
      personaName: maya.name,
      status: "abandoned",
      peakFrustration: 88,
      finalFrustration: 88,
      finalConfidence: 20,
      outcomeReason: "Coupon button threw HTTP 500.",
      steps: [],
      memories: [
        {
          stepIndex: 2,
          timestamp: new Date().toISOString(),
          observation: "Apply promo spinner froze and returned 500",
          actionSummary: "click: Apply promo SAVE20",
          outcome: "HTTP 500 console error",
          frustrationDelta: 35,
          salience: 9,
          tags: ["functional"],
        },
      ],
      uxIssues: [
        {
          severity: "critical",
          category: "functional",
          summary: "Coupon API returned HTTP 500 and blocked checkout flow.",
        },
      ],
    };

    const instruction = buildPersonaDebriefSystemInstruction(maya, personaRun);
    expect(instruction).toContain(maya.name);
    expect(instruction).toContain(maya.role);
    expect(instruction).toContain(maya.voice.voiceDescription);
    expect(instruction).toContain("Apply promo spinner froze and returned 500");
    expect(instruction).toContain("Coupon API returned HTTP 500");
  });

  it("StepStreamAudioPlayer handles completeStep arriving before startStep without dropping finish callback", () => {
    const player = new StepStreamAudioPlayer();
    const key = "run1:maya:1";
    const chunk = Buffer.alloc(1600, 2).toString("base64");
    const fallbackCalls: Array<string | null> = [];
    let finishedCount = 0;

    player.enqueueChunk(key, chunk, 24000);
    player.completeStep(key, "wav-base64-fallback");

    player.startStep({
      key,
      onPlayingChange: () => undefined,
      onFinish: () => {
        finishedCount += 1;
      },
      onFallbackAudio: (wav, finish) => {
        fallbackCalls.push(wav);
        finish();
      },
    });

    expect(fallbackCalls).toEqual(["wav-base64-fallback"]);
    expect(finishedCount).toBe(1);
    player.destroy();
  });

  it("LiveVoiceAudioEngine unlock and playAudioDataUrl handle non-browser and clean teardown safely", async () => {
    const engine = new LiveVoiceAudioEngine();
    expect(() => engine.unlock()).not.toThrow();
    const played = await engine.playAudioDataUrl("data:audio/wav;base64,");
    expect(played).toBe(false);
    engine.destroy();
  });
});
