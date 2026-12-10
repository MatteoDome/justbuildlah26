import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { safeTokenEqual } from "@/lib/auth/session";
import { getVideosBaseDir } from "@/lib/browser/videoProcessor";
import { canUserAccessRun, getRun } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function streamFileRange(
  request: Request,
  filePath: string,
  start: number,
  end: number
): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, { start, end });
  const abortHandler = () => {
    nodeStream.destroy();
  };
  request.signal.addEventListener("abort", abortHandler, { once: true });
  nodeStream.once("close", () => {
    request.signal.removeEventListener("abort", abortHandler);
  });
  return Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string; personaId: string }> }
): Promise<Response> {
  const { runId, personaId } = await context.params;
  const run = await getRun(runId);
  if (!run) {
    return NextResponse.json(
      { error: "Recorded video not found for this persona run." },
      { status: 404 }
    );
  }

  const reqUrl = new URL(request.url);
  const providedShareToken = reqUrl.searchParams.get("shareToken")?.trim() ?? "";
  const validShareAccess = Boolean(
    run.shareToken && safeTokenEqual(providedShareToken, run.shareToken)
  );
  if (!validShareAccess && !canUserAccessRun(run)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const personaRun = Object.prototype.hasOwnProperty.call(run.personaRuns, personaId)
    ? run.personaRuns[personaId]
    : undefined;
  const video = personaRun?.video;

  if (!video || !video.filePath) {
    return NextResponse.json(
      { error: "Recorded video not found for this persona run." },
      { status: 404 }
    );
  }

  const allowedRoot = path.resolve(getVideosBaseDir());
  const resolvedPath = path.resolve(video.filePath);
  if (!resolvedPath.startsWith(allowedRoot + path.sep)) {
    return NextResponse.json(
      { error: "Invalid video path." },
      { status: 403 }
    );
  }

  let stat: Awaited<ReturnType<typeof fsp.stat>>;
  try {
    stat = await fsp.stat(resolvedPath);
  } catch {
    return NextResponse.json(
      { error: "Temp video file is no longer available on disk." },
      { status: 404 }
    );
  }

  const totalSize = stat.size;
  const forceDownload = reqUrl.searchParams.get("download") === "1";
  const safeFileName = path.basename(video.fileName).replace(/"/g, "");
  const disposition = forceDownload
    ? `attachment; filename="${safeFileName}"`
    : `inline; filename="${safeFileName}"`;

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    if (totalSize <= 0) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */0" },
      });
    }
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (!match[1] && !match[2])) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      const suffixLen = Number.parseInt(match[2], 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    } else {
      start = Number.parseInt(match[1], 10);
      end = match[2]
        ? Math.min(totalSize - 1, Number.parseInt(match[2], 10))
        : totalSize - 1;
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    const chunkSize = end - start + 1;
    const webStream = streamFileRange(request, resolvedPath, start, end);
    return new Response(webStream, {
      status: 206,
      headers: {
        "Content-Type": video.mimeType,
        "Content-Length": String(chunkSize),
        "Content-Range": `bytes ${start}-${end}/${totalSize}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
        "Content-Disposition": disposition,
      },
    });
  }

  const webStream = streamFileRange(request, resolvedPath, 0, Math.max(0, totalSize - 1));
  return new Response(webStream, {
    status: 200,
    headers: {
      "Content-Type": video.mimeType,
      "Content-Length": String(totalSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "Content-Disposition": disposition,
    },
  });
}
