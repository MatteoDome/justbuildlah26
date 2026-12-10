import { NextResponse } from "next/server";
import { getRunByShareToken } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(
  _request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { token } = await context.params;
  const run = await getRunByShareToken(token);
  if (!run) {
    return NextResponse.json({ error: "Shared report not found" }, { status: 404 });
  }
  return NextResponse.json({ run }, { status: 200 });
}
