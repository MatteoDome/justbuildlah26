import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import type { PersonaVideoMetadata, StepTrace } from "@/lib/types";

const execFileAsync = promisify(execFile);

export interface VideoSegment {
  startSec: number;
  endSec: number;
}

export interface StepVideoWindow {
  stepIndex: number;
  viewReadySec: number;
  preActionDurationSec: number;
  clips: VideoSegment[];
}

export interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmData: Buffer;
}

const DEFAULT_MERGE_GAP_SEC = 0.25;
const FFMPEG_TIMEOUT_MS = 90_000;
const FFPROBE_TIMEOUT_MS = 10_000;
const VIDEO_FPS = 15;
const TARGET_AUDIO_SAMPLE_RATE = 24000;
const SAMPLES_PER_FRAME = TARGET_AUDIO_SAMPLE_RATE / VIDEO_FPS; // 1600 exact
const BYTES_PER_FRAME = SAMPLES_PER_FRAME * 2; // 3200 bytes for 16-bit mono PCM

export function getVideosBaseDir(): string {
  return path.join(os.tmpdir(), "personapulse-videos");
}

function sanitizePathPart(value: string, fallback: string): string {
  const cleaned = path.basename(value).replace(/[^a-zA-Z0-9._-]/g, "_");
  return cleaned.length > 0 && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
}

/**
 * Wraps raw 16-bit mono PCM bytes into a standard 44-byte RIFF/WAVE buffer.
 */
export function buildWavFromPcm(
  pcmData: Buffer,
  sampleRate = TARGET_AUDIO_SAMPLE_RATE,
  channels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

/**
 * Parses a RIFF/WAVE buffer, extracting sample rate, channels, bit depth,
 * and raw PCM payload. Returns null for non-WAV or truncated buffers.
 */
export function parseWavPcm(wavBuffer: Buffer): ParsedWav | null {
  if (wavBuffer.length < 44) {
    return null;
  }
  if (
    wavBuffer.toString("ascii", 0, 4) !== "RIFF" ||
    wavBuffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    return null;
  }

  let sampleRate = TARGET_AUDIO_SAMPLE_RATE;
  let channels = 1;
  let bitsPerSample = 16;
  let foundFmt = false;
  let pcmData: Buffer | null = null;

  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(wavBuffer.length, dataStart + chunkSize);

    if (chunkId === "fmt " && dataEnd - dataStart >= 16) {
      channels = wavBuffer.readUInt16LE(dataStart + 2);
      sampleRate = wavBuffer.readUInt32LE(dataStart + 4);
      bitsPerSample = wavBuffer.readUInt16LE(dataStart + 14);
      foundFmt = true;
    } else if (chunkId === "data") {
      pcmData = wavBuffer.subarray(dataStart, dataEnd);
      break;
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!foundFmt || !pcmData || pcmData.length === 0) {
    return null;
  }
  return { sampleRate, channels, bitsPerSample, pcmData };
}

function normalizeToMono24k16Bit(parsed: ParsedWav): Buffer {
  if (parsed.bitsPerSample !== 16 || parsed.channels <= 0 || parsed.sampleRate <= 0) {
    return Buffer.alloc(0);
  }

  const blockAlign = parsed.channels * 2;
  const inputFrames = Math.floor(parsed.pcmData.length / blockAlign);
  if (inputFrames === 0) {
    return Buffer.alloc(0);
  }

  if (parsed.sampleRate === TARGET_AUDIO_SAMPLE_RATE && parsed.channels === 1) {
    return parsed.pcmData.subarray(0, inputFrames * 2);
  }

  // Downmix to mono Int16
  const mono = new Int16Array(inputFrames);
  for (let i = 0; i < inputFrames; i += 1) {
    let sum = 0;
    const base = i * blockAlign;
    for (let ch = 0; ch < parsed.channels; ch += 1) {
      sum += parsed.pcmData.readInt16LE(base + ch * 2);
    }
    mono[i] = Math.round(sum / parsed.channels);
  }

  if (parsed.sampleRate === TARGET_AUDIO_SAMPLE_RATE) {
    return Buffer.from(mono.buffer, mono.byteOffset, mono.byteLength);
  }

  // Linear resample to 24kHz
  const outFrames = Math.max(
    1,
    Math.round((inputFrames * TARGET_AUDIO_SAMPLE_RATE) / parsed.sampleRate)
  );
  const out = Buffer.alloc(outFrames * 2);
  const ratio = parsed.sampleRate / TARGET_AUDIO_SAMPLE_RATE;
  for (let i = 0; i < outFrames; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.min(inputFrames - 1, Math.floor(srcPos));
    const idx1 = Math.min(inputFrames - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const sample = Math.round(mono[idx0] * (1 - frac) + mono[idx1] * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), i * 2);
  }
  return out;
}

/**
 * Normalizes and merges overlapping or near-adjacent active video intervals
 * while preserving longer idle/loading gaps so ffmpeg can drop them.
 */
export function mergeActiveVideoSegments(
  segments: VideoSegment[],
  maxGapSec: number = DEFAULT_MERGE_GAP_SEC
): VideoSegment[] {
  const normalized: VideoSegment[] = [];
  for (const seg of segments) {
    if (!Number.isFinite(seg.startSec) || !Number.isFinite(seg.endSec)) {
      continue;
    }
    const startSec = Math.max(0, Number(seg.startSec.toFixed(3)));
    const endSec = Math.max(0, Number(seg.endSec.toFixed(3)));
    if (endSec > startSec) {
      normalized.push({ startSec, endSec });
    }
  }

  if (normalized.length === 0) {
    return [];
  }

  normalized.sort((a, b) => a.startSec - b.startSec);

  const merged: VideoSegment[] = [{ ...normalized[0] }];
  for (let i = 1; i < normalized.length; i += 1) {
    const current = normalized[i];
    const last = merged[merged.length - 1];
    if (current.startSec <= last.endSec + maxGapSec) {
      last.endSec = Math.max(last.endSec, current.endSec);
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

/**
 * Builds deterministic ffmpeg arguments that select active intervals, strip
 * static/duplicate frames via mpdecimate, re-time PTS smoothly, and guarantee
 * even dimensions for H.264 yuv420p playback across mobile/odd viewports.
 */
export function buildFfmpegTrimArgs(
  inputPath: string,
  outputPath: string,
  segments: VideoSegment[]
): string[] {
  const merged = mergeActiveVideoSegments(segments);
  const filters: string[] = [];

  if (merged.length > 0) {
    const betweenExpr = merged
      .map((s) => `between(t,${s.startSec.toFixed(3)},${s.endSec.toFixed(3)})`)
      .join("+");
    filters.push(`select='${betweenExpr}'`);
  }

  filters.push("mpdecimate=keep=4:max=15");
  filters.push("setpts=N/(15*TB)");
  filters.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");

  return [
    "-y",
    "-i",
    inputPath,
    "-vf",
    filters.join(","),
    "-r",
    "15",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "26",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-an",
    outputPath,
  ];
}

interface ClipOperation {
  startFrame: number;
  endFrame: number;
  padStartFrames: number;
  padStopFrames: number;
}

interface NarratedBuildResult {
  filterComplex: string;
  useSingleClipDirect: boolean;
  totalOutputFrames: number;
  narrationWavBuffer: Buffer | null;
}

async function probeVideoDurationSec(
  ffprobeBin: string,
  rawVideoPath: string,
  fallbackSec: number
): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      ffprobeBin,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        rawVideoPath,
      ],
      { timeout: FFPROBE_TIMEOUT_MS }
    );
    const parsed = Number.parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  } catch {
    // Fall back to elapsed session clock if ffprobe fails.
  }
  return Math.max(0.25, fallbackSec);
}

function clampFrameClips(
  segments: VideoSegment[],
  totalRawFrames: number
): Array<{ startFrame: number; endFrame: number }> {
  const merged = mergeActiveVideoSegments(segments, DEFAULT_MERGE_GAP_SEC);
  const clamped: Array<{ startFrame: number; endFrame: number }> = [];
  for (const seg of merged) {
    const startFrame = Math.min(
      Math.max(0, Math.floor(seg.startSec * VIDEO_FPS)),
      Math.max(0, totalRawFrames - 1)
    );
    const endFrame = Math.min(
      totalRawFrames,
      Math.max(startFrame + 1, Math.ceil(seg.endSec * VIDEO_FPS))
    );
    if (endFrame > startFrame) {
      clamped.push({ startFrame, endFrame });
    }
  }
  return clamped;
}

function buildNarratedFilterComplexAndAudio(params: {
  totalRawFrames: number;
  segments: VideoSegment[];
  stepWindows?: StepVideoWindow[];
  steps?: StepTrace[];
  initialLandingSec?: number;
}): NarratedBuildResult {
  const { totalRawFrames, segments, stepWindows, steps, initialLandingSec = 0 } = params;
  const clipOps: ClipOperation[] = [];
  const audioStepBuffers: Buffer[] = [];
  let hasAnyAudio = false;

  if (steps && steps.length > 0) {
    const windowByStep = new Map<number, StepVideoWindow>();
    for (const win of stepWindows ?? []) {
      windowByStep.set(win.stepIndex, win);
    }

    const fallbackStartFrame = Math.min(
      Math.max(0, Math.floor(initialLandingSec * VIDEO_FPS)),
      Math.max(0, totalRawFrames - 1)
    );
    const remainingFrames = Math.max(1, totalRawFrames - fallbackStartFrame);

    for (let idx = 0; idx < steps.length; idx += 1) {
      const step = steps[idx];
      const win = windowByStep.get(step.stepIndex);
      let rawClips = win ? clampFrameClips(win.clips, totalRawFrames) : [];

      if (rawClips.length === 0) {
        const sliceStart =
          fallbackStartFrame + Math.floor((idx * remainingFrames) / steps.length);
        const sliceEnd = Math.min(
          totalRawFrames,
          Math.max(
            sliceStart + 1,
            fallbackStartFrame + Math.floor(((idx + 1) * remainingFrames) / steps.length)
          )
        );
        rawClips = [{ startFrame: sliceStart, endFrame: sliceEnd }];
      }

      const rawStepFrames = rawClips.reduce(
        (sum, c) => sum + (c.endFrame - c.startFrame),
        0
      );

      let pcm24k: Buffer = Buffer.alloc(0);
      if (step.voiceover?.audioBase64) {
        const decoded = Buffer.from(step.voiceover.audioBase64, "base64");
        const parsed = parseWavPcm(decoded);
        if (parsed) {
          pcm24k = normalizeToMono24k16Bit(parsed);
        }
      }

      if (pcm24k.length > 0) {
        hasAnyAudio = true;
      }

      const leadInFrames = idx === 0 && pcm24k.length > 0 ? 2 : 0;
      const tailFrames = pcm24k.length > 0 ? 3 : 0;
      const audioFramesNeeded =
        pcm24k.length > 0
          ? Math.ceil(pcm24k.length / BYTES_PER_FRAME) + leadInFrames + tailFrames
          : 0;

      const minStepFrames = idx === 0 ? 24 : 15;
      const targetStepFrames = Math.max(minStepFrames, rawStepFrames, audioFramesNeeded);
      const extraFrames = Math.max(0, targetStepFrames - rawStepFrames);

      let padStartFrames = 0;
      let padStopFrames = extraFrames;
      if (idx === 0) {
        const preFrames = Math.floor((win?.preActionDurationSec ?? 0) * VIDEO_FPS);
        padStartFrames = Math.min(extraFrames, Math.max(0, 15 - preFrames));
        padStopFrames = extraFrames - padStartFrames;
      }

      for (let cIdx = 0; cIdx < rawClips.length; cIdx += 1) {
        const clip = rawClips[cIdx];
        clipOps.push({
          startFrame: clip.startFrame,
          endFrame: clip.endFrame,
          padStartFrames: cIdx === 0 ? padStartFrames : 0,
          padStopFrames: cIdx === rawClips.length - 1 ? padStopFrames : 0,
        });
      }

      const stepAudioBuf = Buffer.alloc(targetStepFrames * BYTES_PER_FRAME, 0);
      if (pcm24k.length > 0) {
        const leadByteOffset = leadInFrames * BYTES_PER_FRAME;
        const maxCopy = Math.max(0, stepAudioBuf.length - leadByteOffset);
        pcm24k.copy(stepAudioBuf, leadByteOffset, 0, Math.min(pcm24k.length, maxCopy));
      }
      audioStepBuffers.push(stepAudioBuf);
    }
  } else {
    let clamped = clampFrameClips(segments, totalRawFrames);
    if (clamped.length === 0) {
      clamped = [{ startFrame: 0, endFrame: totalRawFrames }];
    }
    for (let idx = 0; idx < clamped.length; idx += 1) {
      const clip = clamped[idx];
      const len = clip.endFrame - clip.startFrame;
      clipOps.push({
        startFrame: clip.startFrame,
        endFrame: clip.endFrame,
        padStartFrames: idx === 0 ? Math.max(0, 8 - len) : 0,
        padStopFrames: 0,
      });
    }
  }

  if (clipOps.length === 0) {
    clipOps.push({
      startFrame: 0,
      endFrame: totalRawFrames,
      padStartFrames: 0,
      padStopFrames: 0,
    });
  }

  const totalOutputFrames = clipOps.reduce(
    (sum, c) => sum + (c.endFrame - c.startFrame) + c.padStartFrames + c.padStopFrames,
    0
  );

  const filterLines: string[] = [];
  if (clipOps.length === 1) {
    filterLines.push(`[0:v]fps=${VIDEO_FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2[b0]`);
  } else {
    const branchLabels = clipOps.map((_, i) => `[b${i}]`).join("");
    filterLines.push(
      `[0:v]fps=${VIDEO_FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2,split=${clipOps.length}${branchLabels}`
    );
  }

  const outLabels: string[] = [];
  for (let i = 0; i < clipOps.length; i += 1) {
    const op = clipOps[i];
    const tpadParts: string[] = [];
    if (op.padStartFrames > 0) {
      tpadParts.push(`start_mode=clone:start=${op.padStartFrames}`);
    }
    if (op.padStopFrames > 0) {
      tpadParts.push(`stop_mode=clone:stop=${op.padStopFrames}`);
    }
    const tpadClause = tpadParts.length > 0 ? `,tpad=${tpadParts.join(":")}` : "";
    const outLabel = clipOps.length === 1 ? "[vout]" : `[v${i}]`;
    outLabels.push(outLabel);
    filterLines.push(
      `[b${i}]trim=start_frame=${op.startFrame}:end_frame=${op.endFrame},setpts=PTS-STARTPTS${tpadClause},setpts=N/(${VIDEO_FPS}*TB)${outLabel}`
    );
  }

  if (clipOps.length > 1) {
    filterLines.push(`${outLabels.join("")}concat=n=${clipOps.length}:v=1:a=0[vout]`);
  }

  const narrationWavBuffer =
    hasAnyAudio && audioStepBuffers.length > 0
      ? buildWavFromPcm(Buffer.concat(audioStepBuffers), TARGET_AUDIO_SAMPLE_RATE, 1, 16)
      : null;

  return {
    filterComplex: filterLines.join(";"),
    useSingleClipDirect: clipOps.length === 1,
    totalOutputFrames,
    narrationWavBuffer,
  };
}

export async function processPersonaVideo(params: {
  rawVideoPath: string;
  rawDir: string;
  runId: string;
  personaId: string;
  segments: VideoSegment[];
  rawDurationMs: number;
  stepWindows?: StepVideoWindow[];
  steps?: StepTrace[];
  initialLandingSec?: number;
}): Promise<PersonaVideoMetadata | null> {
  const {
    rawVideoPath,
    rawDir,
    runId,
    personaId,
    segments,
    rawDurationMs,
    stepWindows,
    steps,
    initialLandingSec = 0,
  } = params;

  const safeRunId = sanitizePathPart(runId, "run");
  const safePersonaId = sanitizePathPart(personaId, "persona");
  const runVideoDir = path.join(getVideosBaseDir(), safeRunId);
  await fs.mkdir(runVideoDir, { recursive: true });

  const mp4FileName = `${safePersonaId}.mp4`;
  const mp4Path = path.join(runVideoDir, mp4FileName);
  const webmFileName = `${safePersonaId}.webm`;
  const webmPath = path.join(runVideoDir, webmFileName);

  const ffmpegBin = process.env.FFMPEG_PATH || "ffmpeg";
  const ffprobeBin = process.env.FFPROBE_PATH || "ffprobe";

  try {
    try {
      const rawStat = await fs.stat(rawVideoPath);
      if (rawStat.size === 0) {
        return null;
      }
    } catch {
      return null;
    }

    const probedDurationSec = await probeVideoDurationSec(
      ffprobeBin,
      rawVideoPath,
      rawDurationMs / 1000
    );
    const totalRawFrames = Math.max(1, Math.floor(probedDurationSec * VIDEO_FPS));

    const narrated = buildNarratedFilterComplexAndAudio({
      totalRawFrames,
      segments,
      stepWindows,
      steps,
      initialLandingSec,
    });

    const trimmedDurationMs = Math.round((narrated.totalOutputFrames / VIDEO_FPS) * 1000);
    let narrationWavPath: string | null = null;
    if (narrated.narrationWavBuffer) {
      narrationWavPath = path.join(rawDir, "narration.wav");
      await fs.writeFile(narrationWavPath, narrated.narrationWavBuffer);
    }

    const primaryArgs = [
      "-y",
      "-i",
      rawVideoPath,
      ...(narrationWavPath ? ["-i", narrationWavPath] : []),
      "-filter_complex",
      narrated.filterComplex,
      "-map",
      "[vout]",
      ...(narrationWavPath ? ["-map", "1:a:0"] : []),
      "-r",
      String(VIDEO_FPS),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "24",
      "-pix_fmt",
      "yuv420p",
      ...(narrationWavPath
        ? ["-c:a", "aac", "-b:a", "128k", "-ar", String(TARGET_AUDIO_SAMPLE_RATE)]
        : ["-an"]),
      "-movflags",
      "+faststart",
      mp4Path,
    ];

    try {
      await execFileAsync(ffmpegBin, primaryArgs, { timeout: FFMPEG_TIMEOUT_MS });
      const mp4Stat = await fs.stat(mp4Path);
      if (mp4Stat.size > 0) {
        return {
          filePath: mp4Path,
          fileName: mp4FileName,
          mimeType: "video/mp4",
          sizeBytes: mp4Stat.size,
          rawDurationMs,
          trimmedDurationMs,
        };
      }
    } catch {
      // Retry simple constant-FPS re-encode (plus narration audio if available).
      try {
        const fallbackArgs = [
          "-y",
          "-i",
          rawVideoPath,
          ...(narrationWavPath ? ["-i", narrationWavPath] : []),
          "-vf",
          `fps=${VIDEO_FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2`,
          "-r",
          String(VIDEO_FPS),
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "26",
          "-pix_fmt",
          "yuv420p",
          ...(narrationWavPath
            ? ["-c:a", "aac", "-b:a", "128k", "-ar", String(TARGET_AUDIO_SAMPLE_RATE)]
            : ["-an"]),
          "-movflags",
          "+faststart",
          mp4Path,
        ];
        await execFileAsync(ffmpegBin, fallbackArgs, { timeout: FFMPEG_TIMEOUT_MS });
        const mp4Stat = await fs.stat(mp4Path);
        if (mp4Stat.size > 0) {
          return {
            filePath: mp4Path,
            fileName: mp4FileName,
            mimeType: "video/mp4",
            sizeBytes: mp4Stat.size,
            rawDurationMs,
            trimmedDurationMs: Math.round(probedDurationSec * 1000),
          };
        }
      } catch {
        // Fall through to raw WebM fallback below.
      }
    }

    // Fallback when ffmpeg is missing or fails: preserve the raw WebM file.
    try {
      await fs.copyFile(rawVideoPath, webmPath);
      const webmStat = await fs.stat(webmPath);
      if (webmStat.size > 0) {
        return {
          filePath: webmPath,
          fileName: webmFileName,
          mimeType: "video/webm",
          sizeBytes: webmStat.size,
          rawDurationMs,
          trimmedDurationMs: rawDurationMs,
        };
      }
    } catch {
      return null;
    }

    return null;
  } finally {
    await fs.rm(rawDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
