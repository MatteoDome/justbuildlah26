import * as dns from "node:dns";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth/session";
import { createGeminiClient } from "@/lib/gemini/client";
import { suggestGoalsForPage } from "@/lib/gemini/personaGenerator";
import {
  getTrustedRequestOrigin,
  SsrfBlockedError,
  validateAndResolveTargetUrl,
} from "@/lib/security/ssrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AnalyzeSchema = z.object({
  targetUrl: z.string().trim().url("Valid targetUrl required"),
});

function extractTextTags(
  html: string,
  tagNames: readonly string[],
  limit: number
): string[] {
  const results: string[] = [];
  const lower = html.toLowerCase();

  for (const tag of tagNames) {
    const openToken = `<${tag}`;
    const closeToken = `</${tag}>`;
    let cursor = 0;

    while (cursor < lower.length && results.length < limit) {
      const openIdx = lower.indexOf(openToken, cursor);
      if (openIdx === -1) {
        break;
      }
      const nextChar = lower[openIdx + openToken.length];
      if (nextChar !== ">" && nextChar !== " " && nextChar !== "\t" && nextChar !== "\n" && nextChar !== "\r" && nextChar !== "/") {
        cursor = openIdx + openToken.length;
        continue;
      }
      const openEnd = lower.indexOf(">", openIdx + openToken.length);
      if (openEnd === -1) {
        break;
      }
      const closeIdx = lower.indexOf(closeToken, openEnd + 1);
      if (closeIdx === -1) {
        break;
      }
      const inner = html.slice(openEnd + 1, closeIdx);
      const cleaned = inner
        .replace(/<[^>]{0,200}>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned.length >= 2 && cleaned.length <= 100) {
        results.push(cleaned);
      }
      cursor = closeIdx + closeToken.length;
    }
  }

  return results.slice(0, limit);
}

function buildHeuristicGoals(params: {
  url: string;
  title: string;
  headings: string[];
  ctas: string[];
}): { goals: string[]; recommendedPersonaIds: string[] } {
  const joined = `${params.url} ${params.title} ${params.headings.join(" ")} ${params.ctas.join(" ")}`.toLowerCase();

  if (params.url.includes("/demo-store") || joined.includes("coffee") || joined.includes("cart") || joined.includes("checkout")) {
    return {
      goals: [
        "Dismiss popups, try promo SAVE20 if available, choose one-time purchase, and complete checkout.",
        "Evaluate product options on mobile, inspect pricing transparency, and add an item to cart.",
        "Check accessibility and layout clarity at 150% zoom from landing through order confirmation.",
      ],
      recommendedPersonaIds: ["maya-commuter", "arthur-retiree", "priya-revops"],
    };
  }

  if (joined.includes("pricing") || joined.includes("saas") || joined.includes("demo") || joined.includes("trial")) {
    return {
      goals: [
        "Find transparent pricing tiers, verify what is included, and start a free trial.",
        "Locate security/integration details and book a product demo without hidden forms.",
        "Compare starter vs enterprise plans on a mobile viewport and check for surprise fees.",
      ],
      recommendedPersonaIds: ["priya-revops", "maya-commuter", "sam-bargain"],
    };
  }

  const firstCta = params.ctas[0] || "primary call to action";
  return {
    goals: [
      `Understand the value proposition on "${params.title || params.url}" and complete "${firstCta}".`,
      "Navigate core menu items on mobile, verify readability, and find contact or support links.",
      "Inspect forms and interactive buttons for clear feedback, error handling, and fast loading.",
    ],
    recommendedPersonaIds: ["maya-commuter", "arthur-retiree", "priya-revops"],
  };
}

const MAX_HTML_SNIPPET_BYTES = 131_072; // 128 KB hard stream cap

function requestPinnedHtml(params: {
  url: URL;
  resolvedIp: string | null;
  resolvedFamily: 4 | 6 | null;
  timeoutMs?: number;
}): Promise<{ status: number; location?: string; html: string }> {
  const { url, resolvedIp, resolvedFamily } = params;
  const effectiveTimeoutMs = Math.min(5000, Math.max(200, params.timeoutMs ?? 5000));
  const isHttps = url.protocol === "https:";
  const mod = isHttps ? https : http;
  const tlsHost = url.hostname.replace(/^\[|\]$/g, "");
  const useSni = isHttps && net.isIP(tlsHost) === 0;

  const pinnedLookup = resolvedIp
    ? ((
        _hostname: string,
        options: dns.LookupOptions,
        callback: (
          err: NodeJS.ErrnoException | null,
          address: string | dns.LookupAddress[],
          family?: number
        ) => void
      ) => {
        const fam = resolvedFamily ?? 4;
        if (options && options.all) {
          callback(null, [{ address: resolvedIp, family: fam }]);
        } else {
          callback(null, resolvedIp, fam);
        }
      })
    : undefined;

  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        timeout: effectiveTimeoutMs,
        headers: { "User-Agent": "PersonaPulse-GoalAnalyzer/1.0" },
        ...(pinnedLookup
          ? { lookup: pinnedLookup as unknown as http.RequestOptions["lookup"] }
          : {}),
        ...(useSni ? { servername: tlsHost } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLoc = res.headers.location;
        const location = Array.isArray(rawLoc) ? rawLoc[0] : rawLoc;

        if (status >= 300 && status < 400) {
          res.destroy();
          resolve({ status, location, html: "" });
          return;
        }

        if (status < 200 || status >= 300) {
          res.destroy();
          resolve({ status, html: "" });
          return;
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(reqDeadline);
          resolve({
            status,
            html: Buffer.concat(chunks).toString("utf8"),
          });
        };

        res.on("data", (chunk: Buffer | string) => {
          const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
          const remaining = MAX_HTML_SNIPPET_BYTES - receivedBytes;
          if (remaining <= 0) {
            res.destroy();
            finish();
            return;
          }
          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          chunks.push(slice);
          receivedBytes += slice.length;
          if (receivedBytes >= MAX_HTML_SNIPPET_BYTES) {
            res.destroy();
            finish();
          }
        });

        res.on("end", finish);
        res.on("close", finish);
        res.on("error", (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(reqDeadline);
            reject(err);
          }
        });
      }
    );

    const reqDeadline = setTimeout(() => {
      req.destroy(new Error("Target fetch deadline exceeded"));
    }, effectiveTimeoutMs);
    req.on("close", () => clearTimeout(reqDeadline));
    req.on("timeout", () => {
      req.destroy(new Error("Target fetch timed out"));
    });
    req.on("error", (err) => {
      clearTimeout(reqDeadline);
      reject(err);
    });
    req.end();
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = AnalyzeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid targetUrl required" }, { status: 400 });
  }

  const requestOrigin = getTrustedRequestOrigin(request);
  const fetchDeadlineAt = Date.now() + 8000;
  let initialResolved;
  try {
    initialResolved = await validateAndResolveTargetUrl(parsed.data.targetUrl, {
      requestOrigin,
    });
  } catch (err: unknown) {
    const message =
      err instanceof SsrfBlockedError ? err.message : "Invalid or blocked target URL";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let title = "";
  let headings: string[] = [];
  let ctas: string[] = [];

  try {
    let current = initialResolved;
    let html = "";
    for (let hop = 0; hop <= 3; hop++) {
      const remainingMs = fetchDeadlineAt - Date.now();
      if (remainingMs <= 0) {
        break;
      }
      const res = await requestPinnedHtml({
        url: current.url,
        resolvedIp: current.resolvedIp,
        resolvedFamily: current.resolvedFamily,
        timeoutMs: remainingMs,
      });

      if (res.status >= 300 && res.status < 400) {
        if (!res.location || hop === 3 || Date.now() >= fetchDeadlineAt) {
          break;
        }
        const resolvedRedirect = new URL(res.location, current.url).toString();
        current = await validateAndResolveTargetUrl(resolvedRedirect, {
          requestOrigin: initialResolved.isLocalDemoStore ? requestOrigin : undefined,
        });
        continue;
      }

      html = res.html;
      break;
    }

    if (html) {
      title = extractTextTags(html, ["title"], 1)[0] ?? "";
      headings = extractTextTags(html, ["h1", "h2"], 6);
      ctas = extractTextTags(html, ["button", "a"], 8);
    }
  } catch (err: unknown) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    // Fall back to URL-only heuristics if target blocks server fetch.
  }

  const pageSummary = {
    url: initialResolved.url.toString(),
    title,
    headings,
    ctas,
  };

  const auth = getAuthContext(request);
  if (auth.hasByok || auth.hasServerKey) {
    let suggestTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ai = createGeminiClient(auth.apiKeyOverride);
      const suggested = await Promise.race([
        suggestGoalsForPage(ai, pageSummary),
        new Promise<never>((_, reject) => {
          suggestTimer = setTimeout(
            () => reject(new Error("Goal suggestion timeout")),
            8000
          );
        }),
      ]);
      return NextResponse.json(
        { ...pageSummary, ...suggested, source: "gemini" },
        { status: 200 }
      );
    } catch {
      // Fall back cleanly to heuristics without charging or failing.
    } finally {
      if (suggestTimer !== undefined) {
        clearTimeout(suggestTimer);
      }
    }
  }

  const heuristic = buildHeuristicGoals(pageSummary);
  return NextResponse.json(
    { ...pageSummary, ...heuristic, source: "heuristic" },
    { status: 200 }
  );
}
