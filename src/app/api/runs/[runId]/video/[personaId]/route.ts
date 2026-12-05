import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { NextResponse } from "next/server";
import { getVideosBaseDir } from "@/lib/browser/videoProcessor";
import { getRun } from "@/lib/store/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string; personaId: string }> }
): Promise<Response> {
  const { runId, personaId } = await context.params;
  const run = await getRun(runId);
  const video = run?.personaRuns[personaId]?.video;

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

  const nodeStream = fs.createReadStream(resolvedPath);
  const abortHandler = () => {
    nodeStream.destroy();
  };
  request.signal.addEventListener("abort", abortHandler, { once: true });

  const webStream = new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: Buffer | string) => {
        const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        controller.enqueue(new Uint8Array(bytes));
      });
      nodeStream.on("end", () => {
        request.signal.removeEventListener("abort", abortHandler);
        controller.close();
      });
      nodeStream.on("error", (err) => {
        request.signal.removeEventListener("abort", abortHandler);
        controller.error(err);
      });
    },
    cancel() {
      request.signal.removeEventListener("abort", abortHandler);
      nodeStream.destroy();
    },
  });

  const safeFileName = path.basename(video.fileName).replace(/"/g, "");
  return new Response(webStream, {
    status: 200,
    headers: {
      "Content-Type": video.mimeType,
      "Content-Length": String(stat.size),
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${safeFileName}"`,
    },
  });
}
