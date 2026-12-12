import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getAuthContext } from "@/lib/auth/session";
import { createGeminiClient, MissingApiKeyError } from "@/lib/gemini/client";
import { extractPersonasFromDocument } from "@/lib/gemini/personaGenerator";
import { ensurePersonaVoice } from "@/lib/gemini/voices";
import {
  allocateSafePersonaId,
  classifyImportExtension,
  MAX_AI_DOCUMENT_CHARS,
  MAX_IMPORT_FILE_BYTES,
  parseStructuredPersonaFile,
  PersonaImportError,
  SUPPORTED_IMPORT_EXTENSIONS,
} from "@/lib/personas/importExport";
import { listSavedPersonas, upsertSavedPersona } from "@/lib/store/runStore";
import { ConcordiaPersonaSchema, type ConcordiaPersona } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMPORT_REQUEST_BYTES = MAX_IMPORT_FILE_BYTES + 32_768;

interface ExtractedUploadInput {
  fileName: string;
  content: string;
  saveToLibrary: boolean;
}

function decodeStrictUtf8(buf: Buffer): string {
  if (buf.includes(0)) {
    throw new PersonaImportError(
      "Binary files are not supported. Upload plain UTF-8 text.",
      ["Null byte detected"],
      400
    );
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    throw new PersonaImportError(
      "File is not valid UTF-8 text. Binary files are not supported.",
      ["Invalid UTF-8 byte sequence"],
      400
    );
  }
}

async function readBoundedRequestBuffer(
  request: Request,
  maxBytes: number
): Promise<Buffer> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const parsedLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PersonaImportError(
        `Request exceeds maximum upload size of ${Math.round(MAX_IMPORT_FILE_BYTES / 1024)} KB.`,
        ["Payload too large"],
        413
      );
    }
  }

  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new PersonaImportError(
              `Request exceeds maximum upload size of ${Math.round(MAX_IMPORT_FILE_BYTES / 1024)} KB.`,
              [`Body exceeded ${maxBytes} bytes`],
              413
            );
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    return Buffer.concat(chunks, totalBytes);
  }

  const rawBuf = Buffer.from(await request.arrayBuffer());
  if (rawBuf.byteLength > maxBytes) {
    throw new PersonaImportError(
      `Request exceeds maximum upload size of ${Math.round(MAX_IMPORT_FILE_BYTES / 1024)} KB.`,
      [`Body exceeded ${maxBytes} bytes`],
      413
    );
  }
  return rawBuf;
}

async function readUploadPayload(request: Request): Promise<ExtractedUploadInput> {
  const rawBody = await readBoundedRequestBuffer(request, MAX_IMPORT_REQUEST_BYTES);
  const contentType = request.headers.get("content-type") ?? "";
  const lowerContentType = contentType.toLowerCase();

  if (lowerContentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      const boundedReq = new Request("http://localhost/api/personas/import", {
        method: "POST",
        headers: { "content-type": contentType },
        body: new Uint8Array(rawBody),
      });
      formData = await boundedReq.formData();
    } catch {
      throw new PersonaImportError("Invalid multipart/form-data upload payload.");
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      throw new PersonaImportError("Missing uploaded file field (`file`).");
    }

    const fileBuf = Buffer.from(await fileEntry.arrayBuffer());
    if (fileBuf.byteLength > MAX_IMPORT_FILE_BYTES) {
      throw new PersonaImportError(
        `File exceeds maximum upload size of ${Math.round(MAX_IMPORT_FILE_BYTES / 1024)} KB.`,
        [`File size ${fileBuf.byteLength} exceeds ${MAX_IMPORT_FILE_BYTES} bytes`],
        413
      );
    }

    const saveRaw = formData.get("saveToLibrary");
    const saveToLibrary = saveRaw === null ? true : String(saveRaw) !== "false";
    const content = decodeStrictUtf8(fileBuf);
    return {
      fileName: fileEntry.name || "upload.json",
      content,
      saveToLibrary,
    };
  }

  const decodedJsonText = decodeStrictUtf8(rawBody);
  let body: unknown;
  try {
    body = JSON.parse(decodedJsonText);
  } catch {
    throw new PersonaImportError("Expected multipart/form-data file upload or JSON payload.");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new PersonaImportError("Invalid JSON request body.");
  }

  const record = body as Record<string, unknown>;
  const fileName = typeof record.fileName === "string" ? record.fileName.trim() : "";
  const content = typeof record.content === "string" ? record.content : "";
  const saveToLibrary = record.saveToLibrary !== false;

  if (!fileName) {
    throw new PersonaImportError("Missing fileName in import payload.");
  }

  if (content.includes("\u0000")) {
    throw new PersonaImportError(
      "Binary files are not supported. Upload plain UTF-8 text.",
      ["Null byte detected"],
      400
    );
  }

  const byteSize = Buffer.byteLength(content, "utf8");
  if (byteSize > MAX_IMPORT_FILE_BYTES) {
    throw new PersonaImportError(
      `File exceeds maximum upload size of ${Math.round(MAX_IMPORT_FILE_BYTES / 1024)} KB.`,
      [`Content size ${byteSize} exceeds ${MAX_IMPORT_FILE_BYTES} bytes`],
      413
    );
  }

  return { fileName, content, saveToLibrary };
}

export async function POST(request: Request): Promise<NextResponse> {
  let upload: ExtractedUploadInput;
  try {
    upload = await readUploadPayload(request);
  } catch (err: unknown) {
    if (err instanceof PersonaImportError) {
      return NextResponse.json(
        { error: err.message, issues: err.issues },
        { status: err.statusCode }
      );
    }
    return NextResponse.json({ error: "Failed to read upload." }, { status: 400 });
  }

  const kind = classifyImportExtension(upload.fileName);
  if (!kind) {
    return NextResponse.json(
      {
        error: `Unsupported file type. Upload one of: ${SUPPORTED_IMPORT_EXTENSIONS.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  const auth = getAuthContext(request);
  const existingIds = new Set(
    listSavedPersonas(auth.ownerId).map((persona) => persona.id)
  );

  if (kind === "json" || kind === "csv") {
    try {
      const { personas, warnings } = parseStructuredPersonaFile(
        upload.fileName,
        upload.content,
        { existingIds }
      );

      const savedPersonas = upload.saveToLibrary
        ? personas.map((p) => upsertSavedPersona(auth.ownerId, p))
        : personas;

      return NextResponse.json(
        {
          personas: savedPersonas,
          importedCount: savedPersonas.length,
          mode: "structured",
          warnings,
        },
        { status: 201 }
      );
    } catch (err: unknown) {
      if (err instanceof PersonaImportError) {
        return NextResponse.json(
          { error: err.message, issues: err.issues },
          { status: err.statusCode }
        );
      }
      const message = err instanceof Error ? err.message : "Failed to parse persona file.";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  const trimmedDoc = upload.content.replace(/^\uFEFF/, "").trim();
  if (!trimmedDoc) {
    return NextResponse.json({ error: "Uploaded document is empty." }, { status: 400 });
  }

  const warnings: string[] = [];
  const docForModel =
    trimmedDoc.length > MAX_AI_DOCUMENT_CHARS
      ? (warnings.push(
          `Document exceeded ${MAX_AI_DOCUMENT_CHARS} characters and was truncated for extraction.`
        ),
        trimmedDoc.slice(0, MAX_AI_DOCUMENT_CHARS))
      : trimmedDoc;

  try {
    const ai = createGeminiClient(auth.apiKeyOverride);
    const extracted = await extractPersonasFromDocument(ai, docForModel, upload.fileName);

    const usedIds = new Set<string>();
    const finalized: ConcordiaPersona[] = [];
    for (let i = 0; i < extracted.length; i += 1) {
      const draftPersona = extracted[i];
      const safeId = allocateSafePersonaId(
        draftPersona.id,
        draftPersona.name,
        usedIds,
        warnings,
        `Extracted #${i + 1}`,
        { existingIds, allowExplicitOverwrite: false }
      );
      const basePersona: ConcordiaPersona = ConcordiaPersonaSchema.parse({
        ...draftPersona,
        id: safeId,
        voice: {
          ...draftPersona.voice,
          voiceId: null,
        },
      });
      const voiceId = await ensurePersonaVoice(ai, basePersona).catch(() => null);
      const complete: ConcordiaPersona = ConcordiaPersonaSchema.parse({
        ...basePersona,
        voice: {
          ...basePersona.voice,
          voiceId: voiceId ?? null,
        },
      });
      finalized.push(
        upload.saveToLibrary ? upsertSavedPersona(auth.ownerId, complete) : complete
      );
    }

    return NextResponse.json(
      {
        personas: finalized,
        importedCount: finalized.length,
        mode: "ai-document",
        warnings,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        {
          error:
            "Parsing .md/.txt research docs requires a Gemini API key. Add your key in the top bar, or upload a structured .json or .csv file (no API key needed).",
        },
        { status: 400 }
      );
    }
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          error:
            "Gemini returned an incomplete persona structure from the document. Try adding clearer persona details or uploading structured .json/.csv.",
        },
        { status: 502 }
      );
    }
    const message =
      err instanceof Error ? err.message : "Failed to extract personas from document.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
