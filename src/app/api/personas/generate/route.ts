import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth/session";
import { getPresetById } from "@/lib/concordia/presets";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import { generateCustomPersona } from "@/lib/gemini/personaGenerator";
import { ensurePersonaVoice } from "@/lib/gemini/voices";
import { upsertSavedPersona } from "@/lib/store/runStore";
import { isSafePersonaId, type ConcordiaPersona } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GeneratePersonaRequestSchema = z.object({
  description: z.string().trim().min(1, "Persona description is required"),
  saveToLibrary: z.boolean().optional().default(true),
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

  const auth = getAuthContext(request);

  try {
    const ai = createGeminiClient(auth.apiKeyOverride);
    const generated = await generateCustomPersona(ai, parsed.data.description);
    const rawId = generated.id;
    const safeId =
      !isSafePersonaId(rawId) || getPresetById(rawId)
        ? `custom-${Date.now().toString(36)}`
        : rawId;
    const personaForVoice: ConcordiaPersona = { ...generated, id: safeId };
    const voiceId = await ensurePersonaVoice(ai, personaForVoice);
    const persona: ConcordiaPersona = {
      ...personaForVoice,
      voice: {
        ...personaForVoice.voice,
        voiceId: voiceId ?? personaForVoice.voice.voiceId,
      },
    };

    if (parsed.data.saveToLibrary) {
      upsertSavedPersona(auth.ownerId, persona);
    }

    return NextResponse.json({ persona }, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }

    const message = err instanceof Error ? err.message : "Failed to generate persona";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
