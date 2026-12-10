import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/lib/config";
import { normalizeApiKey } from "@/lib/gemini/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const hasServerKey = Boolean(normalizeApiKey(process.env.GEMINI_API_KEY));
  return NextResponse.json(
    {
      hasServerKey,
      agentModel: APP_CONFIG.agentModel,
      fastModel: APP_CONFIG.fastModel,
      ttsModel: APP_CONFIG.ttsModel,
      ciTokenRequired: Boolean(APP_CONFIG.apiToken),
    },
    { status: 200 }
  );
}
