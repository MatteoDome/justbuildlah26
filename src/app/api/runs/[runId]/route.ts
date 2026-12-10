import { NextResponse } from "next/server";
import {
  canUserAccessRun,
  deleteRunRecord,
  getRun,
} from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

export async function GET(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { runId } = await context.params;
  const run = await getRun(runId);
  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!canUserAccessRun(run)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  return NextResponse.json({ run }, { status: 200 });
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { runId } = await context.params;

  const deleted = await deleteRunRecord(runId);
  if (!deleted) {
    return NextResponse.json(
      { error: "Run not found or cannot be deleted" },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
