import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { APP_CONFIG } from "@/lib/config";

function getDataDir(): string {
  return process.env.PERSONAPULSE_DATA_DIR || APP_CONFIG.dataDir;
}

export function getAssetsRootDir(): string {
  return path.join(getDataDir(), "assets");
}

export function sanitizePathSegment(segment: string, fallback = "item"): string {
  const cleaned = path.basename(segment).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned;
}

export function resolveRunAssetDir(runId: string): string {
  return path.join(getAssetsRootDir(), sanitizePathSegment(runId, "run"));
}

/**
 * Resolves a relative asset path inside a run's asset directory while blocking
 * directory traversal outside `assets/<runId>`.
 */
export function resolveSafeAssetPath(runId: string, relativeParts: string[]): string | null {
  const runDir = path.resolve(resolveRunAssetDir(runId));
  const safeParts = relativeParts
    .map((p) => sanitizePathSegment(p, ""))
    .filter((p) => p.length > 0);
  if (safeParts.length === 0) {
    return null;
  }
  const resolved = path.resolve(runDir, ...safeParts);
  if (!resolved.startsWith(runDir + path.sep)) {
    return null;
  }
  return resolved;
}

export async function writeBase64Asset(params: {
  runId: string;
  fileName: string;
  base64Data: string;
}): Promise<string | null> {
  if (!params.base64Data) {
    return null;
  }
  const target = resolveSafeAssetPath(params.runId, [params.fileName]);
  if (!target) {
    return null;
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  const buffer = Buffer.from(params.base64Data, "base64");
  await fs.writeFile(target, buffer);
  return target;
}

export async function readAssetAsBase64(runId: string, fileName: string): Promise<string | null> {
  const target = resolveSafeAssetPath(runId, [fileName]);
  if (!target) {
    return null;
  }
  try {
    const buf = await fs.readFile(target);
    return buf.toString("base64");
  } catch {
    return null;
  }
}

export async function deleteRunAssets(runId: string): Promise<void> {
  const dir = resolveRunAssetDir(runId);
  await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * Deletes run asset directories older than `ttlDays`, skipping protected IDs
 * such as seeded showcase runs.
 */
export async function cleanupExpiredAssets(
  ttlDays: number = APP_CONFIG.assetTtlDays,
  protectedRunIds: ReadonlySet<string> = new Set(["showcase-cloudbean-v1"])
): Promise<number> {
  const roots = [getAssetsRootDir(), path.join(os.tmpdir(), "personapulse-videos")];
  const cutoffMs = Date.now() - Math.max(1, ttlDays) * 24 * 60 * 60 * 1000;
  let removedCount = 0;

  for (const root of roots) {
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || protectedRunIds.has(entry.name)) {
          continue;
        }
        const fullPath = path.join(root, entry.name);
        try {
          const stat = await fs.stat(fullPath);
          if (stat.mtimeMs < cutoffMs) {
            await fs.rm(fullPath, { recursive: true, force: true });
            removedCount += 1;
          }
        } catch {
          // Ignore single entry cleanup failures.
        }
      }
    } catch {
      // Directory may not exist yet.
    }
  }

  return removedCount;
}
