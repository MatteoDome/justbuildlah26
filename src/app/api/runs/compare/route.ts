import { NextResponse } from "next/server";
import { compareRuns } from "@/lib/analysis/diff";
import { canUserAccessRun, getRun } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const baseId = url.searchParams.get("base")?.trim() ?? "";
  const targetId = url.searchParams.get("target")?.trim() ?? "";

  if (!baseId || !targetId) {
    return NextResponse.json(
      { error: "Both base and target runId query parameters are required." },
      { status: 400 }
    );
  }

  const [baseRun, targetRun] = await Promise.all([getRun(baseId), getRun(targetId)]);
  if (!baseRun || !targetRun) {
    return NextResponse.json({ error: "One or both runs not found." }, { status: 404 });
  }

  if (!canUserAccessRun(baseRun) || !canUserAccessRun(targetRun)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const diff = compareRuns(baseRun, targetRun);
  return NextResponse.json({ diff, baseRun, targetRun }, { status: 200 });
}
