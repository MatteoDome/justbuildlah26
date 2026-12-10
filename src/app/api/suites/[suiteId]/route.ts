import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCAL_WORKSPACE_OWNER_ID } from "@/lib/auth/session";
import { TargetSiteConfigSchema } from "@/lib/runs/launchRun";
import {
  getTrustedRequestOrigin,
  SsrfBlockedError,
  validateTargetUrl,
} from "@/lib/security/ssrf";
import { deleteSuite, getSuiteById, upsertSuite } from "@/lib/store/runStore";
import { DeviceModeSchema, RunModeSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ suiteId: string }>;
}

const UpdateSuiteSchema = z.object({
  name: z.string().trim().min(1).max(100),
  targetUrl: z.string().trim().url(),
  goal: z.string().trim().min(1),
  mode: RunModeSchema.default("fast"),
  deviceMode: DeviceModeSchema.default("persona"),
  maxSteps: z.number().int().min(1).max(30).default(12),
  personaIds: z.array(z.string().trim().min(1)).min(1).max(6),
  targetConfig: TargetSiteConfigSchema.nullable().optional(),
});

export async function PUT(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { suiteId } = await context.params;

  const existing = getSuiteById(suiteId, LOCAL_WORKSPACE_OWNER_ID);
  if (!existing) {
    return NextResponse.json({ error: "Suite not found" }, { status: 404 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = UpdateSuiteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid suite payload" },
      { status: 400 }
    );
  }

  try {
    await validateTargetUrl(parsed.data.targetUrl, {
      requestOrigin: getTrustedRequestOrigin(request),
    });
  } catch (err: unknown) {
    const message =
      err instanceof SsrfBlockedError ? err.message : "Invalid or blocked target URL";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const updated = upsertSuite({
    ...existing,
    ...parsed.data,
    targetConfig: parsed.data.targetConfig ?? null,
  });

  return NextResponse.json({ suite: updated }, { status: 200 });
}

export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { suiteId } = await context.params;

  const deleted = deleteSuite(suiteId, LOCAL_WORKSPACE_OWNER_ID);
  if (!deleted) {
    return NextResponse.json({ error: "Suite not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
