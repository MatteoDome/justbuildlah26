import { NextResponse } from "next/server";
import { LOCAL_WORKSPACE_OWNER_ID } from "@/lib/auth/session";
import { getPresetById } from "@/lib/concordia/presets";
import { deleteSavedPersona, upsertSavedPersona } from "@/lib/store/runStore";
import { ConcordiaPersonaSchema, isSafePersonaId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ personaId: string }>;
}

export async function PUT(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { personaId } = await context.params;

  if (!isSafePersonaId(personaId) || getPresetById(personaId)) {
    return NextResponse.json(
      { error: "Built-in presets and reserved IDs cannot be used; save as a new ID instead." },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ConcordiaPersonaSchema.safeParse({
    ...(typeof rawBody === "object" && rawBody !== null ? rawBody : {}),
    id: personaId,
  });
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid persona payload",
        issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      { status: 400 }
    );
  }

  const updated = upsertSavedPersona(LOCAL_WORKSPACE_OWNER_ID, parsed.data);
  return NextResponse.json({ persona: updated }, { status: 200 });
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { personaId } = await context.params;

  const removed = deleteSavedPersona(LOCAL_WORKSPACE_OWNER_ID, personaId);
  if (!removed) {
    return NextResponse.json({ error: "Custom persona not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
