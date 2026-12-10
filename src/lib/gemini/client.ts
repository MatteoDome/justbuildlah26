import { GoogleGenAI } from "@google/genai";

export class MissingApiKeyError extends Error {
  readonly status = 400;

  constructor(
    message = "Missing Gemini API key. Provide an API key override or set GEMINI_API_KEY."
  ) {
    super(message);
    this.name = "MissingApiKeyError";
  }
}

export function normalizeApiKey(raw?: string): string {
  if (!raw) {
    return "";
  }
  return raw.trim().replace(/^["'\s]+|["'\s]+$/g, "");
}

/**
 * Creates a configured GoogleGenAI client targeting the specified API version.
 * Throws MissingApiKeyError (HTTP 400) if no API key is available.
 */
function createClientWithVersion(
  apiVersion: "v1beta" | "v1alpha",
  apiKeyOverride?: string
): GoogleGenAI {
  const trimmedOverride = normalizeApiKey(apiKeyOverride);
  if (apiKeyOverride !== undefined) {
    if (!trimmedOverride) {
      throw new MissingApiKeyError("Invalid or empty Gemini API key override.");
    }
    return new GoogleGenAI({
      apiKey: trimmedOverride,
      httpOptions: { apiVersion },
    });
  }

  const trimmedEnv = normalizeApiKey(process.env.GEMINI_API_KEY);
  const apiKey = trimmedEnv;

  if (!apiKey) {
    throw new MissingApiKeyError();
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion },
  });
}

/**
 * Creates a configured GoogleGenAI client targeting the v1beta API.
 * Throws MissingApiKeyError (HTTP 400) if no API key is available.
 */
export function createGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  return createClientWithVersion("v1beta", apiKeyOverride);
}

/**
 * Creates a GoogleGenAI client targeting v1alpha for Live API ephemeral
 * token provisioning (`authTokens.create`).
 */
export function createGeminiAlphaClient(apiKeyOverride?: string): GoogleGenAI {
  return createClientWithVersion("v1alpha", apiKeyOverride);
}
