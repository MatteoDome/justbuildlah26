import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/session";
import { executeLaunchRun, LaunchRunPayloadSchema } from "@/lib/runs/launchRun";
import { listRunSummaries } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const runs = listRunSummaries();
  return NextResponse.json({ runs }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parsed = LaunchRunPayloadSchema.safeParse(rawBody);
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
  return executeLaunchRun({ request, auth, payload: parsed.data });
}
