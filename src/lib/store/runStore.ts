import { randomBytes, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { LOCAL_WORKSPACE_OWNER_ID } from "@/lib/auth/session";
import { getVideosBaseDir } from "@/lib/browser/videoProcessor";
import { APP_CONFIG } from "@/lib/config";
import { getDb, getDbPath } from "@/lib/db/sqlite";
import { ensureShowcaseSeeded } from "@/lib/showcase/seedShowcase";
import {
  cleanupExpiredAssets,
  deleteRunAssets,
  readAssetAsBase64,
  sanitizePathSegment,
  writeBase64Asset,
} from "@/lib/storage/assetStore";
import {
  isSafePersonaId,
  type ConcordiaPersona,
  type DebriefRecord,
  type PersonaRunState,
  type RedactedTargetSiteConfig,
  type RunMode,
  type RunStreamEvent,
  type RunSummary,
  type StressTestRun,
  type TargetSiteConfig,
  type TestSuite,
} from "@/lib/types";

interface PendingAckEntry {
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
}

interface RunStoreState {
  runs: Map<string, StressTestRun>;
  events: Map<string, RunStreamEvent[]>;
  listeners: Map<string, Set<(event: RunStreamEvent) => void>>;
  pendingAcks: Map<string, Map<string, PendingAckEntry>>;
  abortControllers: Map<string, AbortController>;
  liveModes: Map<string, RunMode>;
  writeQueue: Map<string, Promise<void>>;
  targetConfigs: Map<string, TargetSiteConfig>;
  deletedRunIds: Set<string>;
  activeRunIds: Set<string>;
  writtenAssets: Set<string>;
  orphansReconciled: boolean;
  lastAssetCleanupAt: number;
}

const ASSET_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_CACHED_COMPLETED_RUNS = 12;
const MAX_DELETED_RUN_ID_CACHE = 500;
const MAX_BUFFERED_EVENTS_PER_RUN = 100;

const globalForStore = globalThis as unknown as {
  __personapulseRunStore?: RunStoreState;
};

function getStore(): RunStoreState {
  if (!globalForStore.__personapulseRunStore) {
    globalForStore.__personapulseRunStore = {
      runs: new Map(),
      events: new Map(),
      listeners: new Map(),
      pendingAcks: new Map(),
      abortControllers: new Map(),
      liveModes: new Map(),
      writeQueue: new Map(),
      targetConfigs: new Map(),
      deletedRunIds: new Set(),
      activeRunIds: new Set(),
      writtenAssets: new Set(),
      orphansReconciled: false,
      lastAssetCleanupAt: 0,
    };
  }
  if (!globalForStore.__personapulseRunStore.writeQueue) {
    globalForStore.__personapulseRunStore.writeQueue = new Map();
  }
  if (!globalForStore.__personapulseRunStore.targetConfigs) {
    globalForStore.__personapulseRunStore.targetConfigs = new Map();
  }
  if (!globalForStore.__personapulseRunStore.deletedRunIds) {
    globalForStore.__personapulseRunStore.deletedRunIds = new Set();
  }
  if (!globalForStore.__personapulseRunStore.activeRunIds) {
    globalForStore.__personapulseRunStore.activeRunIds = new Set();
  }
  if (!globalForStore.__personapulseRunStore.writtenAssets) {
    globalForStore.__personapulseRunStore.writtenAssets = new Set();
  }
  if (typeof globalForStore.__personapulseRunStore.orphansReconciled !== "boolean") {
    globalForStore.__personapulseRunStore.orphansReconciled = false;
  }
  if (typeof globalForStore.__personapulseRunStore.lastAssetCleanupAt !== "number") {
    globalForStore.__personapulseRunStore.lastAssetCleanupAt = 0;
  }
  return globalForStore.__personapulseRunStore;
}

function makeAckKey(personaId: string, stepIndex: number): string {
  return `${personaId}:${stepIndex}`;
}

function resolveAllPendingAcks(runId: string): void {
  const store = getStore();
  const runAcks = store.pendingAcks.get(runId);
  if (!runAcks) {
    return;
  }
  for (const entry of runAcks.values()) {
    clearTimeout(entry.timer);
    entry.resolve();
  }
  runAcks.clear();
  store.pendingAcks.delete(runId);
}

export function redactTargetConfig(
  config?: TargetSiteConfig | null
): RedactedTargetSiteConfig | null {
  if (!config) {
    return null;
  }
  const headerKeys = Object.keys(config.headers ?? {});
  const cookieNames = (config.cookies ?? []).map((c) => c.name);
  const hasTestCredentials = Boolean(
    config.testCredentials?.email || config.testCredentials?.password
  );
  return {
    headerKeys,
    cookieNames,
    hasTestCredentials,
    domainLock: Boolean(config.domainLock),
    blockDestructiveSubmits: config.blockDestructiveSubmits !== false,
  };
}

export function buildRunSummary(run: StressTestRun): RunSummary {
  const personaRuns = Object.values(run.personaRuns);
  const completedCount = personaRuns.filter((p) => p.status === "completed").length;
  const abandonedCount = personaRuns.filter(
    (p) => p.status === "abandoned" || p.status === "blocked_by_bot_gate"
  ).length;
  const peakFrustration = personaRuns.reduce(
    (max, p) => Math.max(max, p.peakFrustration),
    0
  );

  return {
    runId: run.runId,
    ownerUserId: run.ownerUserId ?? null,
    suiteId: run.suiteId ?? null,
    targetUrl: run.targetUrl,
    goal: run.goal,
    mode: run.mode,
    maxSteps: run.maxSteps,
    status: run.status,
    isShowcase: Boolean(run.isShowcase),
    shareToken: run.shareToken ?? null,
    personaCount: run.personas.length,
    completedCount,
    abandonedCount,
    peakFrustration,
    overallScore: run.synthesis?.overallScore ?? null,
    totalIssues: run.synthesis?.issues.length ?? 0,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
  };
}

/**
 * Extracts large step screenshot and audio base64 payloads into files under
 * `assets/<runId>/` before writing `data_json` to SQLite, keeping DB rows small.
 */
async function externalizeRunAssets(run: StressTestRun): Promise<StressTestRun> {
  const store = getStore();
  const cloned = structuredClone(run);

  for (const pRun of Object.values(cloned.personaRuns)) {
    const safePersona = sanitizePathSegment(pRun.personaId, "persona");
    if (pRun.initialScreenshotBase64 && !pRun.initialScreenshotBase64.startsWith("asset:")) {
      const fileName = `init-${safePersona}.jpg`;
      const assetKey = `${cloned.runId}:${fileName}`;
      if (!store.writtenAssets.has(assetKey)) {
        await writeBase64Asset({
          runId: cloned.runId,
          fileName,
          base64Data: pRun.initialScreenshotBase64,
        });
        store.writtenAssets.add(assetKey);
      }
      pRun.initialScreenshotBase64 = `asset:${fileName}`;
    }

    for (const step of pRun.steps) {
      if (step.screenshotBase64 && !step.screenshotBase64.startsWith("asset:")) {
        const ext = step.screenshotMimeType === "image/svg+xml" ? "svg" : "jpg";
        const fileName = `step-${safePersona}-${step.stepIndex}.${ext}`;
        const assetKey = `${cloned.runId}:${fileName}`;
        if (!store.writtenAssets.has(assetKey)) {
          await writeBase64Asset({
            runId: cloned.runId,
            fileName,
            base64Data: step.screenshotBase64,
          });
          store.writtenAssets.add(assetKey);
        }
        step.screenshotBase64 = `asset:${fileName}`;
      }

      if (step.voiceover?.audioBase64 && !step.voiceover.audioBase64.startsWith("asset:")) {
        const fileName = `audio-${safePersona}-${step.stepIndex}.wav`;
        const assetKey = `${cloned.runId}:${fileName}`;
        if (!store.writtenAssets.has(assetKey)) {
          await writeBase64Asset({
            runId: cloned.runId,
            fileName,
            base64Data: step.voiceover.audioBase64,
          });
          store.writtenAssets.add(assetKey);
        }
        step.voiceover.audioBase64 = `asset:${fileName}`;
      }
    }
  }

  return cloned;
}

async function hydrateRunAssets(run: StressTestRun): Promise<StressTestRun> {
  for (const pRun of Object.values(run.personaRuns)) {
    if (pRun.initialScreenshotBase64?.startsWith("asset:")) {
      const fileName = pRun.initialScreenshotBase64.slice(6);
      pRun.initialScreenshotBase64 = (await readAssetAsBase64(run.runId, fileName)) ?? "";
    }
    for (const step of pRun.steps) {
      if (step.screenshotBase64?.startsWith("asset:")) {
        const fileName = step.screenshotBase64.slice(6);
        step.screenshotBase64 = (await readAssetAsBase64(run.runId, fileName)) ?? "";
      }
      if (step.voiceover?.audioBase64?.startsWith("asset:")) {
        const fileName = step.voiceover.audioBase64.slice(6);
        step.voiceover.audioBase64 = await readAssetAsBase64(run.runId, fileName);
      }
    }
  }
  return run;
}

async function persistRunToDb(run: StressTestRun): Promise<void> {
  const store = getStore();
  if (store.deletedRunIds.has(run.runId)) {
    return;
  }
  const db = getDb();
  const externalized = await externalizeRunAssets(run);
  if (store.deletedRunIds.has(run.runId)) {
    return;
  }
  const summary = buildRunSummary(run);
  const targetConfig = store.targetConfigs.get(run.runId) ?? null;

  db.prepare(
    `INSERT INTO runs (
       run_id, owner_user_id, suite_id, target_url, goal, mode, max_steps, status,
       is_showcase, share_token, target_config_json, summary_json, synthesis_json,
       data_json, created_at, completed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id) DO UPDATE SET
       status = excluded.status,
       mode = excluded.mode,
       share_token = COALESCE(runs.share_token, excluded.share_token),
       summary_json = excluded.summary_json,
       synthesis_json = excluded.synthesis_json,
       data_json = excluded.data_json,
       completed_at = excluded.completed_at`
  ).run(
    run.runId,
    run.ownerUserId ?? null,
    run.suiteId ?? null,
    run.targetUrl,
    run.goal,
    run.mode,
    run.maxSteps,
    run.status,
    run.isShowcase ? 1 : 0,
    run.shareToken ?? null,
    targetConfig ? JSON.stringify(targetConfig) : null,
    JSON.stringify(summary),
    run.synthesis ? JSON.stringify(run.synthesis) : null,
    JSON.stringify(externalized),
    run.createdAt,
    run.completedAt ?? null
  );
}

function enqueueDbWrite(run: StressTestRun): Promise<void> {
  const store = getStore();
  const prev = store.writeQueue.get(run.runId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => persistRunToDb(run));
  store.writeQueue.set(run.runId, next);
  return next;
}

export function createRunRecord(params: {
  targetUrl: string;
  goal: string;
  mode: RunMode;
  maxSteps: number;
  personas: ConcordiaPersona[];
  ownerUserId?: string | null;
  suiteId?: string | null;
  deviceMode?: StressTestRun["deviceMode"];
  targetConfig?: TargetSiteConfig | null;
}): StressTestRun {
  const store = getStore();
  const runId = randomUUID();
  const createdAt = new Date().toISOString();

  const personaRuns: Record<string, PersonaRunState> = {};
  for (const persona of params.personas) {
    if (!isSafePersonaId(persona.id)) {
      throw new Error(`Invalid or reserved persona ID: ${persona.id}`);
    }
    personaRuns[persona.id] = {
      personaId: persona.id,
      personaName: persona.name,
      status: "pending",
      peakFrustration: 0,
      finalFrustration: 0,
      finalConfidence: 100,
      outcomeReason: "",
      steps: [],
      memories: [],
      uxIssues: [],
    };
  }

  if (params.targetConfig) {
    store.targetConfigs.set(runId, params.targetConfig);
  }

  const run: StressTestRun = {
    runId,
    ownerUserId: params.ownerUserId ?? LOCAL_WORKSPACE_OWNER_ID,
    suiteId: params.suiteId ?? null,
    targetUrl: params.targetUrl,
    goal: params.goal,
    mode: params.mode,
    deviceMode: params.deviceMode,
    maxSteps: params.maxSteps,
    status: "running",
    isShowcase: false,
    shareToken: null,
    targetConfig: redactTargetConfig(params.targetConfig),
    synthesis: null,
    createdAt,
    personas: params.personas,
    personaRuns,
  };

  store.deletedRunIds.delete(runId);
  store.runs.set(runId, run);
  store.events.set(runId, []);
  store.liveModes.set(runId, params.mode);
  store.abortControllers.set(runId, new AbortController());

  const nowMs = Date.now();
  if (nowMs - store.lastAssetCleanupAt > ASSET_CLEANUP_INTERVAL_MS) {
    store.lastAssetCleanupAt = nowMs;
    void cleanupExpiredAssets(APP_CONFIG.assetTtlDays).catch(() => undefined);
  }

  void enqueueDbWrite(run).catch(() => undefined);

  return run;
}

export function getRunTargetConfig(runId: string): TargetSiteConfig | null {
  const store = getStore();
  const cached = store.targetConfigs.get(runId);
  if (cached) {
    return cached;
  }
  const db = getDb();
  const row = db
    .prepare(`SELECT target_config_json FROM runs WHERE run_id = ?`)
    .get(runId) as { target_config_json?: string | null } | undefined;
  if (row?.target_config_json) {
    try {
      const parsed = JSON.parse(row.target_config_json) as TargetSiteConfig;
      store.targetConfigs.set(runId, parsed);
      return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

export function saveRunAsync(run: StressTestRun): void {
  const store = getStore();
  if (store.deletedRunIds.has(run.runId)) {
    return;
  }
  store.runs.set(run.runId, run);
  if (!store.liveModes.has(run.runId)) {
    store.liveModes.set(run.runId, run.mode);
  }
  void enqueueDbWrite(run).catch(() => undefined);
}

export async function saveRun(run: StressTestRun): Promise<void> {
  const store = getStore();
  if (store.deletedRunIds.has(run.runId)) {
    return;
  }
  store.runs.set(run.runId, run);
  if (!store.liveModes.has(run.runId)) {
    store.liveModes.set(run.runId, run.mode);
  }
  await enqueueDbWrite(run);
}

function reconcileOrphanedRunData(run: StressTestRun): boolean {
  const store = getStore();
  if (run.status !== "running" || store.activeRunIds.has(run.runId)) {
    return false;
  }
  const now = new Date().toISOString();
  run.status = "error";
  run.completedAt = run.completedAt || now;
  for (const pRun of Object.values(run.personaRuns)) {
    if (pRun.status === "pending" || pRun.status === "running") {
      pRun.status = "error";
      pRun.outcomeReason = pRun.outcomeReason || "Interrupted by server restart.";
      pRun.endedAt = pRun.endedAt || now;
    }
  }
  return true;
}

function reconcileAllOrphanedRunsInDb(): void {
  const store = getStore();
  if (store.orphansReconciled) {
    return;
  }
  store.orphansReconciled = true;
  const db = getDb();
  const rows = db
    .prepare(`SELECT run_id, data_json FROM runs WHERE status = 'running'`)
    .all() as Array<{ run_id: string; data_json: string }>;

  for (const row of rows) {
    if (store.activeRunIds.has(row.run_id)) {
      continue;
    }
    try {
      const parsed = JSON.parse(row.data_json) as StressTestRun;
      if (reconcileOrphanedRunData(parsed)) {
        const summary = buildRunSummary(parsed);
        db.prepare(
          `UPDATE runs SET status = ?, summary_json = ?, data_json = ?, completed_at = ? WHERE run_id = ?`
        ).run(
          parsed.status,
          JSON.stringify(summary),
          JSON.stringify(parsed),
          parsed.completedAt ?? null,
          parsed.runId
        );
      }
    } catch {
      // Skip malformed orphan rows.
    }
  }
}

export async function getRun(runId: string): Promise<StressTestRun | null> {
  const store = getStore();
  if (store.deletedRunIds.has(runId)) {
    return null;
  }
  reconcileAllOrphanedRunsInDb();
  const inMemory = store.runs.get(runId);
  if (inMemory) {
    if (reconcileOrphanedRunData(inMemory)) {
      void enqueueDbWrite(inMemory).catch(() => undefined);
    }
    return inMemory;
  }

  ensureShowcaseSeeded(getDbPath());
  const db = getDb();
  const row = db
    .prepare(`SELECT data_json, share_token, synthesis_json FROM runs WHERE run_id = ?`)
    .get(runId) as
    | { data_json?: string; share_token?: string | null; synthesis_json?: string | null }
    | undefined;

  if (!row?.data_json) {
    return null;
  }

  try {
    const parsed = JSON.parse(row.data_json) as StressTestRun;
    if (row.share_token !== undefined) {
      parsed.shareToken = row.share_token;
    }
    if (row.synthesis_json && !parsed.synthesis) {
      parsed.synthesis = JSON.parse(row.synthesis_json) as StressTestRun["synthesis"];
    }
    if (reconcileOrphanedRunData(parsed)) {
      const summary = buildRunSummary(parsed);
      db.prepare(
        `UPDATE runs SET status = ?, summary_json = ?, data_json = ?, completed_at = ? WHERE run_id = ?`
      ).run(
        parsed.status,
        JSON.stringify(summary),
        JSON.stringify(parsed),
        parsed.completedAt ?? null,
        parsed.runId
      );
    }
    await hydrateRunAssets(parsed);
    if (store.deletedRunIds.has(runId)) {
      return null;
    }
    store.runs.set(runId, parsed);
    if (!store.liveModes.has(runId)) {
      store.liveModes.set(runId, parsed.mode);
    }
    evictCompletedRunsIfNeeded();
    return parsed;
  } catch {
    return null;
  }
}

export async function getRunByShareToken(shareToken: string): Promise<StressTestRun | null> {
  ensureShowcaseSeeded(getDbPath());
  const db = getDb();
  const row = db
    .prepare(`SELECT run_id FROM runs WHERE share_token = ?`)
    .get(shareToken) as { run_id?: string } | undefined;
  if (!row?.run_id) {
    return null;
  }
  const run = await getRun(row.run_id);
  if (!run) {
    return null;
  }
  // Never expose sensitive targetConfig fields on public share views.
  return {
    ...run,
    targetConfig: null,
  };
}

/**
 * Fast summary query that reads `summary_json` directly without deserializing
 * step traces or base64 assets, merged with live in-memory runs for the actor.
 */
export function listRunSummaries(): RunSummary[] {
  ensureShowcaseSeeded(getDbPath());
  reconcileAllOrphanedRunsInDb();
  const db = getDb();
  const store = getStore();
  const rows = db
    .prepare(
      `SELECT summary_json, share_token FROM runs
       ORDER BY created_at DESC LIMIT 100`
    )
    .all() as Array<{ summary_json: string; share_token: string | null }>;

  const byId = new Map<string, RunSummary>();
  for (const row of rows) {
    try {
      const s = JSON.parse(row.summary_json) as RunSummary;
      if (store.deletedRunIds.has(s.runId)) {
        continue;
      }
      s.shareToken = row.share_token;
      byId.set(s.runId, s);
    } catch {
      // Skip invalid rows.
    }
  }

  for (const run of store.runs.values()) {
    if (store.deletedRunIds.has(run.runId)) {
      continue;
    }
    byId.set(run.runId, buildRunSummary(run));
  }

  return Array.from(byId.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export function canUserAccessRun(run: StressTestRun): boolean {
  return Boolean(run.runId);
}

export function canUserMutateRun(run: StressTestRun): boolean {
  return !run.isShowcase;
}

export async function deleteRunRecord(runId: string): Promise<boolean> {
  const store = getStore();
  const inMemory = store.runs.get(runId);
  const db = getDb();
  const row = db
    .prepare(`SELECT is_showcase FROM runs WHERE run_id = ?`)
    .get(runId) as { is_showcase?: number } | undefined;

  if (!inMemory && !row) {
    return false;
  }

  const isShowcase = Boolean(inMemory?.isShowcase || row?.is_showcase === 1);
  if (isShowcase) {
    return false;
  }

  store.deletedRunIds.add(runId);
  while (store.deletedRunIds.size > MAX_DELETED_RUN_ID_CACHE) {
    const oldest = store.deletedRunIds.values().next().value;
    if (oldest === undefined) break;
    store.deletedRunIds.delete(oldest);
  }
  stopRun(runId);
  store.activeRunIds.delete(runId);
  store.runs.delete(runId);
  store.events.delete(runId);
  store.targetConfigs.delete(runId);
  store.liveModes.delete(runId);
  for (const key of store.writtenAssets) {
    if (key.startsWith(`${runId}:`)) {
      store.writtenAssets.delete(key);
    }
  }

  db.prepare(`DELETE FROM runs WHERE run_id = ?`).run(runId);
  await deleteRunAssets(runId);

  const safeRunId = sanitizePathSegment(runId, "");
  if (safeRunId) {
    await fs
      .rm(path.join(getVideosBaseDir(), safeRunId), { recursive: true, force: true })
      .catch(() => undefined);
  }
  return true;
}

export function isRunDeleted(runId: string): boolean {
  return getStore().deletedRunIds.has(runId);
}

export async function toggleRunShareToken(
  runId: string,
  enable: boolean
): Promise<string | null> {
  const db = getDb();
  const nextToken = enable ? randomBytes(12).toString("hex") : null;
  db.prepare(`UPDATE runs SET share_token = ? WHERE run_id = ?`).run(nextToken, runId);

  const inMemory = getStore().runs.get(runId);
  if (inMemory) {
    inMemory.shareToken = nextToken;
  }
  return nextToken;
}

export function markRunActive(runId: string): void {
  getStore().activeRunIds.add(runId);
}

export function markRunInactive(runId: string): void {
  getStore().activeRunIds.delete(runId);
}

function evictCompletedRunsIfNeeded(): void {
  const store = getStore();
  const evictable: StressTestRun[] = [];
  for (const run of store.runs.values()) {
    if (
      !run.isShowcase &&
      !store.activeRunIds.has(run.runId) &&
      run.status !== "running"
    ) {
      evictable.push(run);
    }
  }
  if (evictable.length <= MAX_CACHED_COMPLETED_RUNS) {
    return;
  }
  evictable.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const excess = evictable.length - MAX_CACHED_COMPLETED_RUNS;
  for (let i = 0; i < excess; i += 1) {
    const target = evictable[i];
    store.runs.delete(target.runId);
    store.targetConfigs.delete(target.runId);
  }
}

export function clearRunEvents(runId: string): void {
  const store = getStore();
  store.events.delete(runId);
  store.abortControllers.delete(runId);
  store.liveModes.delete(runId);
  const listeners = store.listeners.get(runId);
  if (listeners && listeners.size === 0) {
    store.listeners.delete(runId);
  }
  for (const key of store.writtenAssets) {
    if (key.startsWith(`${runId}:`)) {
      store.writtenAssets.delete(key);
    }
  }
  const pendingWrite = store.writeQueue.get(runId);
  if (pendingWrite) {
    void pendingWrite
      .catch(() => undefined)
      .finally(() => {
        store.writeQueue.delete(runId);
      });
  } else {
    store.writeQueue.delete(runId);
  }
  evictCompletedRunsIfNeeded();
}

export function getActiveRunningCount(): number {
  return getStore().activeRunIds.size;
}

// --- Persona Library Repository ---

export function listSavedPersonas(
  ownerUserId: string = LOCAL_WORKSPACE_OWNER_ID
): ConcordiaPersona[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT data_json FROM personas WHERE owner_user_id = ? ORDER BY updated_at DESC`
    )
    .all(ownerUserId) as Array<{ data_json: string }>;

  const result: ConcordiaPersona[] = [];
  for (const row of rows) {
    try {
      result.push(JSON.parse(row.data_json) as ConcordiaPersona);
    } catch {
      // Skip invalid persona rows.
    }
  }
  return result;
}

export function upsertSavedPersona(
  ownerUserId: string,
  persona: ConcordiaPersona
): ConcordiaPersona {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO personas (id, owner_user_id, data_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(owner_user_id, id) DO UPDATE SET
       data_json = excluded.data_json,
       updated_at = excluded.updated_at`
  ).run(persona.id, ownerUserId, JSON.stringify(persona), now, now);
  return persona;
}

export function deleteSavedPersona(ownerUserId: string, personaId: string): boolean {
  const db = getDb();
  const res = db
    .prepare(`DELETE FROM personas WHERE owner_user_id = ? AND id = ?`)
    .run(ownerUserId, personaId);
  return res.changes > 0;
}

// --- Debrief Persistence ---

export function listDebriefMessages(
  runId: string,
  personaId: string
): DebriefRecord[] {
  ensureShowcaseSeeded(getDbPath());
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, run_id, persona_id, question, answer, speech_style, audio_asset_path, source, created_at
       FROM debrief_messages
       WHERE run_id = ? AND persona_id = ?
       ORDER BY created_at ASC`
    )
    .all(runId, personaId) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: String(row.id),
    runId: String(row.run_id),
    personaId: String(row.persona_id),
    question: String(row.question),
    answer: String(row.answer),
    speechStyle: String(row.speech_style),
    audioAssetPath:
      typeof row.audio_asset_path === "string" ? row.audio_asset_path : null,
    source: (String(row.source) as DebriefRecord["source"]) || "fallback",
    createdAt: String(row.created_at),
  }));
}

export function saveDebriefMessage(params: {
  runId: string;
  personaId: string;
  question: string;
  answer: string;
  speechStyle: string;
  source: DebriefRecord["source"];
  audioAssetPath?: string | null;
}): DebriefRecord {
  const db = getDb();
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO debrief_messages (
       id, run_id, persona_id, question, answer, speech_style, audio_asset_path, source, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.runId,
    params.personaId,
    params.question,
    params.answer,
    params.speechStyle,
    params.audioAssetPath ?? null,
    params.source,
    createdAt
  );

  return {
    id,
    runId: params.runId,
    personaId: params.personaId,
    question: params.question,
    answer: params.answer,
    speechStyle: params.speechStyle,
    audioAssetPath: params.audioAssetPath ?? null,
    source: params.source,
    createdAt,
  };
}

// --- Saved Suites Repository ---

function rowToSuite(row: Record<string, unknown>): TestSuite {
  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    targetUrl: String(row.target_url),
    goal: String(row.goal),
    mode: String(row.mode) as TestSuite["mode"],
    deviceMode: String(row.device_mode) as TestSuite["deviceMode"],
    maxSteps: Number(row.max_steps),
    personaIds: JSON.parse(String(row.persona_ids_json)) as string[],
    targetConfig:
      typeof row.target_config_json === "string"
        ? (JSON.parse(row.target_config_json) as TargetSiteConfig)
        : null,
    lastRunId: typeof row.last_run_id === "string" ? row.last_run_id : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listSuites(
  ownerUserId: string = LOCAL_WORKSPACE_OWNER_ID
): TestSuite[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM suites WHERE owner_user_id = ? ORDER BY updated_at DESC`)
    .all(ownerUserId) as Array<Record<string, unknown>>;
  return rows.map(rowToSuite);
}

export function getSuiteById(
  suiteId: string,
  ownerUserId: string = LOCAL_WORKSPACE_OWNER_ID
): TestSuite | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM suites WHERE id = ? AND owner_user_id = ?`)
    .get(suiteId, ownerUserId) as Record<string, unknown> | undefined;
  return row ? rowToSuite(row) : null;
}

export function upsertSuite(
  suite: Omit<TestSuite, "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  }
): TestSuite {
  const db = getDb();
  const now = new Date().toISOString();
  const createdAt = suite.createdAt ?? now;
  const updatedAt = now;

  db.prepare(
    `INSERT INTO suites (
       id, owner_user_id, name, target_url, goal, mode, device_mode, max_steps,
       persona_ids_json, target_config_json, last_run_id, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       target_url = excluded.target_url,
       goal = excluded.goal,
       mode = excluded.mode,
       device_mode = excluded.device_mode,
       max_steps = excluded.max_steps,
       persona_ids_json = excluded.persona_ids_json,
       target_config_json = excluded.target_config_json,
       last_run_id = COALESCE(excluded.last_run_id, suites.last_run_id),
       updated_at = excluded.updated_at`
  ).run(
    suite.id,
    suite.ownerUserId,
    suite.name,
    suite.targetUrl,
    suite.goal,
    suite.mode,
    suite.deviceMode,
    suite.maxSteps,
    JSON.stringify(suite.personaIds),
    suite.targetConfig ? JSON.stringify(suite.targetConfig) : null,
    suite.lastRunId ?? null,
    createdAt,
    updatedAt
  );

  return {
    ...suite,
    createdAt,
    updatedAt,
  };
}

export function updateSuiteLastRun(suiteId: string, runId: string): void {
  const db = getDb();
  db.prepare(`UPDATE suites SET last_run_id = ?, updated_at = ? WHERE id = ?`).run(
    runId,
    new Date().toISOString(),
    suiteId
  );
}

export function deleteSuite(
  suiteId: string,
  ownerUserId: string = LOCAL_WORKSPACE_OWNER_ID
): boolean {
  const db = getDb();
  const res = db
    .prepare(`DELETE FROM suites WHERE id = ? AND owner_user_id = ?`)
    .run(suiteId, ownerUserId);
  return res.changes > 0;
}

// --- Real-time SSE & Story Mode Ack Gate ---

export function emitRunEvent(runId: string, event: RunStreamEvent): void {
  const store = getStore();
  // Stream transient PCM chunks directly to live subscribers without retaining large audio buffers in RAM.
  if (event.type !== "step_audio_chunk") {
    let eventList = store.events.get(runId);
    if (!eventList) {
      eventList = [];
      store.events.set(runId, eventList);
    }
    if (eventList.length >= MAX_BUFFERED_EVENTS_PER_RUN) {
      if (eventList[0]?.type === "run_snapshot" && eventList.length > 1) {
        eventList.splice(1, 1);
      } else {
        eventList.shift();
      }
    }
    eventList.push(event);
  }

  const listenerSet = store.listeners.get(runId);
  if (!listenerSet) {
    return;
  }
  for (const listener of listenerSet) {
    try {
      listener(event);
    } catch {
      // Isolate listener errors so other subscribers continue receiving events.
    }
  }
}

export function subscribeToRun(
  runId: string,
  listener: (event: RunStreamEvent) => void
): { pastEvents: RunStreamEvent[]; unsubscribe: () => void } {
  const store = getStore();
  const pastEvents = [...(store.events.get(runId) ?? [])];

  let listenerSet = store.listeners.get(runId);
  if (!listenerSet) {
    listenerSet = new Set();
    store.listeners.set(runId, listenerSet);
  }
  listenerSet.add(listener);

  return {
    pastEvents,
    unsubscribe: () => {
      listenerSet?.delete(listener);
      if (listenerSet && listenerSet.size === 0 && store.listeners.get(runId) === listenerSet) {
        store.listeners.delete(runId);
      }
    },
  };
}

export function waitForStepAck(
  runId: string,
  personaId: string,
  stepIndex: number,
  timeoutMs: number = APP_CONFIG.storyModeAckTimeoutMs
): Promise<void> {
  if (getLiveRunMode(runId) === "fast") {
    return Promise.resolve();
  }
  if (getRunAbortSignal(runId)?.aborted) {
    return Promise.resolve();
  }

  const store = getStore();
  const ackKey = makeAckKey(personaId, stepIndex);

  return new Promise<void>((resolve) => {
    let runAcks = store.pendingAcks.get(runId);
    if (!runAcks) {
      runAcks = new Map();
      store.pendingAcks.set(runId, runAcks);
    }

    const existing = runAcks.get(ackKey);
    if (existing) {
      clearTimeout(existing.timer);
      existing.resolve();
      runAcks.delete(ackKey);
    }

    const cleanupAndResolve = () => {
      const currentAcks = store.pendingAcks.get(runId);
      if (currentAcks) {
        currentAcks.delete(ackKey);
        if (currentAcks.size === 0) {
          store.pendingAcks.delete(runId);
        }
      }
      resolve();
    };

    const timer = setTimeout(cleanupAndResolve, Math.max(0, timeoutMs));
    runAcks.set(ackKey, {
      resolve: cleanupAndResolve,
      timer,
    });
  });
}

export function ackStep(
  runId: string,
  personaId: string,
  stepIndex: number
): boolean {
  const store = getStore();
  const runAcks = store.pendingAcks.get(runId);
  if (!runAcks) {
    return false;
  }

  const ackKey = makeAckKey(personaId, stepIndex);
  const entry = runAcks.get(ackKey);
  if (!entry) {
    return false;
  }

  clearTimeout(entry.timer);
  entry.resolve();
  return true;
}

export function setRunMode(runId: string, mode: RunMode): boolean {
  const store = getStore();
  const run = store.runs.get(runId);
  if (!run) {
    return false;
  }

  store.liveModes.set(runId, mode);
  run.mode = mode;
  emitRunEvent(runId, { type: "mode_changed", mode });

  if (mode === "fast") {
    resolveAllPendingAcks(runId);
  }

  return true;
}

export function stopRun(runId: string): boolean {
  const store = getStore();
  const run = store.runs.get(runId);
  if (!run || run.status !== "running") {
    return false;
  }

  run.status = "stopped";
  run.completedAt = new Date().toISOString();

  const controller = store.abortControllers.get(runId);
  if (controller && !controller.signal.aborted) {
    controller.abort();
  }

  resolveAllPendingAcks(runId);
  saveRunAsync(run);
  return true;
}

export function getRunAbortSignal(runId: string): AbortSignal | undefined {
  return getStore().abortControllers.get(runId)?.signal;
}

export function getLiveRunMode(runId: string): RunMode {
  const store = getStore();
  return store.liveModes.get(runId) ?? store.runs.get(runId)?.mode ?? "story";
}
