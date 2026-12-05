import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { type GoogleGenAI, type LiveServerMessage, Modality } from "@google/genai";
import { APP_CONFIG } from "@/lib/config";
import type { ConcordiaPersona } from "@/lib/types";

interface VoiceCacheEntry {
  [cacheKey: string]: string;
}

export const LIVE_PREBUILT_VOICES = [
  "Aoede",
  "Kore",
  "Leda",
  "Zephyr",
  "Puck",
  "Charon",
  "Fenrir",
  "Orus",
] as const;

export type LivePrebuiltVoice = (typeof LIVE_PREBUILT_VOICES)[number];

const LIVE_PREBUILT_VOICE_SET: ReadonlySet<string> = new Set(LIVE_PREBUILT_VOICES);

const PRESET_VOICE_MAP: Record<string, LivePrebuiltVoice> = {
  "maya-commuter": "Aoede",
  "arthur-retiree": "Charon",
  "priya-revops": "Kore",
  "sam-bargain": "Puck",
};

const GENDER_VOICE_POOLS: Record<ConcordiaPersona["voice"]["gender"], readonly LivePrebuiltVoice[]> = {
  female: ["Aoede", "Kore", "Leda", "Zephyr"],
  male: ["Charon", "Fenrir", "Orus", "Puck"],
  neutral: ["Puck", "Zephyr", "Aoede", "Orus"],
};

let memoryVoiceCache: VoiceCacheEntry | null = null;
const unsupportedVoiceDesignModels = new Set<string>();

/**
 * Deterministically assigns a supported Gemini 4 Live prebuilt voice
 * matching the persona preset or vocal gender profile.
 */
export function selectPrebuiltVoiceForPersona(persona: ConcordiaPersona): LivePrebuiltVoice {
  const presetVoice = PRESET_VOICE_MAP[persona.id];
  if (presetVoice) {
    return presetVoice;
  }
  const pool = GENDER_VOICE_POOLS[persona.voice.gender] ?? LIVE_PREBUILT_VOICES;
  const digest = createHash("sha256").update(persona.id).digest();
  const idx = digest.readUInt32BE(0) % pool.length;
  return pool[idx];
}

/**
 * Resolves a voice name safe for Gemini 4 Live `prebuiltVoiceConfig`.
 * Rejects prompted Voice Design IDs (`voice_...`) that Live rejects with 1007.
 */
export function resolveLiveVoiceName(
  voiceId: string | null | undefined,
  persona?: ConcordiaPersona
): LivePrebuiltVoice {
  const trimmed = typeof voiceId === "string" ? voiceId.trim() : "";
  if (trimmed && LIVE_PREBUILT_VOICE_SET.has(trimmed)) {
    return trimmed as LivePrebuiltVoice;
  }
  return persona ? selectPrebuiltVoiceForPersona(persona) : "Kore";
}

function isUnsupportedModelOrModalityError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? (err as { status?: unknown }).status
      : undefined;
  return (
    status === 400 ||
    message.includes("400") ||
    message.includes("not supported") ||
    message.includes("unsupported") ||
    message.includes("modality") ||
    message.includes("audio") ||
    message.includes("invalid")
  );
}

interface CreateVoicePayload {
  store: boolean;
  voice: {
    model: string;
    type: "prompted";
    display_name: string;
    gender: ConcordiaPersona["voice"]["gender"];
    language_code: string;
    prompted: {
      input: string;
    };
  };
}

interface CreatedVoiceResponse {
  id?: string;
}

interface VoicesCapableClient {
  voices?: {
    create?: (params: CreateVoicePayload) => Promise<CreatedVoiceResponse>;
  };
}

const LIVE_TTS_TIMEOUT_MS = 45000;
const FIRST_CHUNK_READY_TIMEOUT_MS = 2500;
const LIVE_OUTPUT_SAMPLE_RATE = 24000;

function getVoicesCachePath(): string {
  return path.join(APP_CONFIG.dataDir, "voices.json");
}

function buildVoiceCacheKey(persona: ConcordiaPersona): string {
  const hash = createHash("sha256")
    .update(persona.voice.voiceDescription)
    .digest("hex")
    .slice(0, 16);
  return `${persona.id}:${hash}`;
}

async function readVoiceCache(cachePath: string): Promise<VoiceCacheEntry> {
  if (memoryVoiceCache) {
    return memoryVoiceCache;
  }
  try {
    const raw = await fs.readFile(cachePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      memoryVoiceCache = {};
      return memoryVoiceCache;
    }
    const result: VoiceCacheEntry = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.length > 0) {
        result[key] = value;
      }
    }
    memoryVoiceCache = result;
    return memoryVoiceCache;
  } catch {
    memoryVoiceCache = {};
    return memoryVoiceCache;
  }
}

async function writeVoiceCache(
  cachePath: string,
  cache: VoiceCacheEntry
): Promise<void> {
  memoryVoiceCache = cache;
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(cache, null, 2), "utf8");
}

/**
 * Ensures a compatible voice identifier for the configured TTS model.
 * Under Gemini 4 Live, returns a validated prebuilt voice without calling
 * `/v1beta/voices` or reading stale `voice_...` Voice Design cache entries.
 */
export async function ensurePersonaVoice(
  ai: GoogleGenAI,
  persona: ConcordiaPersona
): Promise<string | null> {
  if (APP_CONFIG.ttsModel.includes("live")) {
    return resolveLiveVoiceName(persona.voice.voiceId, persona);
  }

  if (persona.voice.voiceId) {
    return persona.voice.voiceId;
  }

  const cachePath = getVoicesCachePath();
  const cacheKey = buildVoiceCacheKey(persona);
  const cache = await readVoiceCache(cachePath);
  const cachedVoiceId = cache[cacheKey];
  if (cachedVoiceId) {
    return cachedVoiceId;
  }

  if (unsupportedVoiceDesignModels.has(APP_CONFIG.ttsModel)) {
    return null;
  }

  const voicesApi = (ai as unknown as VoicesCapableClient).voices;
  if (!voicesApi || typeof voicesApi.create !== "function") {
    return null;
  }

  try {
    const created = await voicesApi.create({
      store: true,
      voice: {
        model: APP_CONFIG.ttsModel,
        type: "prompted",
        display_name: persona.name,
        gender: persona.voice.gender,
        language_code: persona.voice.languageCode,
        prompted: {
          input: persona.voice.voiceDescription,
        },
      },
    });

    if (!created.id) {
      return null;
    }

    cache[cacheKey] = created.id;
    try {
      await writeVoiceCache(cachePath, cache);
    } catch {
      // Cache persistence failure should not discard a created voice ID.
    }
    return created.id;
  } catch (err: unknown) {
    if (isUnsupportedModelOrModalityError(err)) {
      unsupportedVoiceDesignModels.add(APP_CONFIG.ttsModel);
    }
    return null;
  }
}

/**
 * Wraps raw 16-bit mono PCM bytes in a 44-byte RIFF/WAVE header so browsers
 * can play `data:audio/wav;base64,...` directly.
 */
function encodePcmToWav(
  pcmBuffer: Buffer,
  sampleRate = LIVE_OUTPUT_SAMPLE_RATE,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function extractPcmFromLiveMessage(msg: LiveServerMessage): Buffer[] {
  const chunks: Buffer[] = [];
  const parts = msg?.serverContent?.modelTurn?.parts;
  if (!Array.isArray(parts)) {
    return chunks;
  }
  for (const part of parts) {
    if (part?.inlineData?.data) {
      chunks.push(Buffer.from(part.inlineData.data, "base64"));
    }
  }
  return chunks;
}

/**
 * Synthesizes a short first-person voiceover clip using Gemini 4 Live
 * (`bidiGenerateContent` WebSocket API), returning WAV audio (`audio/wav`).
 * Returns audioBase64: null with fallbackReason on error.
 */
export async function synthesizeVoiceover(
  ai: GoogleGenAI,
  text: string,
  style: string,
  voiceId: string | null,
  persona?: ConcordiaPersona
): Promise<{ audioBase64: string | null; mimeType: string; fallbackReason?: string }> {
  const cleanText = text.trim();
  if (!cleanText) {
    return {
      audioBase64: null,
      mimeType: "audio/wav",
      fallbackReason: "Empty voiceover text",
    };
  }

  const deliveryStyle = style.trim() || persona?.voice.baselineStyle || "natural and conversational";
  const systemLines = [
    persona
      ? `Roleplaying voice character (${persona.name}, ${persona.age}-year-old ${persona.role}): ${persona.voice.voiceDescription}`
      : null,
    `Vocal delivery style for this line: ${deliveryStyle}.`,
    "You are a voice actor performing a single inner-monologue line. Read ONLY the exact user line aloud verbatim with natural human emotion and pacing. Do not add commentary, greetings, stage directions, or extra words.",
  ].filter((line): line is string => Boolean(line));

  try {
    const pcmChunks: Buffer[] = [];
    let settled = false;
    let closeReason: string | null = null;
    let resolveTurn!: () => void;
    let rejectTurn!: (err: Error) => void;
    const turnCompletePromise = new Promise<void>((resolve, reject) => {
      resolveTurn = resolve;
      rejectTurn = reject;
    });

    const voiceName = resolveLiveVoiceName(voiceId, persona);
    const session = await ai.live.connect({
      model: APP_CONFIG.ttsModel,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: {
          parts: [{ text: systemLines.join(" ") }],
        },
      },
      callbacks: {
        onmessage: (msg: LiveServerMessage) => {
          const chunks = extractPcmFromLiveMessage(msg);
          if (chunks.length > 0) {
            pcmChunks.push(...chunks);
          }
          if (msg?.serverContent?.turnComplete && !settled) {
            settled = true;
            resolveTurn();
          }
        },
        onerror: (err: unknown) => {
          if (!settled) {
            settled = true;
            const message =
              err && typeof err === "object" && "message" in err
                ? String((err as { message: unknown }).message)
                : String(err);
            rejectTurn(new Error(message));
          }
        },
        onclose: (event: unknown) => {
          if (event && typeof event === "object") {
            const code = "code" in event ? (event as { code?: unknown }).code : undefined;
            const reason = "reason" in event ? (event as { reason?: unknown }).reason : undefined;
            if (code !== undefined && code !== 1000) {
              closeReason = `WebSocket closed (code ${String(code)})${reason ? `: ${String(reason)}` : ""}`;
            }
          }
          if (!settled) {
            settled = true;
            resolveTurn();
          }
        },
      },
    });

    session.sendClientContent({
      turns: [{ role: "user", parts: [{ text: cleanText }] }],
      turnComplete: true,
    });

    let timer: ReturnType<typeof setTimeout> | null = null;
    let streamError: string | null = null;
    try {
      await Promise.race([
        turnCompletePromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Live TTS synthesis timed out")),
            LIVE_TTS_TIMEOUT_MS
          );
        }),
      ]);
    } catch (waitErr: unknown) {
      streamError = waitErr instanceof Error ? waitErr.message : String(waitErr);
      if (pcmChunks.length === 0) {
        throw waitErr;
      }
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      try {
        session.close();
      } catch {
        // Ignore close errors.
      }
    }

    const pcm = Buffer.concat(pcmChunks);
    if (pcm.length === 0) {
      return {
        audioBase64: null,
        mimeType: "audio/wav",
        fallbackReason: streamError ?? closeReason ?? "No audio output returned by Gemini 4 Live",
      };
    }

    const wav = encodePcmToWav(pcm);
    return {
      audioBase64: wav.toString("base64"),
      mimeType: "audio/wav",
    };
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      audioBase64: null,
      mimeType: "audio/wav",
      fallbackReason: reason,
    };
  }
}

export interface StreamingVoiceResult {
  audioBase64: string | null;
  mimeType: string;
  fallbackReason?: string;
}

export interface StreamingVoiceHandle {
  firstChunkReady: Promise<void>;
  completed: Promise<StreamingVoiceResult>;
}

export interface PersonaVoiceSession {
  speakStream: (
    text: string,
    style: string,
    onChunk: (pcmBase64: string, sampleRate: number) => void
  ) => StreamingVoiceHandle;
  close: () => void;
}

interface ActiveLiveTurn {
  pcmChunks: Buffer[];
  onChunk: (pcmBase64: string, sampleRate: number) => void;
  markFirstChunk: () => void;
  resolve: () => void;
  reject: (err: Error) => void;
  settled: boolean;
}

/**
 * Maintains one persistent Gemini 4 Live WebSocket session for a persona run so
 * per-step voiceovers eliminate WebSocket handshake overhead and stream PCM chunks
 * immediately as they arrive.
 */
export async function createPersonaVoiceSession(
  ai: GoogleGenAI,
  voiceId: string | null,
  persona: ConcordiaPersona
): Promise<PersonaVoiceSession> {
  const voiceName = resolveLiveVoiceName(voiceId, persona);
  const baseInstruction = [
    `Roleplaying voice character (${persona.name}, ${persona.age}-year-old ${persona.role}): ${persona.voice.voiceDescription}`,
    `Baseline vocal delivery: ${persona.voice.baselineStyle}.`,
    'The user sends two lines: STYLE=<tone> and SAY=<line>. Speak ONLY the SAY line aloud verbatim in that vocal tone with natural human emotion and pacing. Never speak the STYLE or SAY labels, commentary, greetings, or stage directions.',
  ].join(" ");

  type ConnectedLiveSession = Awaited<ReturnType<GoogleGenAI["live"]["connect"]>>;
  let session: ConnectedLiveSession | null = null;
  let sessionClosed = false;
  let manuallyClosed = false;
  let activeTurn: ActiveLiveTurn | null = null;
  let lastCloseReason: string | null = null;
  let turnQueue: Promise<void> = Promise.resolve();

  const closeCurrentSocket = (): void => {
    if (session) {
      try {
        session.close();
      } catch {
        // Ignore close errors.
      }
      session = null;
    }
  };

  const connect = async (): Promise<ConnectedLiveSession> => {
    closeCurrentSocket();
    sessionClosed = false;
    lastCloseReason = null;
    const connected = await ai.live.connect({
      model: APP_CONFIG.ttsModel,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: {
          parts: [{ text: baseInstruction }],
        },
      },
      callbacks: {
        onmessage: (msg: LiveServerMessage) => {
          const turn = activeTurn;
          if (!turn) {
            return;
          }
          const chunks = extractPcmFromLiveMessage(msg);
          for (const chunk of chunks) {
            if (chunk.length > 0) {
              turn.pcmChunks.push(chunk);
              turn.markFirstChunk();
              turn.onChunk(chunk.toString("base64"), LIVE_OUTPUT_SAMPLE_RATE);
            }
          }
          if (msg?.serverContent?.turnComplete && !turn.settled) {
            turn.settled = true;
            turn.resolve();
          }
        },
        onerror: (err: unknown) => {
          sessionClosed = true;
          const turn = activeTurn;
          if (turn && !turn.settled) {
            turn.settled = true;
            const message =
              err && typeof err === "object" && "message" in err
                ? String((err as { message: unknown }).message)
                : String(err);
            turn.reject(new Error(message));
          }
        },
        onclose: (event: unknown) => {
          sessionClosed = true;
          if (event && typeof event === "object") {
            const code = "code" in event ? (event as { code?: unknown }).code : undefined;
            const reason = "reason" in event ? (event as { reason?: unknown }).reason : undefined;
            if (code !== undefined && code !== 1000) {
              lastCloseReason = `WebSocket closed (code ${String(code)})${reason ? `: ${String(reason)}` : ""}`;
            }
          }
          const turn = activeTurn;
          if (turn && !turn.settled) {
            turn.settled = true;
            turn.resolve();
          }
        },
      },
    });
    if (manuallyClosed) {
      try {
        connected.close();
      } catch {
        // Ignore close errors.
      }
      sessionClosed = true;
      throw new Error("Voice session closed");
    }
    session = connected;
    return connected;
  };

  try {
    await connect();
  } catch {
    session = null;
    sessionClosed = true;
  }

  const runTurn = async (
    cleanText: string,
    deliveryStyle: string,
    onChunk: (pcmBase64: string, sampleRate: number) => void,
    markFirstChunk: () => void
  ): Promise<StreamingVoiceResult> => {
    if (manuallyClosed) {
      return {
        audioBase64: null,
        mimeType: "audio/wav",
        fallbackReason: "Voice session closed",
      };
    }

    try {
      let activeSession = session;
      if (!activeSession || sessionClosed) {
        activeSession = await connect();
      }

      const pcmChunks: Buffer[] = [];
      let resolveTurn!: () => void;
      let rejectTurn!: (err: Error) => void;
      const turnDone = new Promise<void>((resolve, reject) => {
        resolveTurn = resolve;
        rejectTurn = reject;
      });

      const turn: ActiveLiveTurn = {
        pcmChunks,
        onChunk,
        markFirstChunk,
        resolve: resolveTurn,
        reject: rejectTurn,
        settled: false,
      };
      activeTurn = turn;

      activeSession.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [{ text: `STYLE=${deliveryStyle}\nSAY=${cleanText}` }],
          },
        ],
        turnComplete: true,
      });

      let timer: ReturnType<typeof setTimeout> | null = null;
      let streamError: string | null = null;
      try {
        await Promise.race([
          turnDone,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Live TTS synthesis timed out")),
              LIVE_TTS_TIMEOUT_MS
            );
          }),
        ]);
      } catch (waitErr: unknown) {
        streamError = waitErr instanceof Error ? waitErr.message : String(waitErr);
        sessionClosed = true;
        closeCurrentSocket();
        if (pcmChunks.length === 0) {
          throw waitErr;
        }
      } finally {
        if (timer !== null) {
          clearTimeout(timer);
        }
        if (activeTurn === turn) {
          activeTurn = null;
        }
      }

      const pcm = Buffer.concat(pcmChunks);
      if (pcm.length === 0) {
        return {
          audioBase64: null,
          mimeType: "audio/wav",
          fallbackReason:
            streamError ?? lastCloseReason ?? "No audio output returned by Gemini 4 Live",
        };
      }

      const wav = encodePcmToWav(pcm);
      return {
        audioBase64: wav.toString("base64"),
        mimeType: "audio/wav",
      };
    } catch (err: unknown) {
      sessionClosed = true;
      closeCurrentSocket();
      const reason = err instanceof Error ? err.message : String(err);
      return {
        audioBase64: null,
        mimeType: "audio/wav",
        fallbackReason: reason,
      };
    } finally {
      markFirstChunk();
    }
  };

  return {
    speakStream(text, style, onChunk) {
      const cleanText = text.trim();
      if (!cleanText) {
        return {
          firstChunkReady: Promise.resolve(),
          completed: Promise.resolve({
            audioBase64: null,
            mimeType: "audio/wav",
            fallbackReason: "Empty voiceover text",
          }),
        };
      }

      const deliveryStyle =
        style.trim() || persona.voice.baselineStyle || "natural and conversational";

      let resolvedFirstChunk = false;
      let resolveFirstChunk!: () => void;
      const firstChunkPromise = new Promise<void>((resolve) => {
        resolveFirstChunk = resolve;
      });
      const firstChunkTimer = setTimeout(() => {
        if (!resolvedFirstChunk) {
          resolvedFirstChunk = true;
          resolveFirstChunk();
        }
      }, FIRST_CHUNK_READY_TIMEOUT_MS);

      const markFirstChunk = () => {
        if (!resolvedFirstChunk) {
          resolvedFirstChunk = true;
          clearTimeout(firstChunkTimer);
          resolveFirstChunk();
        }
      };

      const completed = turnQueue
        .catch(() => undefined)
        .then(() => runTurn(cleanText, deliveryStyle, onChunk, markFirstChunk))
        .finally(() => {
          markFirstChunk();
        });

      turnQueue = completed.then(
        () => undefined,
        () => undefined
      );

      return {
        firstChunkReady: firstChunkPromise,
        completed,
      };
    },

    close() {
      manuallyClosed = true;
      sessionClosed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close errors.
        }
        session = null;
      }
    },
  };
}
