import { NextResponse } from "next/server";
import { getAuthContext, verifyOptionalApiToken } from "@/lib/auth/session";
import { executeLaunchRun } from "@/lib/runs/launchRun";
import { getSuiteById } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ suiteId: string }>;
}

export async function POST(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { suiteId } = await context.params;
  if (!verifyOptionalApiToken(request)) {
    return NextResponse.json(
      { error: "Invalid or missing Bearer token (PERSONAPULSE_API_TOKEN)" },
      { status: 401 }
    );
  }

  const auth = getAuthContext(request);
  const suite = getSuiteById(suiteId, auth.ownerId);
  if (!suite) {
    return NextResponse.json({ error: "Suite not found" }, { status: 404 });
  }

  let overrideUrl: string | undefined;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { targetUrl?: string };
      if (typeof parsed.targetUrl === "string" && parsed.targetUrl.trim()) {
        overrideUrl = parsed.targetUrl.trim();
      }
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON override body" },
      { status: 400 }
    );
  }

  return executeLaunchRun({
    request,
    auth,
    payload: {
      targetUrl: overrideUrl || suite.targetUrl,
      goal: suite.goal,
      mode: suite.mode,
      deviceMode: suite.deviceMode,
      maxSteps: suite.maxSteps,
      personaIds: suite.personaIds,
      customPersonas: [],
      targetConfig: suite.targetConfig ?? null,
      suiteId: suite.id,
    },
  });
}
