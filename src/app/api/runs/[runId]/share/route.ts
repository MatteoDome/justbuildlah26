import { NextResponse } from "next/server";
import { z } from "zod";
import {
  canUserMutateRun,
  getRun,
  toggleRunShareToken,
} from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const ShareSchema = z.object({
  enabled: z.boolean().default(true),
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

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ShareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  if (parsed.data.enabled && run.shareToken) {
    return NextResponse.json(
      { shareToken: run.shareToken, sharePath: `/share/${run.shareToken}` },
      { status: 200 }
    );
  }

  const token = await toggleRunShareToken(runId, parsed.data.enabled);
  return NextResponse.json(
    {
      shareToken: token,
      sharePath: token ? `/share/${token}` : null,
    },
    { status: 200 }
  );
}
