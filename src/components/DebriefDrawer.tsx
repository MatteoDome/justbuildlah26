"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GoogleGenAI, type LiveServerMessage, Modality } from "@google/genai/web";
import {
  AlertTriangle,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { LiveVoiceAudioEngine } from "@/lib/audio/liveAudioBridge";
import {
  VoiceOrbVisualizer,
  type LiveConnectionState,
} from "@/components/VoiceOrbVisualizer";
import type { ConcordiaPersona, PersonaRunState } from "@/lib/types";

interface DebriefDrawerProps {
  runId: string;
  persona: ConcordiaPersona | undefined;
  personaRun: PersonaRunState | undefined;
  apiKey: string;
  onClose: () => void;
}

interface DebriefMessage {
  id: string;
  question: string;
  answer: string;
  speechStyle: string;
  audioDataUrl: string | null;
  source: "live" | "fallback";
}

interface DebriefSessionTokenResponse {
  ephemeralToken?: string;
  apiVersion?: string;
  model?: string;
  voiceName?: string;
  systemInstruction?: string;
  error?: string;
}

type LiveSessionHandle = Awaited<ReturnType<GoogleGenAI["live"]["connect"]>>;

const QUICK_QUESTIONS = [
  "What was the single most frustrating moment?",
  "Why did you stop or succeed?",
  "What would have made checkout easier?",
  "Did you notice any broken buttons or layout issues?",
];

export function DebriefDrawer({
  runId,
  persona,
  personaRun,
  apiKey,
  onClose,
}: DebriefDrawerProps) {
  const [question, setQuestion] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<DebriefMessage[]>([]);

  const [connectionState, setConnectionState] =
    useState<LiveConnectionState>("connecting");
  const [voiceName, setVoiceName] = useState<string>("Aoede");
  const [isMicActive, setIsMicActive] = useState(false);
  const [isPersonaSpeaking, setIsPersonaSpeaking] = useState(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState("");
  const [livePersonaTranscript, setLivePersonaTranscript] = useState("");

  const [audioEngine, setAudioEngine] = useState<LiveVoiceAudioEngine | null>(
    null
  );
  const engineRef = useRef<LiveVoiceAudioEngine | null>(null);
  const sessionRef = useRef<LiveSessionHandle | null>(null);
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);

  const pendingQuestionRef = useRef("");
  const pendingAnswerRef = useRef("");
  const baselineStyleRef = useRef(persona?.voice.baselineStyle || "conversational");
  baselineStyleRef.current = persona?.voice.baselineStyle || "conversational";
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const personaRunRef = useRef(personaRun);
  personaRunRef.current = personaRun;
  const personaId = persona?.id;
  const hasPersonaRun = Boolean(persona && personaRun);

  const stopReplayAudio = useCallback(() => {
    if (replayAudioRef.current) {
      replayAudioRef.current.pause();
      replayAudioRef.current = null;
    }
  }, []);

  const teardownLiveSession = useCallback(() => {
    stopReplayAudio();
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {
        // Ignore WebSocket close noise.
      }
      sessionRef.current = null;
    }
    if (engineRef.current) {
      engineRef.current.destroy();
      engineRef.current = null;
      setAudioEngine(null);
    }
    setIsMicActive(false);
    setIsPersonaSpeaking(false);
    pendingQuestionRef.current = "";
    pendingAnswerRef.current = "";
    setLiveUserTranscript("");
    setLivePersonaTranscript("");
  }, [stopReplayAudio]);

  const connectLiveSession = useCallback(
    async (signal?: AbortSignal) => {
      const currentPersona = personaRef.current;
      const currentPersonaRun = personaRunRef.current;
      if (!currentPersona || !currentPersonaRun) {
        return;
      }

      teardownLiveSession();
      setConnectionState("connecting");
      setError(null);

      const engine = new LiveVoiceAudioEngine();
      engine.unlock();
      engineRef.current = engine;
      setAudioEngine(engine);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (apiKey) {
          headers["x-gemini-api-key"] = apiKey;
        }

        const res = await fetch(`/api/runs/${runId}/debrief/session`, {
          method: "POST",
          headers,
          body: JSON.stringify({ personaId: currentPersona.id }),
          signal,
        });

        const payload = (await res.json()) as DebriefSessionTokenResponse;
        if (signal?.aborted) {
          return;
        }

        if (
          !res.ok ||
          !payload.ephemeralToken ||
          !payload.model ||
          !payload.voiceName ||
          !payload.systemInstruction
        ) {
          setConnectionState("fallback");
          setError(
            payload.error ||
              "Live voice session unavailable - using standard debrief mode."
          );
          return;
        }

        setVoiceName(payload.voiceName);
        const liveAi = new GoogleGenAI({
          apiKey: payload.ephemeralToken,
          httpOptions: { apiVersion: payload.apiVersion || "v1alpha" },
        });

        const session = await liveAi.live.connect({
          model: payload.model,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: payload.voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: payload.systemInstruction }],
            },
          },
          callbacks: {
            onmessage: (msg: LiveServerMessage) => {
              if (signal?.aborted) {
                return;
              }
              const content = msg?.serverContent;
              if (!content) {
                return;
              }

              if (content.interrupted) {
                engine.interruptOutput(setIsPersonaSpeaking);
              }

              const inputChunk = content.inputTranscription?.text;
              if (inputChunk) {
                pendingQuestionRef.current += inputChunk;
                setLiveUserTranscript(pendingQuestionRef.current);
              }

              const parts = content.modelTurn?.parts;
              if (Array.isArray(parts)) {
                for (const part of parts) {
                  if (part?.inlineData?.data) {
                    engine.enqueueOutputPcmBase64(
                      part.inlineData.data,
                      setIsPersonaSpeaking
                    );
                  }
                }
              }

              const outputChunk = content.outputTranscription?.text;
              if (outputChunk) {
                pendingAnswerRef.current += outputChunk;
                setLivePersonaTranscript(pendingAnswerRef.current);
              }

              if (content.turnComplete) {
                const wavUrl = engine.flushTurnRecordingAsWavDataUrl();
                const finalQuestion =
                  pendingQuestionRef.current.trim() || "(Voice question)";
                const finalAnswer = pendingAnswerRef.current.trim();

                if (finalAnswer || wavUrl) {
                  const committed: DebriefMessage = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    question: finalQuestion,
                    answer: finalAnswer || "(Spoken voice response)",
                    speechStyle: baselineStyleRef.current,
                    audioDataUrl: wavUrl,
                    source: "live",
                  };
                  setMessages((prev) => [...prev, committed]);
                }

                pendingQuestionRef.current = "";
                pendingAnswerRef.current = "";
                setLiveUserTranscript("");
                setLivePersonaTranscript("");
                setIsLoading(false);
              }
            },
            onerror: (err: unknown) => {
              if (signal?.aborted) {
                return;
              }
              const message =
                err && typeof err === "object" && "message" in err
                  ? String((err as { message: unknown }).message)
                  : "Live audio connection error";
              setError(message);
              setIsLoading(false);
            },
            onclose: () => {
              if (signal?.aborted) {
                return;
              }
              sessionRef.current = null;
              setIsMicActive(false);
              setIsLoading(false);
              setConnectionState("fallback");
            },
          },
        });

        if (signal?.aborted) {
          session.close();
          return;
        }

        sessionRef.current = session;
        setConnectionState("connected");
      } catch (err: unknown) {
        if (signal?.aborted) {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Could not establish Gemini 4 Live voice session.";
        setConnectionState("fallback");
        setError(`${message} Switched to standard debrief mode.`);
      }
    },
    [apiKey, runId, teardownLiveSession]
  );

  useEffect(() => {
    setMessages([]);
    setError(null);
    setQuestion("");

    if (!personaId || !hasPersonaRun) {
      return;
    }

    const controller = new AbortController();
    void connectLiveSession(controller.signal);

    return () => {
      controller.abort();
      teardownLiveSession();
    };
  }, [connectLiveSession, hasPersonaRun, personaId, teardownLiveSession]);

  if (!persona || !personaRun) {
    return null;
  }

  const playWavDataUrl = (audioDataUrl: string | null) => {
    stopReplayAudio();
    const engine = engineRef.current;
    engine?.unlock();
    engine?.interruptOutput(setIsPersonaSpeaking);
    if (!audioDataUrl) {
      return;
    }
    const playFallbackHtmlAudio = () => {
      const audio = new Audio(audioDataUrl);
      replayAudioRef.current = audio;
      setIsPersonaSpeaking(true);
      audio.onended = () => setIsPersonaSpeaking(false);
      audio.onerror = () => setIsPersonaSpeaking(false);
      audio.play().catch(() => {
        setIsPersonaSpeaking(false);
      });
    };
    if (engine) {
      void engine
        .playAudioDataUrl(audioDataUrl, setIsPersonaSpeaking)
        .then((played) => {
          if (!played) {
            playFallbackHtmlAudio();
          }
        });
      return;
    }
    playFallbackHtmlAudio();
  };

  const handleToggleMic = async () => {
    setError(null);
    const engine = engineRef.current;
    engine?.unlock();
    const session = sessionRef.current;

    if (isMicActive) {
      engine?.stopMic();
      setIsMicActive(false);
      try {
        session?.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // Ignore send errors on closing socket.
      }
      return;
    }

    if (!engine || !session || connectionState !== "connected") {
      await connectLiveSession();
      return;
    }

    stopReplayAudio();
    engine.interruptOutput(setIsPersonaSpeaking);

    try {
      await engine.startMic((base64Pcm16k) => {
        const activeSession = sessionRef.current;
        if (!activeSession) {
          return;
        }
        try {
          activeSession.sendRealtimeInput({
            audio: {
              data: base64Pcm16k,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch {
          // Ignore send failures if socket closed mid-stream.
        }
      });
      setIsMicActive(true);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable.";
      setError(message);
      setIsMicActive(false);
    }
  };

  const handleInterruptPersona = () => {
    stopReplayAudio();
    engineRef.current?.interruptOutput(setIsPersonaSpeaking);
    setIsLoading(false);
  };

  const askQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || isLoading) {
      return;
    }

    setError(null);
    stopReplayAudio();
    engineRef.current?.unlock();

    if (connectionState === "connected" && sessionRef.current) {
      engineRef.current?.interruptOutput(setIsPersonaSpeaking);
      pendingQuestionRef.current = trimmed;
      pendingAnswerRef.current = "";
      setLiveUserTranscript(trimmed);
      setLivePersonaTranscript("");
      setQuestion("");
      setIsLoading(true);
      try {
        sessionRef.current.sendRealtimeInput({ text: trimmed });
        return;
      } catch {
        setIsLoading(false);
        setConnectionState("fallback");
      }
    }

    setIsLoading(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey) {
        headers["x-gemini-api-key"] = apiKey;
      }

      const res = await fetch(`/api/runs/${runId}/debrief`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          personaId: persona.id,
          question: trimmed,
        }),
      });

      const data = (await res.json()) as {
        answer?: string;
        speechStyle?: string;
        audioBase64?: string | null;
        mimeType?: string;
        fallbackReason?: string;
        error?: string;
      };

      if (!res.ok || !data.answer) {
        setError(data.error || "Failed to get debrief answer.");
        return;
      }

      const audioDataUrl = data.audioBase64
        ? `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`
        : null;

      if (!audioDataUrl && data.fallbackReason) {
        setError(`Voice playback unavailable: ${data.fallbackReason}`);
      }

      const msg: DebriefMessage = {
        id: `${Date.now()}`,
        question: trimmed,
        answer: data.answer,
        speechStyle: data.speechStyle || persona.voice.baselineStyle,
        audioDataUrl,
        source: "fallback",
      };

      setMessages((prev) => [...prev, msg]);
      setQuestion("");
      if (audioDataUrl) {
        playWavDataUrl(audioDataUrl);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Network error during debrief.";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(question);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-zinc-950 border-l border-zinc-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-zinc-100">
                Debrief: {persona.name}
              </h3>
              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-mono text-zinc-300">
                {personaRun.status}
              </span>
              <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-mono text-rose-300">
                peak {Math.round(personaRun.peakFrustration)}% frustration
              </span>
            </div>
            <p className="text-xs text-indigo-300 mt-0.5">{persona.role}</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Voice: {persona.voice.voiceDescription}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              teardownLiveSession();
              onClose();
            }}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close debrief drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Voice Orb Visualizer & Live Mic Controls */}
        <div className="border-b border-zinc-800 bg-zinc-950/90 px-5 py-3 space-y-2.5">
          <VoiceOrbVisualizer
            engine={audioEngine}
            connectionState={connectionState}
            isMicActive={isMicActive}
            isPersonaSpeaking={isPersonaSpeaking}
            frustration={personaRun.peakFrustration}
            personaName={persona.name}
            voiceName={voiceName}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={connectionState === "connecting"}
                onClick={() => void handleToggleMic()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                  isMicActive
                    ? "bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-950/50"
                    : "bg-indigo-600 text-white hover:bg-indigo-500"
                }`}
              >
                {isMicActive ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    Mute Mic (Live)
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Talk with Mic
                  </>
                )}
              </button>

              {isPersonaSpeaking && (
                <button
                  type="button"
                  onClick={handleInterruptPersona}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Interrupt
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                engineRef.current?.unlock();
                void connectLiveSession();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 transition"
            >
              <RefreshCw
                className={`h-3 w-3 ${
                  connectionState === "connecting" ? "animate-spin text-indigo-400" : ""
                }`}
              />
              {connectionState === "connected" ? "Reconnect Voice" : "Connect Live Voice"}
            </button>
          </div>
        </div>

        {/* Recorded Journey Moments Filmstrip */}
        {personaRun.steps.length > 0 && (
          <div className="border-b border-zinc-800 bg-zinc-900/40 px-5 py-2.5">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Click a Moment to Ask About It
            </span>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {personaRun.steps.map((step) => {
                const hasIssue =
                  Boolean(step.uxIssue) ||
                  step.telemetry.deadClickDetected ||
                  step.telemetry.networkErrors.length > 0;
                return (
                  <button
                    key={step.stepIndex}
                    type="button"
                    disabled={isLoading}
                    onClick={() =>
                      void askQuestion(
                        `Tell me what happened on Step ${step.stepIndex} at "${
                          step.telemetry.title || step.telemetry.url
                        }".`
                      )
                    }
                    className="group shrink-0 w-28 rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden text-left hover:border-indigo-500/60 transition disabled:opacity-40"
                    title={step.action.intent}
                  >
                    <div className="relative h-14 w-full bg-zinc-900 overflow-hidden">
                      {step.screenshotBase64 && (
                        <img
                          src={`data:${step.screenshotMimeType || "image/jpeg"};base64,${step.screenshotBase64}`}
                          alt={`Step ${step.stepIndex}`}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                        />
                      )}
                      {hasIssue && (
                        <span
                          className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600/90 text-white"
                          title="Friction or UX bug detected"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="px-2 py-1 flex items-center justify-between text-[10px] font-mono">
                      <span className="text-zinc-300">Step {step.stepIndex}</span>
                      <span
                        className={
                          step.components.frustration >= 70
                            ? "text-rose-400"
                            : step.components.frustration >= 40
                              ? "text-amber-300"
                              : "text-emerald-400"
                        }
                      >
                        {Math.round(step.components.frustration)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Question Chips */}
        <div className="border-b border-zinc-800 bg-zinc-900/30 px-5 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_QUESTIONS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isLoading}
                onClick={() => void askQuestion(chip)}
                className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200 disabled:opacity-40 transition text-left"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation History + Live Streaming Transcript */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
          {messages.length === 0 && !liveUserTranscript && !livePersonaTranscript && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-xs text-zinc-400 leading-relaxed">
              Click <span className="text-indigo-300 font-medium">Talk with Mic</span> to have a real-time spoken conversation with {persona.name}, click any step thumbnail above, or type a question below. Answers stay grounded in their recorded Concordia session.
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className="space-y-2">
              <div className="flex justify-end">
                <div className="rounded-xl rounded-tr-sm bg-indigo-600/20 border border-indigo-500/30 px-3.5 py-2 text-xs text-indigo-100 max-w-[85%]">
                  {msg.question}
                </div>
              </div>

              <div className="rounded-xl rounded-tl-sm border border-zinc-800 bg-zinc-900 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
                      {msg.speechStyle}
                    </span>
                    <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                      {msg.source === "live" ? "gemini-4-live" : "neural-wav"}
                    </span>
                  </div>
                  {msg.audioDataUrl && (
                    <button
                      type="button"
                      onClick={() => playWavDataUrl(msg.audioDataUrl)}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white"
                    >
                      <Volume2 className="h-3 w-3" />
                      Replay
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-100 leading-relaxed">
                  {msg.answer}
                </p>
              </div>
            </div>
          ))}

          {(liveUserTranscript || livePersonaTranscript) && (
            <div className="space-y-2">
              {liveUserTranscript && (
                <div className="flex justify-end">
                  <div className="rounded-xl rounded-tr-sm bg-emerald-600/15 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-100 max-w-[85%]">
                    {liveUserTranscript}
                  </div>
                </div>
              )}
              {livePersonaTranscript && (
                <div className="rounded-xl rounded-tl-sm border border-indigo-500/40 bg-indigo-950/30 p-3.5">
                  <span className="inline-block rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-mono text-indigo-200 mb-1.5 animate-pulse">
                    speaking live...
                  </span>
                  <p className="text-xs text-zinc-100 leading-relaxed">
                    {livePersonaTranscript}
                  </p>
                </div>
              )}
            </div>
          )}

          {isLoading && !livePersonaTranscript && (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              {persona.name} is reflecting on their session...
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Custom Question Input */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-zinc-800 bg-zinc-950 p-4 flex items-center gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask ${persona.name} by voice or type a question...`}
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isLoading || !question.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 transition"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
