import { NextResponse } from "next/server";
import { canUserAccessRun, getRun, subscribeToRun } from "@/lib/store/runStore";
import type { RunStreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ runId: string }>;
}

const HEARTBEAT_INTERVAL_MS = 15000;

export async function GET(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const { runId } = await context.params;
  const existingRun = await getRun(runId);

  if (!existingRun) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!canUserAccessRun(existingRun)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: (() => void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const cleanup = (): void => {
        if (closed) {
          return;
        }
        closed = true;
        if (heartbeatTimer !== null) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // Stream already closed.
        }
      };

      const sendEvent = (event: RunStreamEvent): void => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          cleanup();
        }
      };

      request.signal.addEventListener("abort", cleanup, { once: true });

      if (existingRun.status !== "running") {
        sendEvent({ type: "run_snapshot", run: existingRun });
        sendEvent({ type: "run_complete", run: existingRun });
        cleanup();
        return;
      }

      sendEvent({ type: "run_snapshot", run: existingRun });

      const subscription = subscribeToRun(runId, (event: RunStreamEvent) => {
        sendEvent(event);
        if (event.type === "run_complete") {
          cleanup();
        }
      });
      unsubscribe = subscription.unsubscribe;

      for (const pastEvent of subscription.pastEvents) {
        if (pastEvent.type === "run_snapshot") {
          continue;
        }
        sendEvent(pastEvent);
        if (pastEvent.type === "run_complete") {
          cleanup();
          return;
        }
      }

      heartbeatTimer = setInterval(() => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          cleanup();
        }
      }, HEARTBEAT_INTERVAL_MS);
    },
    cancel() {
      closed = true;
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
