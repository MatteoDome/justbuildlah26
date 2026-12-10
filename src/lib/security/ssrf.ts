import * as dns from "node:dns/promises";
import * as net from "node:net";
import { APP_CONFIG } from "@/lib/config";

export class SsrfBlockedError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

const MULTI_TENANT_PUBLIC_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "gov.uk",
  "com.sg",
  "org.sg",
  "edu.sg",
  "gov.sg",
  "com.au",
  "net.au",
  "org.au",
  "co.jp",
  "ne.jp",
  "co.nz",
  "com.br",
  "com.hk",
  "com.tw",
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "github.io",
  "pages.dev",
  "fly.dev",
  "onrender.com",
  "railway.app",
  "web.app",
  "firebaseapp.com",
  "workers.dev",
  "appspot.com",
  "azurewebsites.net",
  "s3.amazonaws.com",
  "up.railway.app",
  "compute.amazonaws.com",
  "execute-api.amazonaws.com",
  "cloudfront.net",
  "storage.googleapis.com",
  "blob.core.windows.net",
]);

function isPrivateIpv4Octets(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((o) => !Number.isFinite(o) || o < 0 || o > 255)) {
    return true;
  }
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

/**
 * Parses an IPv6 address string (supporting `::` compression and embedded IPv4
 * dotted tails like `::127.0.0.1`, `::ffff:127.0.0.1`, `64:ff9b::10.0.0.1`)
 * into 8 16-bit numeric hextets, or returns null on invalid syntax.
 */
function parseIpv6Groups(raw: string): number[] | null {
  let input = raw.toLowerCase();
  // Convert trailing embedded IPv4 dotted quad into two 16-bit hex groups.
  const lastColon = input.lastIndexOf(":");
  if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
    const v4Part = input.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) {
      return null;
    }
    const octets = v4Part.split(".").map((n) => Number.parseInt(n, 10));
    const gHi = ((octets[0] << 8) | octets[1]).toString(16);
    const gLo = ((octets[2] << 8) | octets[3]).toString(16);
    input = `${input.slice(0, lastColon + 1)}${gHi}:${gLo}`;
  }

  const dblParts = input.split("::");
  if (dblParts.length > 2) {
    return null;
  }

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const nums: number[] = [];
    for (const tok of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(tok)) {
        return null;
      }
      nums.push(Number.parseInt(tok, 16));
    }
    return nums;
  };

  if (dblParts.length === 1) {
    const groups = parseSide(dblParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(dblParts[0]);
  const right = parseSide(dblParts[1]);
  if (!left || !right || left.length + right.length >= 8) {
    return null;
  }

  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

/**
 * Checks whether an IPv4 or IPv6 literal falls inside loopback, RFC1918,
 * link-local/cloud-metadata, CGNAT, ULA, site-local, NAT64, IPv4-mapped/compatible,
 * or reserved ranges.
 */
export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();

  if (net.isIPv4(ip)) {
    return isPrivateIpv4Octets(ip.split(".").map((n) => Number.parseInt(n, 10)));
  }

  if (net.isIPv6(ip)) {
    const groups = parseIpv6Groups(ip);
    if (!groups) {
      return true;
    }

    const allZeroPrefix6 =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0;

    // Unspecified :: and Loopback ::1
    if (allZeroPrefix6 && groups[5] === 0 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) {
      return true;
    }

    // IPv4-compatible (::a.b.c.d) & IPv4-mapped (::ffff:a.b.c.d)
    if (allZeroPrefix6 && (groups[5] === 0 || groups[5] === 0xffff)) {
      const octets = [
        (groups[6] >> 8) & 0xff,
        groups[6] & 0xff,
        (groups[7] >> 8) & 0xff,
        groups[7] & 0xff,
      ];
      return isPrivateIpv4Octets(octets);
    }

    // IPv4-translated (::ffff:0:a.b.c.d)
    if (
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0xffff &&
      groups[5] === 0
    ) {
      const octets = [
        (groups[6] >> 8) & 0xff,
        groups[6] & 0xff,
        (groups[7] >> 8) & 0xff,
        groups[7] & 0xff,
      ];
      return isPrivateIpv4Octets(octets);
    }

    // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
    if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
      const octets = [
        (groups[6] >> 8) & 0xff,
        groups[6] & 0xff,
        (groups[7] >> 8) & 0xff,
        groups[7] & 0xff,
      ];
      return isPrivateIpv4Octets(octets);
    }

    // 6to4 2002::/16 embedding private IPv4 in groups[1..2]
    if (groups[0] === 0x2002) {
      const octets = [
        (groups[1] >> 8) & 0xff,
        groups[1] & 0xff,
        (groups[2] >> 8) & 0xff,
        groups[2] & 0xff,
      ];
      if (isPrivateIpv4Octets(octets)) return true;
    }

    // ULA fc00::/7
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    // Deprecated site-local fec0::/10
    if ((groups[0] & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((groups[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export function getRegistrableSite(hostname: string): string {
  const lower = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  const normalized = lower === "127.0.0.1" || lower === "::1" ? "localhost" : lower;
  if (net.isIP(normalized) !== 0) {
    return normalized;
  }
  const parts = normalized.split(".").filter(Boolean);
  if (parts.length <= 2) {
    return parts.join(".");
  }

  // Isolate regional AWS multi-tenant endpoints (s3.<region>, execute-api.<region>, <region>.compute).
  if (parts[parts.length - 2] === "amazonaws" && parts[parts.length - 1] === "com") {
    const regionPattern = /^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/;
    if (
      parts.length >= 5 &&
      (((parts[parts.length - 4] === "s3" || parts[parts.length - 4] === "execute-api") &&
        regionPattern.test(parts[parts.length - 3])) ||
        (parts[parts.length - 3] === "compute" &&
          regionPattern.test(parts[parts.length - 4])))
    ) {
      return parts.slice(parts.length - 5).join(".");
    }
    if (
      parts.length >= 4 &&
      parts[parts.length - 3].startsWith("s3-") &&
      regionPattern.test(parts[parts.length - 3].slice(3))
    ) {
      return parts.slice(parts.length - 4).join(".");
    }
  }

  const maxSuffixLen = Math.min(4, parts.length - 1);
  for (let len = maxSuffixLen; len >= 2; len -= 1) {
    const suffix = parts.slice(parts.length - len).join(".");
    if (MULTI_TENANT_PUBLIC_SUFFIXES.has(suffix)) {
      return `${parts[parts.length - len - 1]}.${suffix}`;
    }
  }
  return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
}

export function isSameRegistrableDomain(urlA: string, urlB: string): boolean {
  try {
    const a = new URL(urlA);
    const b = new URL(urlB);
    return getRegistrableSite(a.hostname) === getRegistrableSite(b.hostname);
  } catch {
    return false;
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function getTrustedRequestOrigin(request: Request): string {
  let fallbackUrl: URL;
  try {
    fallbackUrl = new URL(APP_CONFIG.appBaseUrl);
  } catch {
    fallbackUrl = new URL("http://localhost:3000");
  }

  try {
    const reqUrl = new URL(request.url);
    if (APP_CONFIG.trustProxyHeaders) {
      return reqUrl.origin;
    }
    if (reqUrl.origin === fallbackUrl.origin) {
      return reqUrl.origin;
    }
    const reqHost = reqUrl.hostname.toLowerCase();
    const fallbackHost = fallbackUrl.hostname.toLowerCase();
    if (
      LOOPBACK_HOSTS.has(reqHost) &&
      LOOPBACK_HOSTS.has(fallbackHost) &&
      reqUrl.port === fallbackUrl.port &&
      reqUrl.protocol === fallbackUrl.protocol
    ) {
      return reqUrl.origin;
    }
  } catch {
    // Ignore malformed request URLs and use configured base origin.
  }

  return fallbackUrl.origin;
}

export function isAllowedDemoStoreUrl(target: URL, requestOrigin?: string): boolean {
  if (!/^\/(?:api\/)?demo-store(?:\/|$)/.test(target.pathname)) {
    return false;
  }
  if (!requestOrigin) {
    return false;
  }
  try {
    const originUrl = new URL(requestOrigin);
    if (target.origin === originUrl.origin) {
      return true;
    }
    const reqHost =
      originUrl.hostname === "127.0.0.1" || originUrl.hostname === "[::1]"
        ? "localhost"
        : originUrl.hostname;
    const targetHost =
      target.hostname === "127.0.0.1" || target.hostname === "[::1]"
        ? "localhost"
        : target.hostname;
    return reqHost === targetHost && target.port === originUrl.port && target.protocol === originUrl.protocol;
  } catch {
    return false;
  }
}

export interface ValidatedTargetResolution {
  url: URL;
  resolvedIp: string | null;
  resolvedFamily: 4 | 6 | null;
  isLocalDemoStore: boolean;
}

/**
 * Validates that a target URL is safe to navigate with headless Chromium or fetch,
 * and returns the validated URL along with the pinned DNS IP address (when applicable)
 * so server-side callers can prevent DNS rebinding TOCTOU attacks.
 */
export async function validateAndResolveTargetUrl(
  rawUrl: string,
  options?: { requestOrigin?: string; allowPrivate?: boolean }
): Promise<ValidatedTargetResolution> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SsrfBlockedError("Target URL must be a valid HTTP or HTTPS URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfBlockedError("Only http:// and https:// URLs are permitted.");
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError(
      "Embedded URL credentials are not permitted; use Staging Auth headers instead."
    );
  }

  const allowPrivate = options?.allowPrivate ?? APP_CONFIG.allowPrivateNetworkTargets;
  if (isAllowedDemoStoreUrl(parsed, options?.requestOrigin)) {
    return {
      url: parsed,
      resolvedIp: null,
      resolvedFamily: null,
      isLocalDemoStore: true,
    };
  }
  if (allowPrivate) {
    return {
      url: parsed,
      resolvedIp: null,
      resolvedFamily: null,
      isLocalDemoStore: false,
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new SsrfBlockedError(
      `Blocked private or local hostname "${parsed.hostname}". Use Demo Store or a public HTTPS URL.`
    );
  }

  const ipVersion = net.isIP(host);
  if (ipVersion !== 0) {
    if (isPrivateIp(host)) {
      throw new SsrfBlockedError(
        `Blocked private or metadata IP address "${parsed.hostname}".`
      );
    }
    return {
      url: parsed,
      resolvedIp: host,
      resolvedFamily: ipVersion === 6 ? 6 : 4,
      isLocalDemoStore: false,
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new SsrfBlockedError(`Could not resolve target hostname "${parsed.hostname}".`);
  }

  if (records.length === 0) {
    throw new SsrfBlockedError(`Target hostname "${parsed.hostname}" returned no DNS records.`);
  }

  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new SsrfBlockedError(
        `Target hostname "${parsed.hostname}" resolves to private IP ${rec.address}, which is blocked.`
      );
    }
  }

  const first = records[0];
  return {
    url: parsed,
    resolvedIp: first.address,
    resolvedFamily: first.family === 6 ? 6 : 4,
    isLocalDemoStore: false,
  };
}

/**
 * Validates that a target URL is safe to navigate with headless Chromium or fetch:
 * - Only http: and https: schemes
 * - Allows the built-in `/demo-store` path strictly on the active request origin/port
 * - Blocks localhost, RFC1918 private networks, link-local / cloud metadata IPs,
 *   IPv6 bypass variants, and hostnames resolving via DNS to private IP space.
 */
export async function validateTargetUrl(
  rawUrl: string,
  options?: { requestOrigin?: string; allowPrivate?: boolean }
): Promise<URL> {
  const result = await validateAndResolveTargetUrl(rawUrl, options);
  return result.url;
}
