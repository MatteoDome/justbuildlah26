import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { APP_CONFIG } from "@/lib/config";
import type {
  ConcordiaPersona,
  PersonaRunState,
  RunMode,
  RunStreamEvent,
  StressTestRun,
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
}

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
    };
  }
  if (!globalForStore.__personapulseRunStore.writeQueue) {
    globalForStore.__personapulseRunStore.writeQueue = new Map();
  }
  return globalForStore.__personapulseRunStore;
}

function getRunsDir(): string {
  return path.join(APP_CONFIG.dataDir, "runs");
}

function getRunFilePath(runId: string): string {
  return path.join(getRunsDir(), `${runId}.json`);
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

async function persistRunToDisk(run: StressTestRun): Promise<void> {
  const filePath = getRunFilePath(run.runId);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(run, null, 2), "utf8");
}

function enqueueDiskWrite(run: StressTestRun): Promise<void> {
  const store = getStore();
  const prev = store.writeQueue.get(run.runId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => persistRunToDisk(run));
  store.writeQueue.set(run.runId, next);
  return next;
}

export function createRunRecord(params: {
  targetUrl: string;
  goal: string;
  mode: RunMode;
  maxSteps: number;
  personas: ConcordiaPersona[];
}): StressTestRun {
  const store = getStore();
  const runId = randomUUID();
  const createdAt = new Date().toISOString();

  const personaRuns: Record<string, PersonaRunState> = {};
  for (const persona of params.personas) {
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

  const run: StressTestRun = {
    runId,
    targetUrl: params.targetUrl,
    goal: params.goal,
    mode: params.mode,
    maxSteps: params.maxSteps,
    status: "running",
    createdAt,
    personas: params.personas,
    personaRuns,
  };

  store.runs.set(runId, run);
  store.events.set(runId, []);
  store.liveModes.set(runId, params.mode);
  store.abortControllers.set(runId, new AbortController());

  void persistRunToDisk(run).catch(() => undefined);

  return run;
}

export function saveRunAsync(run: StressTestRun): void {
  const store = getStore();
  store.runs.set(run.runId, run);
  if (!store.liveModes.has(run.runId)) {
    store.liveModes.set(run.runId, run.mode);
  }
  void enqueueDiskWrite(run).catch(() => undefined);
}

export async function saveRun(run: StressTestRun): Promise<void> {
  const store = getStore();
  store.runs.set(run.runId, run);
  if (!store.liveModes.has(run.runId)) {
    store.liveModes.set(run.runId, run.mode);
  }
  await enqueueDiskWrite(run);
}

export async function getRun(runId: string): Promise<StressTestRun | null> {
  const store = getStore();
  const inMemory = store.runs.get(runId);
  if (inMemory) {
    return inMemory;
  }

  try {
    const raw = await fs.readFile(getRunFilePath(runId), "utf8");
    const parsed = JSON.parse(raw) as StressTestRun;
    store.runs.set(runId, parsed);
    if (!store.liveModes.has(runId)) {
      store.liveModes.set(runId, parsed.mode);
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function listRuns(): Promise<StressTestRun[]> {
  const store = getStore();
  const merged = new Map<string, StressTestRun>();

  try {
    const entries = await fs.readdir(getRunsDir());
    for (const entry of entries) {
      if (!entry.endsWith(".json")) {
        continue;
      }
      try {
        const raw = await fs.readFile(path.join(getRunsDir(), entry), "utf8");
        const parsed = JSON.parse(raw) as StressTestRun;
        if (parsed && typeof parsed.runId === "string") {
          merged.set(parsed.runId, parsed);
        }
      } catch {
        // Skip corrupted run files.
      }
    }
  } catch {
    // Runs directory may not exist yet.
  }

  for (const [runId, run] of store.runs.entries()) {
    merged.set(runId, run);
  }

  return Array.from(merged.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function emitRunEvent(runId: string, event: RunStreamEvent): void {
  const store = getStore();
  let eventList = store.events.get(runId);
  if (!eventList) {
    eventList = [];
    store.events.set(runId, eventList);
  }
  eventList.push(event);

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
  if (!run) {
    return false;
  }

  run.status = "stopped";
  run.completedAt = new Date().toISOString();

  const controller = store.abortControllers.get(runId);
  if (controller && !controller.signal.aborted) {
    controller.abort();
  }

  resolveAllPendingAcks(runId);
  return true;
}

export function getRunAbortSignal(runId: string): AbortSignal | undefined {
  return getStore().abortControllers.get(runId)?.signal;
}

export function getLiveRunMode(runId: string): RunMode {
  const store = getStore();
  return store.liveModes.get(runId) ?? store.runs.get(runId)?.mode ?? "story";
}
