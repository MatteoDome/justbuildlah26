import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import { generateCustomPersona } from "@/lib/gemini/personaGenerator";
import { ensurePersonaVoice } from "@/lib/gemini/voices";
import type { ConcordiaPersona } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GeneratePersonaRequestSchema = z.object({
  description: z.string().trim().min(1, "Persona description is required"),
});

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parsed = GeneratePersonaRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request payload",
        issues: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const apiKeyOverride = request.headers.get("x-gemini-api-key") ?? undefined;

  try {
    const ai = createGeminiClient(apiKeyOverride);
    const generated = await generateCustomPersona(ai, parsed.data.description);
    const voiceId = await ensurePersonaVoice(ai, generated);
    const persona: ConcordiaPersona = {
      ...generated,
      voice: {
        ...generated.voice,
        voiceId: voiceId ?? generated.voice.voiceId,
      },
    };

    return NextResponse.json({ persona }, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }

    const message = err instanceof Error ? err.message : "Failed to generate persona";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
