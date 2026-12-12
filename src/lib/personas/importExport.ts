import { getPresetById } from "@/lib/concordia/presets";
import {
  type ConcordiaPersona,
  ConcordiaPersonaSchema,
  isSafePersonaId,
  type TechLiteracy,
} from "@/lib/types";

export const MAX_IMPORT_FILE_BYTES = 512 * 1024; // 512 KB
export const MAX_IMPORT_PERSONAS = 25;
export const MAX_AI_DOCUMENT_CHARS = 32_000;
export const MAX_AI_EXTRACTED_PERSONAS = 6;

export const STRUCTURED_IMPORT_EXTENSIONS = [".json", ".csv"] as const;
export const AI_DOCUMENT_IMPORT_EXTENSIONS = [".md", ".markdown", ".txt"] as const;
export const SUPPORTED_IMPORT_EXTENSIONS = [
  ...STRUCTURED_IMPORT_EXTENSIONS,
  ...AI_DOCUMENT_IMPORT_EXTENSIONS,
] as const;

export class PersonaImportError extends Error {
  public readonly statusCode: number;
  public readonly issues: string[];

  constructor(message: string, issues: string[] = [], statusCode = 400) {
    super(message);
    this.name = "PersonaImportError";
    this.statusCode = statusCode;
    this.issues = issues;
  }
}

export function getFileExtension(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const dotIdx = trimmed.lastIndexOf(".");
  if (dotIdx <= 0) return "";
  return trimmed.slice(dotIdx);
}

export function classifyImportExtension(
  fileName: string
): "json" | "csv" | "document" | null {
  const ext = getFileExtension(fileName);
  if (ext === ".json") return "json";
  if (ext === ".csv") return "csv";
  if (ext === ".md" || ext === ".markdown" || ext === ".txt") return "document";
  return null;
}

export function slugifyPersonaName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44);
  return slug || "persona";
}

export function allocateSafePersonaId(
  rawId: unknown,
  fallbackName: string,
  usedIds: Set<string>,
  warnings: string[],
  label: string,
  options: {
    existingIds?: ReadonlySet<string>;
    allowExplicitOverwrite?: boolean;
  } = {}
): string {
  const existingIds = options.existingIds;
  const allowExplicitOverwrite = options.allowExplicitOverwrite ?? false;
  const trimmedRaw = typeof rawId === "string" ? rawId.trim() : "";

  const isAvailable = (candidate: string): boolean =>
    isSafePersonaId(candidate) &&
    !getPresetById(candidate) &&
    !usedIds.has(candidate) &&
    !(existingIds && existingIds.has(candidate));

  const reserveUnique = (base: string): string => {
    const cleanBase = base.slice(0, 56);
    if (isAvailable(cleanBase)) {
      usedIds.add(cleanBase);
      return cleanBase;
    }
    for (let suffix = 2; suffix < 10_000; suffix += 1) {
      const candidate = `${cleanBase.slice(0, 52)}-${suffix}`;
      if (isAvailable(candidate)) {
        usedIds.add(candidate);
        return candidate;
      }
    }
    const fallback = `custom-${Date.now().toString(36)}`;
    usedIds.add(fallback);
    return fallback;
  };

  if (trimmedRaw) {
    const safe = isSafePersonaId(trimmedRaw);
    const presetCollision = safe && Boolean(getPresetById(trimmedRaw));
    const batchCollision = usedIds.has(trimmedRaw);
    const existingCollision = Boolean(existingIds && existingIds.has(trimmedRaw));

    if (safe && !presetCollision && !batchCollision) {
      if (!existingCollision) {
        usedIds.add(trimmedRaw);
        return trimmedRaw;
      }
      if (allowExplicitOverwrite) {
        usedIds.add(trimmedRaw);
        warnings.push(
          `${label}: Updated existing custom persona "${trimmedRaw}".`
        );
        return trimmedRaw;
      }
    }

    const replacement = reserveUnique(`custom-${slugifyPersonaName(fallbackName)}`);
    if (!safe) {
      warnings.push(
        `${label}: Replaced unsafe or reserved ID "${trimmedRaw}" with "${replacement}".`
      );
    } else if (presetCollision) {
      warnings.push(
        `${label}: Rewrote built-in preset ID "${trimmedRaw}" to "${replacement}" so presets stay untouched.`
      );
    } else if (batchCollision) {
      warnings.push(
        `${label}: Renamed duplicate ID "${trimmedRaw}" in upload batch to "${replacement}".`
      );
    } else {
      warnings.push(
        `${label}: Assigned new ID "${replacement}" to avoid overwriting existing persona "${trimmedRaw}".`
      );
    }
    return replacement;
  }

  return reserveUnique(`custom-${slugifyPersonaName(fallbackName)}`);
}

function parseOptionalInt(
  value: unknown,
  fieldName: string,
  label: string
): number | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new PersonaImportError(`${label} (${fieldName}): must be a whole number.`, [
        `${label} (${fieldName}): must be a whole number`,
      ]);
    }
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (!/^-?\d+$/.test(trimmed)) {
      throw new PersonaImportError(
        `${label} (${fieldName}): "${trimmed}" is not a valid integer.`,
        [`${label} (${fieldName}): "${trimmed}" is not a valid integer`]
      );
    }
    return Number.parseInt(trimmed, 10);
  }
  throw new PersonaImportError(`${label} (${fieldName}): expected an integer.`, [
    `${label} (${fieldName}): expected an integer`,
  ]);
}

function parseOptionalBoolean(
  value: unknown,
  fieldName: string,
  label: string
): boolean | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "true" || lower === "yes" || lower === "1" || lower === "mobile") {
      return true;
    }
    if (lower === "false" || lower === "no" || lower === "0" || lower === "desktop") {
      return false;
    }
  }
  throw new PersonaImportError(
    `${label} (${fieldName}): expected true/false or mobile/desktop.`,
    [`${label} (${fieldName}): expected true/false or mobile/desktop`]
  );
}

function parseTriggers(value: unknown): string[] {
  if (Array.isArray(value)) {
    const items = value
      .filter((item): item is string => typeof item === "string")
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length > 0) return items;
  } else if (typeof value === "string" && value.trim()) {
    const items = value
      .split(/[;|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length > 0) return items;
  }
  return ["Hidden fees or unresponsive buttons"];
}

function parseTechLiteracy(value: unknown, label: string): TechLiteracy {
  if (value === undefined || value === null || value === "") {
    return "medium";
  }
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "low" || lower === "medium" || lower === "high") {
      return lower;
    }
  }
  throw new PersonaImportError(
    `${label} (techLiteracy): must be "low", "medium", or "high".`,
    [`${label} (techLiteracy): must be "low", "medium", or "high"`]
  );
}

function parseGender(
  value: unknown,
  label: string
): "female" | "male" | "neutral" {
  if (value === undefined || value === null || value === "") {
    return "neutral";
  }
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "female" || lower === "male" || lower === "neutral") {
      return lower;
    }
  }
  throw new PersonaImportError(
    `${label} (gender): must be "female", "male", or "neutral".`,
    [`${label} (gender): must be "female", "male", or "neutral"`]
  );
}

function normalizeRecordKeys(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(raw)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") {
      continue;
    }
    const compact = k.trim().toLowerCase().replace(/[\s_-]+/g, "");
    out[compact] = v;
  }
  return out;
}

function getOwnString(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return "";
}

function getOwnValue(obj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== "") {
      return obj[key];
    }
  }
  return undefined;
}

/**
 * Normalizes a full or shorthand JSON/CSV persona object into a strictly
 * validated ConcordiaPersona.
 */
export function normalizeImportedPersona(
  raw: unknown,
  usedIds: Set<string>,
  warnings: string[],
  label: string,
  options: { existingIds?: ReadonlySet<string> } = {}
): ConcordiaPersona {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PersonaImportError(`${label}: expected a JSON object or CSV row.`, [
      `${label}: expected an object`,
    ]);
  }

  const rawRecord = raw as Record<string, unknown>;
  const flat = normalizeRecordKeys(rawRecord);

  const name = getOwnString(flat, "name", "fullname", "personaname");
  const role = getOwnString(flat, "role", "title", "archetype", "occupation");
  const backstory = getOwnString(flat, "backstory", "bio", "background", "description", "summary");

  const missingIssues: string[] = [];
  if (!name) missingIssues.push(`${label}: "name" is required`);
  if (!role) missingIssues.push(`${label}: "role" is required`);
  if (!backstory || backstory.length < 5) {
    missingIssues.push(`${label}: "backstory" is required (at least 5 characters)`);
  }
  if (missingIssues.length > 0) {
    throw new PersonaImportError(missingIssues.join("; "), missingIssues);
  }

  const rawDeviceChaos =
    rawRecord.deviceChaos &&
    typeof rawRecord.deviceChaos === "object" &&
    !Array.isArray(rawRecord.deviceChaos)
      ? normalizeRecordKeys(rawRecord.deviceChaos as Record<string, unknown>)
      : (Object.create(null) as Record<string, unknown>);

  const rawVoice =
    rawRecord.voice &&
    typeof rawRecord.voice === "object" &&
    !Array.isArray(rawRecord.voice)
      ? normalizeRecordKeys(rawRecord.voice as Record<string, unknown>)
      : (Object.create(null) as Record<string, unknown>);

  const explicitMobile = parseOptionalBoolean(
    getOwnValue(rawDeviceChaos, "ismobile") ??
      getOwnValue(flat, "ismobile", "device", "devicetype"),
    "device",
    label
  );
  const isMobile = explicitMobile ?? true;

  const viewportWidth =
    parseOptionalInt(
      getOwnValue(rawDeviceChaos, "viewportwidth") ??
        getOwnValue(flat, "viewportwidth", "width"),
      "viewportWidth",
      label
    ) ?? (isMobile ? 390 : 1440);

  const viewportHeight =
    parseOptionalInt(
      getOwnValue(rawDeviceChaos, "viewportheight") ??
        getOwnValue(flat, "viewportheight", "height"),
      "viewportHeight",
      label
    ) ?? (isMobile ? 844 : 900);

  const networkLatencyMs =
    parseOptionalInt(
      getOwnValue(rawDeviceChaos, "networklatencyms") ??
        getOwnValue(flat, "networklatencyms", "latencyms", "latency"),
      "networkLatencyMs",
      label
    ) ?? (isMobile ? 250 : 120);

  const zoomPercent =
    parseOptionalInt(
      getOwnValue(rawDeviceChaos, "zoompercent") ??
        getOwnValue(flat, "zoompercent", "zoom"),
      "zoomPercent",
      label
    ) ?? 100;

  const age = parseOptionalInt(getOwnValue(flat, "age"), "age", label) ?? 34;
  const patienceBudget =
    parseOptionalInt(
      getOwnValue(flat, "patiencebudget", "patience"),
      "patienceBudget",
      label
    ) ?? 50;
  const techLiteracy = parseTechLiteracy(
    getOwnValue(flat, "techliteracy", "literacy"),
    label
  );

  const goal =
    getOwnString(flat, "goal", "task", "objective") ||
    "Complete the primary signup or checkout flow smoothly.";

  const abandonmentTriggers = parseTriggers(
    getOwnValue(flat, "abandonmenttriggers", "triggers", "painpoints", "frustrations")
  );

  const gender = parseGender(
    getOwnValue(rawVoice, "gender") ?? getOwnValue(flat, "gender"),
    label
  );
  const voiceDescription =
    getOwnString(rawVoice, "voicedescription") ||
    getOwnString(flat, "voicedescription") ||
    `Natural ${gender} adult voice with clear, candid pacing.`;
  const baselineStyle =
    getOwnString(rawVoice, "baselinestyle") ||
    getOwnString(flat, "baselinestyle", "tone") ||
    "focused and candid";
  const languageCode =
    getOwnString(rawVoice, "languagecode") ||
    getOwnString(flat, "languagecode", "locale") ||
    "en-US";
  const rawVoiceId = getOwnValue(rawVoice, "voiceid") ?? getOwnValue(flat, "voiceid");
  const voiceId = typeof rawVoiceId === "string" && rawVoiceId.trim() ? rawVoiceId.trim() : null;

  // Read `id` directly via Object.prototype.hasOwnProperty so JSON keys like "__proto__"
  // still surface to our collision/safety check if parsed with JSON.parse.
  const rawId = Object.prototype.hasOwnProperty.call(rawRecord, "id")
    ? rawRecord.id
    : flat.id;
  const safeId = allocateSafePersonaId(rawId, name, usedIds, warnings, label, {
    existingIds: options.existingIds,
    allowExplicitOverwrite: true,
  });

  const candidate = {
    id: safeId,
    name,
    age,
    role,
    backstory,
    techLiteracy,
    patienceBudget,
    goal,
    abandonmentTriggers,
    deviceChaos: {
      viewportWidth,
      viewportHeight,
      networkLatencyMs,
      zoomPercent,
      isMobile,
    },
    voice: {
      voiceId,
      voiceDescription,
      gender,
      languageCode,
      baselineStyle,
    },
  };

  const validated = ConcordiaPersonaSchema.safeParse(candidate);
  if (!validated.success) {
    const issues = validated.error.issues.map(
      (i) => `${label} (${i.path.join(".")}): ${i.message}`
    );
    throw new PersonaImportError(issues.join("; "), issues);
  }

  return validated.data;
}

/**
 * RFC-4180 compliant CSV parser (handles quoted commas, escaped "" quotes,
 * embedded newlines, CRLF/LF, and UTF-8 BOM).
 */
export function parseCsvRecords(csvText: string): Record<string, string>[] {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new PersonaImportError("CSV file has an unclosed quoted field.", [
      "CSV syntax error: unclosed quote",
    ]);
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmptyRows.length < 2) {
    throw new PersonaImportError(
      "CSV file must include a header row and at least one persona row.",
      ["CSV file has no data rows"]
    );
  }

  const headers = nonEmptyRows[0].map((h) => h.trim());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < nonEmptyRows.length; r += 1) {
    const cells = nonEmptyRows[r];
    const obj: Record<string, string> = Object.create(null);
    for (let c = 0; c < headers.length; c += 1) {
      const header = headers[c];
      if (!header || header === "__proto__" || header === "constructor" || header === "prototype") {
        continue;
      }
      obj[header] = (cells[c] ?? "").trim();
    }
    records.push(obj);
  }

  return records;
}

export interface ParsedPersonaImportResult {
  personas: ConcordiaPersona[];
  warnings: string[];
}

/**
 * Parses a structured .json or .csv persona file deterministically without
 * requiring any LLM API key.
 */
export function parseStructuredPersonaFile(
  fileName: string,
  content: string,
  options: { existingIds?: ReadonlySet<string> } = {}
): ParsedPersonaImportResult {
  const kind = classifyImportExtension(fileName);
  if (kind !== "json" && kind !== "csv") {
    throw new PersonaImportError(
      `Unsupported structured file type for "${fileName}". Use .json or .csv.`,
      [`Unsupported structured extension: ${getFileExtension(fileName) || "none"}`]
    );
  }

  if (content.includes("\u0000")) {
    throw new PersonaImportError("Binary files are not supported. Upload plain UTF-8 text.");
  }

  const trimmed = content.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    throw new PersonaImportError("Uploaded file is empty.");
  }

  let rawItems: unknown[];
  if (kind === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : "Invalid JSON syntax";
      throw new PersonaImportError(`Invalid JSON file: ${detail}`, [detail]);
    }

    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && typeof parsed === "object") {
      const container = parsed as Record<string, unknown>;
      if (Array.isArray(container.personas)) {
        rawItems = container.personas;
      } else if (Array.isArray(container.customPersonas)) {
        rawItems = container.customPersonas;
      } else {
        rawItems = [parsed];
      }
    } else {
      throw new PersonaImportError(
        "JSON file must contain a persona object, an array of personas, or { personas: [...] }."
      );
    }
  } else {
    rawItems = parseCsvRecords(trimmed);
  }

  if (rawItems.length === 0) {
    throw new PersonaImportError("No personas found in uploaded file.");
  }

  if (rawItems.length > MAX_IMPORT_PERSONAS) {
    throw new PersonaImportError(
      `Upload contains ${rawItems.length} personas, exceeding the maximum of ${MAX_IMPORT_PERSONAS} per file.`,
      [`Too many personas: ${rawItems.length} > ${MAX_IMPORT_PERSONAS}`]
    );
  }

  const usedIds = new Set<string>();
  const warnings: string[] = [];
  const issues: string[] = [];
  const personas: ConcordiaPersona[] = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const label = kind === "csv" ? `Row ${i + 2}` : `Persona #${i + 1}`;
    try {
      personas.push(
        normalizeImportedPersona(rawItems[i], usedIds, warnings, label, options)
      );
    } catch (err: unknown) {
      if (err instanceof PersonaImportError) {
        issues.push(...(err.issues.length > 0 ? err.issues : [err.message]));
      } else {
        issues.push(`${label}: ${err instanceof Error ? err.message : "Invalid entry"}`);
      }
    }
  }

  if (issues.length > 0) {
    throw new PersonaImportError(
      `Could not import ${issues.length} invalid field(s): ${issues.slice(0, 3).join("; ")}`,
      issues
    );
  }

  return { personas, warnings };
}

export function buildJsonTemplate(): string {
  const sample: ConcordiaPersona[] = [
    {
      id: "custom-elena-procurement",
      name: "Elena Vance",
      age: 44,
      role: "Procurement Lead",
      backstory:
        "Evaluates SaaS vendors on desktop between budget reviews and verifies total annual pricing before booking a call.",
      techLiteracy: "high",
      patienceBudget: 40,
      goal: "Find transparent annual pricing and export a security summary.",
      abandonmentTriggers: [
        "Hidden fees at checkout",
        "Forced sales call before seeing pricing",
      ],
      deviceChaos: {
        viewportWidth: 1440,
        viewportHeight: 900,
        networkLatencyMs: 120,
        zoomPercent: 100,
        isMobile: false,
      },
      voice: {
        voiceId: null,
        voiceDescription: "Crisp, analytical adult female voice with steady pacing.",
        gender: "female",
        languageCode: "en-US",
        baselineStyle: "direct and pragmatic",
      },
    },
    {
      id: "custom-devon-commuter",
      name: "Devon Park",
      age: 31,
      role: "First-Time Mobile Buyer",
      backstory:
        "Shops one-handed on a commuter train over spotty mobile data and drops off quickly when popups block the screen.",
      techLiteracy: "medium",
      patienceBudget: 35,
      goal: "Buy a single starter item with a promo code in under a minute.",
      abandonmentTriggers: [
        "Full-screen popups with tiny close buttons",
        "Pre-checked recurring subscriptions",
      ],
      deviceChaos: {
        viewportWidth: 390,
        viewportHeight: 844,
        networkLatencyMs: 350,
        zoomPercent: 100,
        isMobile: true,
      },
      voice: {
        voiceId: null,
        voiceDescription: "Natural, hurried adult male voice.",
        gender: "male",
        languageCode: "en-US",
        baselineStyle: "hurried and candid",
      },
    },
  ];
  return `${JSON.stringify({ version: 1, personas: sample }, null, 2)}\n`;
}

export function buildCsvTemplate(): string {
  const rows = [
    [
      "name",
      "age",
      "role",
      "backstory",
      "techLiteracy",
      "patienceBudget",
      "goal",
      "triggers",
      "device",
      "gender",
    ],
    [
      "Elena Vance",
      "44",
      "Procurement Lead",
      "Evaluates SaaS vendors on desktop between budget reviews and verifies total annual pricing.",
      "high",
      "40",
      "Find transparent annual pricing and export a security summary.",
      "Hidden fees; Forced sales call before seeing pricing",
      "desktop",
      "female",
    ],
    [
      "Devon Park",
      "31",
      "First-Time Mobile Buyer",
      "Shops one-handed on a commuter train over spotty mobile data.",
      "medium",
      "35",
      "Buy a single starter item with a promo code in under a minute.",
      "Blocking popups; Pre-checked recurring subscriptions",
      "mobile",
      "male",
    ],
  ];

  const escapeCsv = (val: string): string =>
    /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  return `${rows.map((r) => r.map(escapeCsv).join(",")).join("\n")}\n`;
}

export function serializePersonasToJson(personas: ConcordiaPersona[]): string {
  return `${JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      personas,
    },
    null,
    2
  )}\n`;
}
