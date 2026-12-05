import { NextResponse } from "next/server";
import { z } from "zod";
import { startStressTestRun } from "@/lib/concordia/agentLoop";
import { applyDeviceModeToPersona, getPresetById } from "@/lib/concordia/presets";
import { APP_CONFIG } from "@/lib/config";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import { createRunRecord, listRuns } from "@/lib/store/runStore";
import {
  type ConcordiaPersona,
  ConcordiaPersonaSchema,
  DeviceModeSchema,
  RunModeSchema,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateRunRequestSchema = z.object({
  targetUrl: z
    .string()
    .trim()
    .url("targetUrl must be a valid URL")
    .refine(
      (url) => url.startsWith("http://") || url.startsWith("https://"),
      "targetUrl must use http:// or https://"
    ),
  goal: z.string().trim().min(1, "goal is required"),
  mode: RunModeSchema.default("story"),
  deviceMode: DeviceModeSchema.default("desktop"),
  maxSteps: z.number().int().min(1).max(30).default(APP_CONFIG.defaultMaxSteps),
  personaIds: z.array(z.string().trim().min(1)).default([]),
  customPersonas: z.array(ConcordiaPersonaSchema).default([]),
});

export async function GET(): Promise<NextResponse> {
  const runs = await listRuns();
  return NextResponse.json({ runs }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parsed = CreateRunRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid request payload",
        issues: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const { targetUrl, goal, mode, deviceMode, maxSteps, personaIds, customPersonas } = parsed.data;

  const customById = new Map<string, ConcordiaPersona>();
  for (const custom of customPersonas) {
    customById.set(custom.id, custom);
  }

  const resolvedMap = new Map<string, ConcordiaPersona>();
  for (const personaId of personaIds) {
    const preset = customById.get(personaId) ?? getPresetById(personaId);
    if (!preset) {
      return NextResponse.json(
        { error: `Unknown persona ID: ${personaId}` },
        { status: 400 }
      );
    }
    resolvedMap.set(preset.id, preset);
  }

  for (const custom of customPersonas) {
    if (!resolvedMap.has(custom.id)) {
      resolvedMap.set(custom.id, custom);
    }
  }

  const personas = Array.from(resolvedMap.values()).map((persona) =>
    applyDeviceModeToPersona(persona, deviceMode)
  );
  if (personas.length < 1 || personas.length > 3) {
    return NextResponse.json(
      { error: "Select between 1 and 3 personas for a stress-test run" },
      { status: 400 }
    );
  }

  const apiKeyOverride = request.headers.get("x-gemini-api-key") ?? undefined;

  try {
    createGeminiClient(apiKeyOverride);
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "Failed to initialize Gemini client";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const run = await createRunRecord({
    targetUrl,
    goal,
    mode,
    maxSteps,
    personas,
  });

  void Promise.resolve(startStressTestRun({ run, apiKeyOverride })).catch(
    (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Stress test run ${run.runId} failed:`, message);
    }
  );

  return NextResponse.json({ runId: run.runId, run }, { status: 201 });
}
