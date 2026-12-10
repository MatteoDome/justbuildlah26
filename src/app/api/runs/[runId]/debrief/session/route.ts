import { Modality } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth/session";
import { APP_CONFIG } from "@/lib/config";
import { createGeminiAlphaClient, MissingApiKeyError } from "@/lib/gemini/client";
import { buildPersonaDebriefSystemInstruction } from "@/lib/gemini/personaGenerator";
import { resolveLiveVoiceName } from "@/lib/gemini/voices";
import { canUserMutateRun, getRun } from "@/lib/store/runStore";
import type { ConcordiaPersona } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const DebriefSessionRequestSchema = z.object({
  personaId: z.string().trim().min(1, "personaId is required"),
});

export async function POST(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { runId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parsed = DebriefSessionRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid debrief session payload",
        issues: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const run = await getRun(runId);
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const auth = getAuthContext(request);
  if (!canUserMutateRun(run)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const { personaId } = parsed.data;
  const persona = run.personas.find((p: ConcordiaPersona) => p.id === personaId);
  const personaRun = Object.prototype.hasOwnProperty.call(run.personaRuns, personaId)
    ? run.personaRuns[personaId]
    : undefined;

  if (!persona || !personaRun) {
    return NextResponse.json(
      { error: `Persona ${personaId} not found in run ${runId}` },
      { status: 404 }
    );
  }

  try {
    const alphaAi = createGeminiAlphaClient(auth.apiKeyOverride);
    const expireTime = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const voiceName = resolveLiveVoiceName(persona.voice.voiceId, persona);
    const systemInstruction = buildPersonaDebriefSystemInstruction(
      persona,
      personaRun
    );

    const token = await alphaAi.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: APP_CONFIG.ttsModel,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: systemInstruction }],
            },
          },
        },
      },
    });

    if (!token?.name) {
      throw new Error("Failed to provision Live API ephemeral token");
    }

    return NextResponse.json(
      {
        ephemeralToken: token.name,
        apiVersion: "v1alpha",
        model: APP_CONFIG.ttsModel,
        voiceName,
        systemInstruction,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message =
      err instanceof Error ? err.message : "Failed to initialize live debrief session";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
