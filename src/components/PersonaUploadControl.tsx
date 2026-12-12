"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileUp, Loader2 } from "lucide-react";
import {
  buildCsvTemplate,
  buildJsonTemplate,
  MAX_IMPORT_FILE_BYTES,
  SUPPORTED_IMPORT_EXTENSIONS,
} from "@/lib/personas/importExport";
import type { ConcordiaPersona } from "@/lib/types";

interface PersonaUploadControlProps {
  apiKey: string;
  compact?: boolean;
  onImported: (result: {
    personas: ConcordiaPersona[];
    mode: "structured" | "ai-document";
    warnings: string[];
  }) => void;
}

export function triggerTextDownload(
  fileName: string,
  content: string,
  mimeType: string
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function PersonaUploadControl({
  apiKey,
  compact = false,
  onImported,
}: PersonaUploadControlProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const onImportedRef = useRef(onImported);
  onImportedRef.current = onImported;

  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const acceptAttr = SUPPORTED_IMPORT_EXTENSIONS.join(",");

  const uploadFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setErrorMsg(
        `File is too large (${Math.round(file.size / 1024)} KB). Max size is ${Math.round(
          MAX_IMPORT_FILE_BYTES / 1024
        )} KB.`
      );
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("saveToLibrary", "true");

      const headers: Record<string, string> = {};
      if (apiKey) {
        headers["x-gemini-api-key"] = apiKey;
      }

      const res = await fetch("/api/personas/import", {
        method: "POST",
        headers,
        body: formData,
      });

      const rawText = await res.text();
      let data: {
        personas?: ConcordiaPersona[];
        importedCount?: number;
        mode?: "structured" | "ai-document";
        warnings?: string[];
        error?: string;
        issues?: string[];
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          data = { error: `Upload failed (HTTP ${res.status}).` };
        }
      }

      if (!mountedRef.current) {
        return;
      }

      if (!res.ok || !data.personas || data.personas.length === 0) {
        const detail =
          data.issues && data.issues.length > 0
            ? data.issues.slice(0, 3).join("; ")
            : data.error || `Failed to import persona file (HTTP ${res.status}).`;
        setErrorMsg(detail);
        return;
      }

      const mode = data.mode ?? "structured";
      const warnings = data.warnings ?? [];
      const count = data.personas.length;
      const modeLabel =
        mode === "ai-document" ? "extracted via Gemini" : "imported";
      setSuccessMsg(
        `Uploaded ${count} ${count === 1 ? "persona" : "personas"} (${modeLabel}).` +
          (warnings.length > 0 ? ` Note: ${warnings[0]}` : "")
      );
      onImportedRef.current({ personas: data.personas, mode, warnings });
    } catch (err: unknown) {
      if (mountedRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error while uploading file."
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsUploading(false);
        if (inputRef.current) {
          inputRef.current.value = "";
        }
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  };

  if (compact) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed px-3 py-2 text-xs transition ${
          isDragging
            ? "border-[var(--pp-accent)] bg-[var(--pp-accent-soft)]"
            : "border-[var(--pp-rule-strong)] bg-[var(--pp-surface)]"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={acceptAttr}
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload persona file"
        />
        <div className="min-w-0 flex-1">
          <span className="text-[var(--pp-ink)] font-medium">
            Or upload your own personas
          </span>{" "}
          <span className="text-[11px] text-[var(--pp-ink-muted)]">
            (.json, .csv offline; .md, .txt via Gemini)
          </span>
          {successMsg && (
            <p className="mt-1 text-[11px] text-[var(--pp-pass)]">{successMsg}</p>
          )}
          {errorMsg && (
            <p className="mt-1 text-[11px] text-[var(--pp-fail)]">{errorMsg}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-surface-2)] px-2.5 py-1.5 text-xs font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)] disabled:opacity-40 transition"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Importing...
              </>
            ) : (
              <>
                <FileUp className="h-3.5 w-3.5 text-[var(--pp-accent)]" />
                Upload File
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() =>
              triggerTextDownload(
                "personapulse-template.json",
                buildJsonTemplate(),
                "application/json"
              )
            }
            className="rounded-sm border border-[var(--pp-rule)] px-2 py-1.5 text-[11px] text-[var(--pp-ink-muted)] hover:text-[var(--pp-ink)]"
            title="Download sample JSON template"
          >
            Template
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-sm border border-[var(--pp-rule)] bg-[var(--pp-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="block font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--pp-ink-muted)]">
            Upload Personas
          </span>
          <p className="text-xs text-[var(--pp-ink-muted)] mt-0.5">
            Import structured <span className="font-mono-tabular">.json</span> or{" "}
            <span className="font-mono-tabular">.csv</span> files directly (no API key
            required), or drop <span className="font-mono-tabular">.md</span> /{" "}
            <span className="font-mono-tabular">.txt</span> research docs to extract
            personas via Gemini.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              triggerTextDownload(
                "personapulse-template.json",
                buildJsonTemplate(),
                "application/json"
              )
            }
            className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
          >
            <Download className="h-3 w-3" />
            JSON Template
          </button>
          <button
            type="button"
            onClick={() =>
              triggerTextDownload(
                "personapulse-template.csv",
                buildCsvTemplate(),
                "text/csv"
              )
            }
            className="inline-flex items-center gap-1 rounded-sm border border-[var(--pp-rule-strong)] bg-[var(--pp-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--pp-ink)] hover:border-[var(--pp-accent)]"
          >
            <Download className="h-3 w-3" />
            CSV Template
          </button>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-sm border border-dashed p-4 flex flex-col sm:flex-row items-center justify-between gap-3 transition ${
          isDragging
            ? "border-[var(--pp-accent)] bg-[var(--pp-accent-soft)]"
            : "border-[var(--pp-rule-strong)] bg-[var(--pp-bg)]"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={acceptAttr}
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload persona file"
        />
        <div className="text-xs text-[var(--pp-ink-muted)]">
          Drag and drop a persona file here, or browse from your computer (max 512 KB,
          up to 25 personas per structured file).
        </div>
        <button
          type="button"
          disabled={isUploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 shrink-0 rounded-sm pp-btn-accent px-4 py-2 text-xs font-semibold disabled:opacity-40"
        >
          {isUploading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Importing...
            </>
          ) : (
            <>
              <FileUp className="h-3.5 w-3.5" />
              Choose File
            </>
          )}
        </button>
      </div>

      {successMsg && (
        <div className="rounded-sm border border-[var(--pp-pass)]/40 bg-[var(--pp-pass-soft)] p-2.5 text-xs text-[var(--pp-pass)]">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-sm border border-[var(--pp-fail)]/40 bg-[var(--pp-fail-soft)] p-2.5 text-xs text-[var(--pp-fail)]">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
