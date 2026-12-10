import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCAL_WORKSPACE_OWNER_ID } from "@/lib/auth/session";
import { TargetSiteConfigSchema } from "@/lib/runs/launchRun";
import {
  getTrustedRequestOrigin,
  SsrfBlockedError,
  validateTargetUrl,
} from "@/lib/security/ssrf";
import { listSuites, upsertSuite } from "@/lib/store/runStore";
import { DeviceModeSchema, RunModeSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateSuiteSchema = z.object({
  name: z.string().trim().min(1, "Suite name is required").max(100),
  targetUrl: z.string().trim().url("Valid targetUrl required"),
  goal: z.string().trim().min(1, "Goal is required"),
  mode: RunModeSchema.default("fast"),
  deviceMode: DeviceModeSchema.default("persona"),
  maxSteps: z.number().int().min(1).max(30).default(12),
  personaIds: z.array(z.string().trim().min(1)).min(1).max(6),
  targetConfig: TargetSiteConfigSchema.nullable().optional(),
});

export async function GET(): Promise<NextResponse> {
  const suites = listSuites(LOCAL_WORKSPACE_OWNER_ID);
  return NextResponse.json({ suites }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = CreateSuiteSchema.safeParse(rawBody);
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

  const suite = upsertSuite({
    id: randomUUID(),
    ownerUserId: LOCAL_WORKSPACE_OWNER_ID,
    name: parsed.data.name,
    targetUrl: parsed.data.targetUrl,
    goal: parsed.data.goal,
    mode: parsed.data.mode,
    deviceMode: parsed.data.deviceMode,
    maxSteps: parsed.data.maxSteps,
    personaIds: parsed.data.personaIds,
    targetConfig: parsed.data.targetConfig ?? null,
    lastRunId: null,
  });

  return NextResponse.json({ suite }, { status: 201 });
}
