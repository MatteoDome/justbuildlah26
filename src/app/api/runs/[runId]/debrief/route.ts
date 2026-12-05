import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import { answerPersonaDebrief } from "@/lib/gemini/personaGenerator";
import { ensurePersonaVoice, synthesizeVoiceover } from "@/lib/gemini/voices";
import { getRun } from "@/lib/store/runStore";
import type { ConcordiaPersona } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const DebriefRequestSchema = z.object({
  personaId: z.string().trim().min(1, "personaId is required"),
  question: z.string().trim().min(1, "question is required"),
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

  const parsed = DebriefRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid debrief payload",
        issues: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const run = await getRun(runId);
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const { personaId, question } = parsed.data;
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

  const apiKeyOverride = request.headers.get("x-gemini-api-key") ?? undefined;

  try {
    const ai = createGeminiClient(apiKeyOverride);
    const { answer, speechStyle } = await answerPersonaDebrief(
      ai,
      persona,
      personaRun,
      question
    );
    const voiceId = persona.voice.voiceId ?? (await ensurePersonaVoice(ai, persona));
    const voiceover = await synthesizeVoiceover(ai, answer, speechStyle, voiceId, persona);

    return NextResponse.json(
      {
        answer,
        speechStyle,
        audioBase64: voiceover.audioBase64,
        mimeType: voiceover.mimeType,
        ...(voiceover.fallbackReason ? { fallbackReason: voiceover.fallbackReason } : {}),
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }

    const message = err instanceof Error ? err.message : "Failed to answer debrief question";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
