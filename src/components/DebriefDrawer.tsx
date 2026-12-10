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
import type { ConcordiaPersona, DebriefRecord, PersonaRunState } from "@/lib/types";

interface DebriefDrawerProps {
  runId: string;
  persona: ConcordiaPersona | undefined;
  personaRun: PersonaRunState | undefined;
  apiKey: string;
  readOnly?: boolean;
  shareToken?: string | null;
  onClose: () => void;
}

interface DebriefMessage {
  id: string;
  question: string;
  answer: string;
  speechStyle: string;
  audioDataUrl: string | null;
  source: "live" | "fallback" | "showcase";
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
  readOnly = false,
  shareToken = null,
  onClose,
}: DebriefDrawerProps) {
  const [question, setQuestion] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<DebriefMessage[]>([]);

  const [connectionState, setConnectionState] =
    useState<LiveConnectionState>(readOnly ? "fallback" : "connecting");
  const [voiceName, setVoiceName] = useState<string>("Aoede");
  const [isMicActive, setIsMicActive] = useState(false);
  const [isPersonaSpeaking, setIsPersonaSpeaking] = useState(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState("");
  const [livePersonaTranscript, setLivePersonaTranscript] = useState("");

  const [audioEngine, setAudioEngine] = useState<LiveVoiceAudioEngine | null>(null);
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
        // Ignore close noise.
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

  const persistLiveTurn = useCallback(
    async (payload: {
      personaId: string;
      question: string;
      answer: string;
      speechStyle: string;
    }) => {
      if (readOnly) return;
      await fetch(`/api/runs/${runId}/debrief/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, source: "live" }),
      }).catch(() => undefined);
    },
    [readOnly, runId]
  );

  const connectLiveSession = useCallback(
    async (signal?: AbortSignal) => {
      const currentPersona = personaRef.current;
      const currentPersonaRun = personaRunRef.current;
      if (!currentPersona || !currentPersonaRun || readOnly) {
        setConnectionState("fallback");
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
              "Live voice session unavailable - using text/standard debrief mode."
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
                const finalAnswer =
                  pendingAnswerRef.current.trim() || "(Spoken voice response)";

                if (finalAnswer || wavUrl) {
                  const committed: DebriefMessage = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    question: finalQuestion,
                    answer: finalAnswer,
                    speechStyle: baselineStyleRef.current,
                    audioDataUrl: wavUrl,
                    source: "live",
                  };
                  setMessages((prev) => [...prev, committed]);
                  void persistLiveTurn({
                    personaId: currentPersona.id,
                    question: finalQuestion,
                    answer: finalAnswer,
                    speechStyle: baselineStyleRef.current,
                  });
                }

                pendingQuestionRef.current = "";
                pendingAnswerRef.current = "";
                setLiveUserTranscript("");
                setLivePersonaTranscript("");
                setIsLoading(false);
              }
            },
            onerror: (err: unknown) => {
              if (signal?.aborted) return;
              const message =
                err && typeof err === "object" && "message" in err
                  ? String((err as { message: unknown }).message)
                  : "Live audio connection error";
              setError(message);
              setIsLoading(false);
            },
            onclose: () => {
              if (signal?.aborted) return;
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
        if (signal?.aborted) return;
        const message =
          err instanceof Error
            ? err.message
            : "Could not establish Gemini 4 Live voice session.";
        setConnectionState("fallback");
        setError(`${message} Switched to standard debrief mode.`);
      }
    },
    [apiKey, persistLiveTurn, readOnly, runId, teardownLiveSession]
  );

  // Load persisted debrief messages + connect live session if interactive.
  useEffect(() => {
    setMessages([]);
    setError(null);
    setQuestion("");

    if (!personaId || !hasPersonaRun) {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/runs/${runId}/debrief?personaId=${encodeURIComponent(personaId)}${
            shareToken ? `&shareToken=${encodeURIComponent(shareToken)}` : ""
          }`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { messages?: DebriefRecord[] };
          if (Array.isArray(data.messages)) {
            setMessages(
              data.messages.map((m) => ({
                id: m.id,
                question: m.question,
                answer: m.answer,
                speechStyle: m.speechStyle,
                audioDataUrl: null,
                source: m.source,
              }))
            );
          }
        }
      } catch {
        // Ignore history fetch errors.
      }
    })();

    if (!readOnly) {
      void connectLiveSession(controller.signal);
    } else {
      setConnectionState("fallback");
    }

    return () => {
      controller.abort();
      teardownLiveSession();
    };
  }, [connectLiveSession, hasPersonaRun, personaId, readOnly, runId, shareToken, teardownLiveSession]);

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
    if (readOnly) return;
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
        // Ignore.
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
        if (!activeSession) return;
        try {
          activeSession.sendRealtimeInput({
            audio: {
              data: base64Pcm16k,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch {
          // Ignore.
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
    if (!trimmed || isLoading || readOnly) {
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
        id?: string;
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

      const msg: DebriefMessage = {
        id: data.id || `${Date.now()}`,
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
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-[var(--pp-bg)] border-l border-[var(--pp-rule-strong)] h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[var(--pp-rule)] bg-[var(--pp-surface)] px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-xl text-[var(--pp-ink)]">
                Debrief: {persona.name}
              </h3>
              <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-muted)]">
                {personaRun.status}
              </span>
              <span className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] px-2 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-fail)]">
                peak {Math.round(personaRun.peakFrustration)}% frustration
              </span>
            </div>
            <p className="text-xs text-[var(--pp-accent)] mt-0.5">{persona.role}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              teardownLiveSession();
              onClose();
            }}
            className="rounded-sm border border-[var(--pp-rule)] p-1.5 text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
            aria-label="Close debrief drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Acoustic Visualizer & Live Controls */}
        {!readOnly && (
          <div className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface)] px-5 py-3 space-y-2.5">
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
                  className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                    isMicActive
                      ? "bg-[var(--pp-pass)] text-white"
                      : "pp-btn-accent"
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
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-warn)]/40 bg-[var(--pp-warn-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--pp-warn)]"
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
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)] transition"
              >
                <RefreshCw
                  className={`h-3 w-3 ${
                    connectionState === "connecting" ? "animate-spin text-[var(--pp-accent)]" : ""
                  }`}
                />
                {connectionState === "connected" ? "Reconnect Voice" : "Connect Live Voice"}
              </button>
            </div>
          </div>
        )}

        {/* Filmstrip */}
        {personaRun.steps.length > 0 && !readOnly && (
          <div className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface-2)]/60 px-5 py-2.5">
            <span className="block text-[10px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--pp-ink-muted)] mb-1.5">
              Click a Moment to Ask About It
            </span>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {personaRun.steps.map((step) => {
                const hasIssue =
                  Boolean(step.uxIssue) ||
                  step.telemetry.deadClickDetected ||
                  step.telemetry.networkErrors.length > 0;
                const mime =
                  step.screenshotMimeType ||
                  (step.screenshotBase64.startsWith("PHN2Zy") ? "image/svg+xml" : "image/jpeg");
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
                    className="group shrink-0 w-28 rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] overflow-hidden text-left hover:border-[var(--pp-accent)] transition disabled:opacity-40"
                    title={step.action.intent}
                  >
                    <div className="relative h-14 w-full bg-[var(--pp-stage-bg)] overflow-hidden">
                      {step.screenshotBase64 && (
                        <img
                          src={`data:${mime};base64,${step.screenshotBase64}`}
                          alt={`Step ${step.stepIndex}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                      {hasIssue && (
                        <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-sm bg-[var(--pp-fail)] text-white">
                          <AlertTriangle className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="px-2 py-1 flex items-center justify-between text-[10px] font-mono-tabular">
                      <span className="text-[var(--pp-ink)]">Step {step.stepIndex}</span>
                      <span
                        className={
                          step.components.frustration >= 70
                            ? "text-[var(--pp-fail)]"
                            : step.components.frustration >= 40
                              ? "text-[var(--pp-warn)]"
                              : "text-[var(--pp-pass)]"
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

        {/* Quick Questions */}
        {!readOnly && (
          <div className="border-b border-[var(--pp-rule)] bg-[var(--pp-surface)] px-5 py-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_QUESTIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isLoading}
                  onClick={() => void askQuestion(chip)}
                  className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-2.5 py-1 text-[11px] text-[var(--pp-ink-muted)] hover:border-[var(--pp-accent)] hover:text-[var(--pp-ink)] disabled:opacity-40 transition text-left"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Conversation History */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
          {messages.length === 0 && !liveUserTranscript && !livePersonaTranscript && (
            <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 text-xs text-[var(--pp-ink-muted)] leading-relaxed">
              {readOnly
                ? "No saved debrief interview messages recorded for this persona yet."
                : `Click Talk with Mic for a live spoken debrief with ${persona.name}, or type a question below. All messages are saved to this run's dossier.`}
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className="space-y-2">
              <div className="flex justify-end">
                <div className="rounded-sm bg-[var(--pp-accent-soft)] border border-[var(--pp-accent)]/35 px-3.5 py-2 text-xs text-[var(--pp-ink)] max-w-[85%]">
                  {msg.question}
                </div>
              </div>

              <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface-2)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)]">
                      {msg.speechStyle}
                    </span>
                    <span className="rounded-sm border border-[var(--pp-rule)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-ink-faint)]">
                      {msg.source}
                    </span>
                  </div>
                  {msg.audioDataUrl && (
                    <button
                      type="button"
                      onClick={() => playWavDataUrl(msg.audioDataUrl)}
                      className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule)] px-2 py-0.5 text-[11px] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
                    >
                      <Volume2 className="h-3 w-3" />
                      Replay
                    </button>
                  )}
                </div>
                <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                  {msg.answer}
                </p>
              </div>
            </div>
          ))}

          {(liveUserTranscript || livePersonaTranscript) && (
            <div className="space-y-2">
              {liveUserTranscript && (
                <div className="flex justify-end">
                  <div className="rounded-sm bg-[var(--pp-pass-soft)] border border-[var(--pp-pass)]/35 px-3.5 py-2 text-xs text-[var(--pp-ink)] max-w-[85%]">
                    {liveUserTranscript}
                  </div>
                </div>
              )}
              {livePersonaTranscript && (
                <div className="rounded-sm border border-[var(--pp-accent)]/40 bg-[var(--pp-accent-soft)] p-3.5">
                  <span className="inline-block rounded-sm bg-[var(--pp-surface)] px-1.5 py-0.5 text-[10px] font-mono-tabular text-[var(--pp-accent)] mb-1.5 animate-pulse">
                    speaking live...
                  </span>
                  <p className="text-xs text-[var(--pp-ink)] leading-relaxed">
                    {livePersonaTranscript}
                  </p>
                </div>
              )}
            </div>
          )}

          {isLoading && !livePersonaTranscript && (
            <div className="flex items-center gap-2 text-xs text-[var(--pp-ink-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--pp-accent)]" />
              {persona.name} is reflecting on their session...
            </div>
          )}

          {error && (
            <div className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-3 text-xs text-[var(--pp-fail)]">
              {error}
            </div>
          )}
        </div>

        {/* Input */}
        {!readOnly && (
          <form
            onSubmit={handleSubmit}
            className="border-t border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 flex items-center gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask ${persona.name} by voice or type a question...`}
              className="flex-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-3 py-2 text-xs text-[var(--pp-ink)] placeholder:text-[var(--pp-ink-faint)] focus:border-[var(--pp-accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || !question.trim()}
              className="inline-flex items-center gap-1.5 rounded-sm pp-btn-accent px-3.5 py-2 text-xs font-semibold disabled:opacity-40 transition"
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
