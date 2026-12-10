import { NextResponse } from "next/server";
import { z } from "zod";
import {
  canUserMutateRun,
  getRun,
  saveDebriefMessage,
} from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const SaveDebriefMessageSchema = z.object({
  personaId: z.string().trim().min(1),
  question: z.string().trim().min(1),
  answer: z.string().trim().min(1),
  speechStyle: z.string().trim().default("conversational"),
  source: z.enum(["live", "fallback"]).default("live"),
});

export async function POST(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { runId } = await context.params;
  const run = await getRun(runId);
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!canUserMutateRun(run)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = SaveDebriefMessageSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid debrief message payload" }, { status: 400 });
  }

  if (!Object.prototype.hasOwnProperty.call(run.personaRuns, parsed.data.personaId)) {
    return NextResponse.json(
      { error: `Persona ${parsed.data.personaId} not found in run ${runId}` },
      { status: 404 }
    );
  }

  const record = saveDebriefMessage({
    runId,
    ...parsed.data,
  });

  return NextResponse.json({ message: record }, { status: 201 });
}
