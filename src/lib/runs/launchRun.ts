import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCAL_WORKSPACE_OWNER_ID, type AuthContext } from "@/lib/auth/session";
import { startStressTestRun } from "@/lib/concordia/agentLoop";
import { applyDeviceModeToPersona, getPresetById } from "@/lib/concordia/presets";
import { APP_CONFIG } from "@/lib/config";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import {
  getTrustedRequestOrigin,
  SsrfBlockedError,
  validateTargetUrl,
} from "@/lib/security/ssrf";
import {
  createRunRecord,
  getActiveRunningCount,
  getSuiteById,
  listSavedPersonas,
  markRunActive,
  markRunInactive,
  updateSuiteLastRun,
} from "@/lib/store/runStore";
import {
  type ConcordiaPersona,
  ConcordiaPersonaSchema,
  DeviceModeSchema,
  RunModeSchema,
  type TargetSiteConfig,
} from "@/lib/types";

export const TargetSiteCookieSchema = z.object({
  name: z.string().trim().min(1),
  value: z.string(),
  domain: z.string().trim().optional(),
  path: z.string().trim().optional(),
  url: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z
      .string()
      .trim()
      .url("Cookie url must be a valid URL")
      .refine(
        (u) => u.startsWith("http://") || u.startsWith("https://"),
        "Cookie url must use http:// or https://"
      )
      .optional()
  ),
});

export const TargetSiteConfigSchema = z.object({
  headers: z.record(z.string(), z.string()).optional(),
  cookies: z.array(TargetSiteCookieSchema).max(20).optional(),
  testCredentials: z
    .object({
      email: z.string().trim().optional(),
      password: z.string().optional(),
      notes: z.string().trim().optional(),
    })
    .optional(),
  domainLock: z.boolean().optional(),
  blockDestructiveSubmits: z.boolean().optional(),
});

export const LaunchRunPayloadSchema = z.object({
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
  targetConfig: TargetSiteConfigSchema.nullable().optional(),
  suiteId: z.string().trim().optional().nullable(),
});

export type LaunchRunPayload = z.infer<typeof LaunchRunPayloadSchema>;

/**
 * Shared execution pipeline for launching a stress-test run from `/api/runs`
 * or `/api/suites/[suiteId]/trigger`. Enforces SSRF, persona resolution,
 * concurrency caps, and API key availability.
 */
export async function executeLaunchRun(params: {
  request: Request;
  auth: AuthContext;
  payload: LaunchRunPayload;
}): Promise<NextResponse> {
  const { request, auth, payload } = params;
  const reqOrigin = getTrustedRequestOrigin(request);

  try {
    await validateTargetUrl(payload.targetUrl, { requestOrigin: reqOrigin });
  } catch (err: unknown) {
    const message =
      err instanceof SsrfBlockedError ? err.message : "Invalid or blocked target URL";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const savedById = new Map<string, ConcordiaPersona>();
  for (const saved of listSavedPersonas(auth.ownerId)) {
    savedById.set(saved.id, saved);
  }
  const customById = new Map<string, ConcordiaPersona>();
  for (const custom of payload.customPersonas) {
    customById.set(custom.id, custom);
  }

  const resolvedMap = new Map<string, ConcordiaPersona>();
  for (const personaId of payload.personaIds) {
    const match =
      customById.get(personaId) ??
      savedById.get(personaId) ??
      getPresetById(personaId);
    if (!match) {
      return NextResponse.json(
        { error: `Unknown persona ID: ${personaId}` },
        { status: 400 }
      );
    }
    resolvedMap.set(match.id, match);
  }

  for (const custom of payload.customPersonas) {
    if (!resolvedMap.has(custom.id)) {
      resolvedMap.set(custom.id, custom);
    }
  }

  const personas = Array.from(resolvedMap.values()).map((persona) =>
    applyDeviceModeToPersona(persona, payload.deviceMode)
  );
  if (personas.length < 1 || personas.length > 6) {
    return NextResponse.json(
      { error: "Select between 1 and 6 personas for a stress-test run" },
      { status: 400 }
    );
  }

  if (getActiveRunningCount() >= APP_CONFIG.maxConcurrentRuns) {
    return NextResponse.json(
      {
        error: `Server browser capacity reached (${APP_CONFIG.maxConcurrentRuns} active runs). Please wait a moment and retry.`,
      },
      { status: 429 }
    );
  }

  try {
    createGeminiClient(auth.apiKeyOverride);
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message =
      err instanceof Error ? err.message : "Failed to initialize Gemini client";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  if (payload.suiteId) {
    const ownedSuite = getSuiteById(payload.suiteId, auth.ownerId);
    if (!ownedSuite) {
      return NextResponse.json({ error: "Suite not found" }, { status: 404 });
    }
  }

  const rawTargetConfig = payload.targetConfig ?? null;
  const targetOrigin = new URL(payload.targetUrl).origin;
  const targetConfig: TargetSiteConfig | null = rawTargetConfig
    ? {
        ...rawTargetConfig,
        cookies: rawTargetConfig.cookies?.map((c) => ({
          ...c,
          url: c.url || (!c.domain ? targetOrigin : undefined),
        })),
      }
    : null;

  let run;
  try {
    run = createRunRecord({
      targetUrl: payload.targetUrl,
      goal: payload.goal,
      mode: payload.mode,
      deviceMode: payload.deviceMode,
      maxSteps: payload.maxSteps,
      personas,
      ownerUserId: auth.ownerId || LOCAL_WORKSPACE_OWNER_ID,
      suiteId: payload.suiteId ?? null,
      targetConfig,
    });
    markRunActive(run.runId);

    if (payload.suiteId) {
      updateSuiteLastRun(payload.suiteId, run.runId);
    }

    startStressTestRun({
      run,
      apiKeyOverride: auth.apiKeyOverride,
      targetConfig,
      ssrfOptions: { requestOrigin: reqOrigin },
    });
  } catch (err: unknown) {
    if (run) {
      markRunInactive(run.runId);
    }
    const message = err instanceof Error ? err.message : "Failed to start run";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json(
    {
      runId: run.runId,
      run,
      keyMode: auth.hasByok ? "byok" : "env",
    },
    { status: 201 }
  );
}
