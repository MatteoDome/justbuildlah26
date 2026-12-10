import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ackStep,
  canUserMutateRun,
  getRun,
  setRunMode,
  stopRun,
} from "@/lib/store/runStore";
import { RunModeSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const ControlRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ack_step"),
    personaId: z.string().trim().min(1, "personaId is required"),
    stepIndex: z.number().int().min(0),
  }),
  z.object({
    action: z.literal("set_mode"),
    mode: RunModeSchema,
  }),
  z.object({
    action: z.literal("stop"),
  }),
]);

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
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parsed = ControlRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid control payload",
        issues: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  switch (payload.action) {
    case "ack_step":
      ackStep(runId, payload.personaId, payload.stepIndex);
      return NextResponse.json({ ok: true, action: "ack_step" }, { status: 200 });
    case "set_mode":
      setRunMode(runId, payload.mode);
      return NextResponse.json(
        { ok: true, action: "set_mode", mode: payload.mode },
        { status: 200 }
      );
    case "stop":
      stopRun(runId);
      return NextResponse.json({ ok: true, action: "stop" }, { status: 200 });
  }
}
