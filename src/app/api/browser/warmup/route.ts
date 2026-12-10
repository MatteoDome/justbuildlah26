import { NextResponse } from "next/server";
import {
  getBrowserWarmupStatus,
  warmupSharedBrowser,
} from "@/lib/browser/gameMaster";
import {
  getTrustedRequestOrigin,
  validateTargetUrl,
} from "@/lib/security/ssrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(getBrowserWarmupStatus(), { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  let targetUrl: string | undefined;
  try {
    const raw = await request.text();
    if (raw.trim().length > 0) {
      const body: unknown = JSON.parse(raw);
      if (
        typeof body === "object" &&
        body !== null &&
        "targetUrl" in body &&
        typeof (body as { targetUrl?: unknown }).targetUrl === "string"
      ) {
        const candidate = (body as { targetUrl: string }).targetUrl;
        try {
          const validated = await validateTargetUrl(candidate, {
            requestOrigin: getTrustedRequestOrigin(request),
          });
          targetUrl = validated.toString();
        } catch {
          targetUrl = undefined;
        }
      }
    }
  } catch {
    // Ignore malformed optional warmup payload and warm Chromium anyway.
  }

  try {
    const snapshot = await warmupSharedBrowser(targetUrl);
    return NextResponse.json(snapshot, { status: 200 });
  } catch (err: unknown) {
    const error =
      err instanceof Error ? err.message : "Failed to warm up headless Chromium";
    return NextResponse.json({ status: "cold", error }, { status: 500 });
  }
}
