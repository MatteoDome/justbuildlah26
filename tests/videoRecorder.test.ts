import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import {
  PlaywrightGameMaster,
  closeSharedBrowser,
  getBrowserWarmupStatus,
  warmupSharedBrowser,
} from "@/lib/browser/gameMaster";
import {
  buildFfmpegTrimArgs,
  buildWavFromPcm,
  getVideosBaseDir,
  mergeActiveVideoSegments,
  parseWavPcm,
} from "@/lib/browser/videoProcessor";
import { getPresetById } from "@/lib/concordia/presets";
import type { StepTrace } from "@/lib/types";

const execFileAsync = promisify(execFile);

function makeToneWavBase64(durationSec: number, freqHz: number, sampleRate = 24000): string {
  const numSamples = Math.round(durationSec * sampleRate);
  const pcm = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 9000);
    pcm.writeInt16LE(sample, i * 2);
  }
  return buildWavFromPcm(pcm, sampleRate).toString("base64");
}

function makeDummyStep(stepIndex: number, audioBase64: string): StepTrace {
  return {
    stepIndex,
    timestamp: new Date().toISOString(),
    screenshotBase64: "",
    screenshotMimeType: "image/jpeg",
    action: { name: "click", intent: `Step ${stepIndex} action` },
    fullChainOfThought: "cot",
    components: {
      selfPerception: "self",
      situationPerception: "situation",
      retrievedMemories: [],
      frustration: 10,
      confidence: 90,
    },
    voiceover: {
      monologue: `Step ${stepIndex} monologue.`,
      style: "conversational",
      audioBase64,
      mimeType: "audio/wav",
    },
    telemetry: {
      url: "about:blank",
      title: "Test",
      loadTimeMs: 100,
      consoleErrors: [],
      networkErrors: [],
      overflowElements: 0,
      deadClickDetected: false,
      botGateDetected: false,
    },
    uxIssue: null,
  };
}

const createdRunDirs: string[] = [];

afterAll(async () => {
  await closeSharedBrowser();
  for (const dir of createdRunDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("mergeActiveVideoSegments", () => {
  it("clamps negative starts, drops empty intervals, and merges gaps <= 0.25s while preserving longer idle gaps", () => {
    const merged = mergeActiveVideoSegments([
      { startSec: -0.5, endSec: 0.8 },
      { startSec: 0.95, endSec: 1.5 },
      { startSec: 3.0, endSec: 3.0 }, // empty, dropped
      { startSec: 5.0, endSec: 4.5 }, // inverted, dropped
      { startSec: 3.2, endSec: 4.1 },
    ]);

    expect(merged).toEqual([
      { startSec: 0, endSec: 1.5 },
      { startSec: 3.2, endSec: 4.1 },
    ]);
  });
});

describe("buildFfmpegTrimArgs", () => {
  it("builds select, mpdecimate, setpts, and odd-dimension-safe libx264 args", () => {
    const args = buildFfmpegTrimArgs(
      "/tmp/raw.webm",
      "/tmp/out.mp4",
      [
        { startSec: 0.2, endSec: 1.4 },
        { startSec: 4.0, endSec: 5.5 },
      ]
    );

    const vfIdx = args.indexOf("-vf");
    expect(vfIdx).toBeGreaterThan(-1);
    const vf = args[vfIdx + 1];
    expect(vf).toContain("select='between(t,0.200,1.400)+between(t,4.000,5.500)'");
    expect(vf).toContain("mpdecimate=keep=4:max=15");
    expect(vf).toContain("setpts=N/(15*TB)");
    expect(vf).toContain("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    expect(args).toContain("libx264");
    expect(args).toContain("yuv420p");
    expect(args).toContain("+faststart");
  });
});

describe("PlaywrightGameMaster video recording", () => {
  it("records odd-viewport navigation, trims idle wait gap, and outputs playable MP4 in temp dir", async () => {
    const sam = getPresetById("sam-bargain"); // 375x667 odd dimensions
    expect(sam).toBeDefined();
    if (!sam) {
      return;
    }

    const runId = `test-run-video-${Date.now()}`;
    const runDir = path.join(getVideosBaseDir(), runId);
    createdRunDirs.push(runDir);

    const gm = new PlaywrightGameMaster();
    const html = encodeURIComponent(
      `<!doctype html><html><body style="font-family:sans-serif;padding:24px;">
        <h1>Video Test Page</h1>
        <p>Enough text content to satisfy visual readiness checks for Playwright GameMaster testing.</p>
        <button id="btn" onclick="document.querySelector('h1').textContent='Clicked!'" style="padding:12px 20px;font-size:18px;">Click Me</button>
      </body></html>`
    );

    await gm.launch(
      {
        ...sam,
        deviceChaos: { ...sam.deviceChaos, networkLatencyMs: 0 },
      },
      { recordVideoRunId: runId }
    );

    await gm.navigateAndObserve(`data:text/html,${html}`);
    // Simulate idle LLM thinking gap
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await gm.executeActionAndObserve("click", { x: 180, y: 240, intent: "Click button" });

    const video = await gm.finalizeVideoAndClose(runId, sam.id);
    await gm.close();

    expect(video).not.toBeNull();
    if (!video) {
      return;
    }

    expect(video.mimeType).toBe("video/mp4");
    expect(video.sizeBytes).toBeGreaterThan(0);
    expect(video.filePath.startsWith(os.tmpdir())).toBe(true);
    expect(video.fileName).toBe(`${sam.id}.mp4`);

    const stat = await fs.stat(video.filePath);
    expect(stat.size).toBe(video.sizeBytes);

    const rawDir = path.join(runDir, `${sam.id}-raw`);
    await expect(fs.stat(rawDir)).rejects.toThrow();
  }, 30_000);

  it("round-trips 24kHz mono WAV buffers through buildWavFromPcm and parseWavPcm", () => {
    const pcm = Buffer.alloc(4800);
    pcm.writeInt16LE(12345, 0);
    pcm.writeInt16LE(-12345, 2);
    const wav = buildWavFromPcm(pcm, 24000);
    const parsed = parseWavPcm(wav);
    expect(parsed).not.toBeNull();
    expect(parsed?.sampleRate).toBe(24000);
    expect(parsed?.channels).toBe(1);
    expect(parsed?.bitsPerSample).toBe(16);
    expect(parsed?.pcmData.equals(pcm)).toBe(true);
  });

  it("muxes per-step voiceover WAV audio and starts frame 0 on the initial landing page", async () => {
    const sam = getPresetById("sam-bargain");
    expect(sam).toBeDefined();
    if (!sam) {
      return;
    }

    const runId = `test-run-narrated-${Date.now()}`;
    const runDir = path.join(getVideosBaseDir(), runId);
    createdRunDirs.push(runDir);

    const gm = new PlaywrightGameMaster();
    const html = encodeURIComponent(
      `<!doctype html><html><body style="margin:0;padding:0;background:rgb(220,38,38);color:white;font-family:sans-serif;">
        <button id="btn" onclick="document.body.style.background='rgb(37,99,235)';document.getElementById('title').textContent='Step 2 Destination';" style="width:100%;height:300px;background:rgb(220,38,38);color:white;border:none;font-size:28px;">
          <span id="title">Step 1 Landing Journey Start - Enough body copy for visual readiness checks</span>
        </button>
      </body></html>`
    );

    await gm.launch(
      {
        ...sam,
        deviceChaos: { ...sam.deviceChaos, networkLatencyMs: 0 },
      },
      { recordVideoRunId: runId }
    );

    await gm.navigateAndObserve(`data:text/html,${html}`);
    // Simulate idle LLM think gap between landing and Step 1 action
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await gm.executeActionAndObserve(
      "click",
      { x: 500, y: 200, intent: "Click landing hero button" },
      1
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    gm.recordTerminalStepWindow(2);

    const steps: StepTrace[] = [
      makeDummyStep(1, makeToneWavBase64(1.8, 440)),
      makeDummyStep(2, makeToneWavBase64(1.6, 660)),
    ];

    const video = await gm.finalizeVideoAndClose(runId, sam.id, steps);
    await gm.close();

    expect(video).not.toBeNull();
    if (!video) {
      return;
    }
    expect(video.mimeType).toBe("video/mp4");

    const { stdout: probeJson } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,duration",
      "-of",
      "json",
      video.filePath,
    ]);
    const parsed = JSON.parse(probeJson) as {
      streams: Array<{ codec_type: string; codec_name: string; duration?: string }>;
    };

    const videoStream = parsed.streams.find((s) => s.codec_type === "video");
    const audioStream = parsed.streams.find((s) => s.codec_type === "audio");
    expect(videoStream?.codec_name).toBe("h264");
    expect(audioStream?.codec_name).toBe("aac");

    const vDur = Number(videoStream?.duration ?? 0);
    const aDur = Number(audioStream?.duration ?? 0);
    expect(vDur).toBeGreaterThanOrEqual(3.4);
    expect(Math.abs(vDur - aDur)).toBeLessThanOrEqual(0.25);

    // Frame 0 must capture the initial red landing page, not the post-click blue state.
    const { stdout: rawRgb } = await execFileAsync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        video.filePath,
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-",
      ],
      { encoding: "buffer", maxBuffer: 1024 * 1024 * 4 }
    );
    const width = 374;
    const sampleOffset = (40 * width + 40) * 3;
    const r = rawRgb[sampleOffset];
    const b = rawRgb[sampleOffset + 2];
    expect(r).toBeGreaterThan(150);
    expect(b).toBeLessThan(100);
  }, 45_000);
});

describe("Chromium warmup pool", () => {
  it("deduplicates concurrent warmups and returns warm status immediately once ready", async () => {
    await closeSharedBrowser();
    expect(getBrowserWarmupStatus().status).toBe("cold");

    const [snapA, snapB] = await Promise.all([
      warmupSharedBrowser("http://127.0.0.1:3100"),
      warmupSharedBrowser(),
    ]);

    expect(snapA.status).toBe("warm");
    expect(snapB.status).toBe("warm");
    expect(typeof snapA.warmedAt).toBe("string");
    expect(snapA.warmedAt).toBe(snapB.warmedAt);
    expect(getBrowserWarmupStatus().status).toBe("warm");

    const start = Date.now();
    const cached = await warmupSharedBrowser();
    const elapsedMs = Date.now() - start;
    expect(cached.status).toBe("warm");
    expect(cached.warmedAt).toBe(snapA.warmedAt);
    expect(elapsedMs).toBeLessThan(50);
  }, 30_000);
});

describe("PlaywrightGameMaster async XHR settling", () => {
  it("waits for in-flight fetch/XHR errors triggered by a click so telemetry captures them on the exact step", async () => {
    const http = await import("node:http");
    const server = http.createServer((req, res) => {
      if (req.url === "/slow-fail" && req.method === "POST") {
        setTimeout(() => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Upstream promo failure" }));
        }, 320);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><html><body style="margin:0;padding:0;">
        <p>Enough text content to satisfy visual readiness checks for Playwright GameMaster testing.</p>
        <button id="apply-btn" style="width:100%;height:240px;" onclick="fetch('/slow-fail',{method:'POST'}).then(r=>{if(!r.ok)console.error('Coupon API returned 500');});">Apply</button>
      </body></html>`);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}/`;

    const priya = getPresetById("priya-revops")!;
    const gm = new PlaywrightGameMaster();
    try {
      await gm.launch({
        ...priya,
        deviceChaos: { ...priya.deviceChaos, networkLatencyMs: 0 },
      });
      await gm.navigateAndObserve(baseUrl);
      const result = await gm.executeActionAndObserve("click", {
        x: 500,
        y: 120,
        intent: "Click Apply button",
      });
      expect(result.telemetry.networkErrors.some((e) => e.status === 500)).toBe(true);
      expect(
        result.telemetry.consoleErrors.some((msg) => msg.includes("Coupon API returned 500"))
      ).toBe(true);
    } finally {
      await gm.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 30_000);
});
