import { NextResponse } from "next/server";
import { LOCAL_WORKSPACE_OWNER_ID } from "@/lib/auth/session";
import { getPresetById, PRESET_PERSONAS } from "@/lib/concordia/presets";
import { listSavedPersonas, upsertSavedPersona } from "@/lib/store/runStore";
import { ConcordiaPersonaSchema, isSafePersonaId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const customPersonas = listSavedPersonas(LOCAL_WORKSPACE_OWNER_ID);

  return NextResponse.json(
    {
      presets: PRESET_PERSONAS,
      customPersonas,
    },
    { status: 200 }
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ConcordiaPersonaSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid persona payload",
        issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      { status: 400 }
    );
  }

  if (!isSafePersonaId(parsed.data.id) || getPresetById(parsed.data.id)) {
    return NextResponse.json(
      { error: "Cannot use a reserved or built-in preset persona ID." },
      { status: 400 }
    );
  }

  const saved = upsertSavedPersona(LOCAL_WORKSPACE_OWNER_ID, parsed.data);
  return NextResponse.json({ persona: saved }, { status: 201 });
}
