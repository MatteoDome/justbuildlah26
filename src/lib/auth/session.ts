import { createHash, timingSafeEqual } from "node:crypto";
import { APP_CONFIG } from "@/lib/config";
import { normalizeApiKey } from "@/lib/gemini/client";

export const LOCAL_WORKSPACE_OWNER_ID = "local";

export interface AuthContext {
  ownerId: string;
  apiKeyOverride?: string;
  hasByok: boolean;
  hasServerKey: boolean;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Constant-time token comparison that leaks neither length nor byte differences.
 */
export function safeTokenEqual(a: string, b: string): boolean {
  if (!a || !b) {
    return false;
  }
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

/**
 * Extracts optional BYOK (`x-gemini-api-key`) and server-key availability
 * without requiring accounts, billing, or trial gates.
 */
export function getAuthContext(request: Request): AuthContext {
  const byokRaw = request.headers.get("x-gemini-api-key");
  const normalizedByok = normalizeApiKey(byokRaw ?? undefined);
  const validByok = normalizedByok.length >= 16;
  const hasServerKey = Boolean(normalizeApiKey(process.env.GEMINI_API_KEY));

  return {
    ownerId: LOCAL_WORKSPACE_OWNER_ID,
    apiKeyOverride: validByok ? normalizedByok : undefined,
    hasByok: validByok,
    hasServerKey,
  };
}

/**
 * Enforces an optional Bearer token (`PERSONAPULSE_API_TOKEN`) for automated
 * CI suite triggers. When unset, open local access is allowed.
 */
export function verifyOptionalApiToken(request: Request): boolean {
  if (!APP_CONFIG.apiToken) {
    return true;
  }
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const rawToken = authHeader.slice(7).trim();
  return safeTokenEqual(rawToken, APP_CONFIG.apiToken);
}
