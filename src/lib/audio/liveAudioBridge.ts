/**
 * Browser + Node-testable PCM audio helpers and Web Audio engine for
 * bidirectional Gemini 4 Live voice-to-voice debrief conversations.
 */

const DEFAULT_INPUT_SAMPLE_RATE = 16000;
const DEFAULT_OUTPUT_SAMPLE_RATE = 24000;

export function downsampleFloat32ToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = DEFAULT_INPUT_SAMPLE_RATE
): Int16Array {
  if (input.length === 0 || inputSampleRate <= 0 || targetSampleRate <= 0) {
    return new Int16Array(0);
  }

  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) {
        sum += input[j];
      }
      const avg = sum / (end - start);
      const clamped = Math.max(-1, Math.min(1, avg));
      out[i] = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
    }
    return out;
  }

  for (let i = 0; i < outputLength; i += 1) {
    const pos = i * ratio;
    const idx0 = Math.min(input.length - 1, Math.floor(pos));
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = pos - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
  }
  return out;
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sumSq += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length));
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(base64, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return bytesToBase64(bytes);
}

export function base64ToFloat32Pcm(base64: string): Float32Array {
  if (!base64) {
    return new Float32Array(0);
  }
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.length / 2);
  if (sampleCount === 0) {
    return new Float32Array(0);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

/**
 * Encodes Float32 PCM chunks as an in-memory RIFF/WAVE data URL (audio/wav)
 * for instant conversation turn replay.
 */
export function float32ChunksToWavDataUrl(
  chunks: Float32Array[],
  sampleRate = DEFAULT_OUTPUT_SAMPLE_RATE
): string | null {
  const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
  if (totalSamples === 0) {
    return null;
  }

  const dataByteLen = totalSamples * 2;
  const wavBytes = new Uint8Array(44 + dataByteLen);
  const view = new DataView(wavBytes.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      wavBytes[offset + i] = str.charCodeAt(i);
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLen, true);
  writeAscii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLen, true);

  let writeIdx = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, chunk[i]));
      const int16 = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
      view.setInt16(writeIdx, int16, true);
      writeIdx += 2;
    }
  }

  return `data:audio/wav;base64,${bytesToBase64(wavBytes)}`;
}

const WORKLET_PROCESSOR_SOURCE = `
class PersonaPulseMicCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i += 1) {
      this._buffer[this._offset++] = channel[i];
      if (this._offset >= this._buffer.length) {
        const copy = new Float32Array(this._buffer);
        this.port.postMessage(copy, [copy.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("personapulse-mic-capture", PersonaPulseMicCapture);
`;

export interface LiveAudioLevels {
  inputLevel: number;
  outputLevel: number;
  frequencyBins: Uint8Array;
}

export class LiveVoiceAudioEngine {
  private ctx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private currentTurnChunks: Float32Array[] = [];

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micWorkletNode: AudioWorkletNode | null = null;
  private micProcessorNode: ScriptProcessorNode | null = null;
  private micMuteGain: GainNode | null = null;
  private workletUrl: string | null = null;

  private outputFreqBuf = new Uint8Array(128);
  private inputTimeBuf = new Float32Array(256);
  private outputTimeBuf = new Float32Array(256);

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") {
      return null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      this.ctx = new AudioCtx();
      this.outputGain = this.ctx.createGain();
      this.outputGain.gain.value = 1.0;

      this.outputAnalyser = this.ctx.createAnalyser();
      this.outputAnalyser.fftSize = 256;
      this.outputAnalyser.smoothingTimeConstant = 0.82;

      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.ctx.destination);

      this.outputFreqBuf = new Uint8Array(this.outputAnalyser.frequencyBinCount);
      this.outputTimeBuf = new Float32Array(this.outputAnalyser.fftSize);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  /**
   * Unlocks and resumes the AudioContext synchronously during a user gesture so
   * asynchronous WebSocket audio chunks and HTTP fallback clips play audibly.
   */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.outputGain) {
      return;
    }
    try {
      const buffer = ctx.createBuffer(1, 1, DEFAULT_OUTPUT_SAMPLE_RATE);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.outputGain);
      source.start(0);
    } catch {
      // Ignore unlock edge errors in restricted audio environments.
    }
  }

  async playAudioDataUrl(
    dataUrl: string,
    onPlaybackStateChange?: (playing: boolean) => void
  ): Promise<boolean> {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx < 0) {
      return false;
    }
    const base64 = dataUrl.slice(commaIdx + 1).trim();
    if (!base64) {
      return false;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.outputGain) {
      return false;
    }
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const rawBytes = base64ToBytes(base64);
      const copyBuf = new ArrayBuffer(rawBytes.byteLength);
      new Uint8Array(copyBuf).set(rawBytes);
      const audioBuffer = await ctx.decodeAudioData(copyBuf);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.outputGain);

      this.activeSources.add(source);
      onPlaybackStateChange?.(true);

      source.onended = () => {
        source.disconnect();
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.nextPlayTime = 0;
          onPlaybackStateChange?.(false);
        }
      };

      const startTime = Math.max(ctx.currentTime + 0.015, this.nextPlayTime);
      this.nextPlayTime = startTime + audioBuffer.duration;
      source.start(startTime);
      return true;
    } catch {
      return false;
    }
  }

  enqueueOutputPcmBase64(
    base64: string,
    onPlaybackStateChange?: (playing: boolean) => void
  ): void {
    const samples = base64ToFloat32Pcm(base64);
    if (samples.length === 0) {
      return;
    }
    this.currentTurnChunks.push(samples);

    const ctx = this.ensureContext();
    if (!ctx || !this.outputGain) {
      return;
    }

    const buffer = ctx.createBuffer(1, samples.length, DEFAULT_OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputGain);

    const startTime = Math.max(ctx.currentTime + 0.015, this.nextPlayTime);
    this.nextPlayTime = startTime + buffer.duration;

    this.activeSources.add(source);
    onPlaybackStateChange?.(true);

    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.nextPlayTime = 0;
        onPlaybackStateChange?.(false);
      }
    };

    source.start(startTime);
  }

  flushTurnRecordingAsWavDataUrl(): string | null {
    const url = float32ChunksToWavDataUrl(
      this.currentTurnChunks,
      DEFAULT_OUTPUT_SAMPLE_RATE
    );
    this.currentTurnChunks = [];
    return url;
  }

  interruptOutput(onPlaybackStateChange?: (playing: boolean) => void): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source errors.
      }
      source.disconnect();
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.currentTurnChunks = [];
    onPlaybackStateChange?.(false);
  }

  async startMic(onAudioChunk: (base64Pcm16k: string) => void): Promise<void> {
    this.stopMic();
    const ctx = this.ensureContext();
    if (!ctx || !navigator?.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is not supported in this browser.");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.micStream = stream;

    const source = ctx.createMediaStreamSource(stream);
    this.micSource = source;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    this.inputAnalyser = analyser;
    this.inputTimeBuf = new Float32Array(analyser.fftSize);
    source.connect(analyser);

    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;
    this.micMuteGain = muteGain;

    const handleSamples = (floatSamples: Float32Array) => {
      const int16 = downsampleFloat32ToInt16Pcm(
        floatSamples,
        ctx.sampleRate,
        DEFAULT_INPUT_SAMPLE_RATE
      );
      if (int16.length > 0) {
        onAudioChunk(int16ToBase64(int16));
      }
    };

    if (typeof AudioWorkletNode !== "undefined" && ctx.audioWorklet) {
      try {
        const blob = new Blob([WORKLET_PROCESSOR_SOURCE], {
          type: "application/javascript",
        });
        this.workletUrl = URL.createObjectURL(blob);
        await ctx.audioWorklet.addModule(this.workletUrl);
        const workletNode = new AudioWorkletNode(ctx, "personapulse-mic-capture");
        workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
          if (event.data instanceof Float32Array) {
            handleSamples(event.data);
          }
        };
        analyser.connect(workletNode);
        workletNode.connect(muteGain);
        muteGain.connect(ctx.destination);
        this.micWorkletNode = workletNode;
        return;
      } catch {
        if (this.workletUrl) {
          URL.revokeObjectURL(this.workletUrl);
          this.workletUrl = null;
        }
      }
    }

    // Fallback to ScriptProcessorNode for older WebKit builds
    const processor = ctx.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const channel = event.inputBuffer.getChannelData(0);
      handleSamples(new Float32Array(channel));
    };
    analyser.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);
    this.micProcessorNode = processor;
  }

  stopMic(): void {
    if (this.micWorkletNode) {
      this.micWorkletNode.port.onmessage = null;
      this.micWorkletNode.disconnect();
      this.micWorkletNode = null;
    }
    if (this.micProcessorNode) {
      this.micProcessorNode.onaudioprocess = null;
      this.micProcessorNode.disconnect();
      this.micProcessorNode = null;
    }
    if (this.micMuteGain) {
      this.micMuteGain.disconnect();
      this.micMuteGain = null;
    }
    if (this.inputAnalyser) {
      this.inputAnalyser.disconnect();
      this.inputAnalyser = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
  }

  getLevels(): LiveAudioLevels {
    let inputLevel = 0;
    let outputLevel = 0;

    if (this.inputAnalyser && this.micStream) {
      this.inputAnalyser.getFloatTimeDomainData(this.inputTimeBuf);
      inputLevel = computeRmsLevel(this.inputTimeBuf);
    }

    if (this.outputAnalyser) {
      this.outputAnalyser.getFloatTimeDomainData(this.outputTimeBuf);
      outputLevel = computeRmsLevel(this.outputTimeBuf);
      this.outputAnalyser.getByteFrequencyData(this.outputFreqBuf);
    }

    return {
      inputLevel,
      outputLevel,
      frequencyBins: this.outputFreqBuf,
    };
  }

  destroy(): void {
    this.stopMic();
    this.interruptOutput();
    if (this.outputGain) {
      this.outputGain.disconnect();
      this.outputGain = null;
    }
    if (this.outputAnalyser) {
      this.outputAnalyser.disconnect();
      this.outputAnalyser = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

export interface StepAudioChunkEvent {
  personaId: string;
  stepIndex: number;
  pcmBase64: string;
  sampleRate: number;
}

interface BufferedPcmChunk {
  pcmBase64: string;
  sampleRate: number;
}

/**
 * Plays live streamed 24 kHz PCM voiceover chunks for Story Mode steps without
 * waiting for full-clip completion, firing `onFinish` only after both the
 * stream finishes (`step_audio`) and all scheduled audio buffers complete.
 */
export class StepStreamAudioPlayer {
  private ctx: AudioContext | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private activeKey: string | null = null;
  private streamEnded = false;
  private receivedAnyChunk = false;
  private bufferedByKey = new Map<string, BufferedPcmChunk[]>();
  private pendingCompletionByKey = new Map<string, string | null>();
  private onPlayingChange: ((playing: boolean) => void) | null = null;
  private onFinish: (() => void) | null = null;
  private onFallbackAudio: ((audioBase64: string | null, finish: () => void) => void) | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") {
      return null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private scheduleChunk(pcmBase64: string, sampleRate: number): boolean {
    const samples = base64ToFloat32Pcm(pcmBase64);
    if (samples.length === 0) {
      return false;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return false;
    }

    const buffer = ctx.createBuffer(1, samples.length, sampleRate || DEFAULT_OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.015, this.nextPlayTime);
    this.nextPlayTime = startTime + buffer.duration;

    this.receivedAnyChunk = true;
    this.activeSources.add(source);
    this.onPlayingChange?.(true);

    const expectedKey = this.activeKey;
    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (
        expectedKey === this.activeKey &&
        this.streamEnded &&
        this.activeSources.size === 0
      ) {
        this.nextPlayTime = 0;
        const done = this.onFinish;
        this.onFinish = null;
        this.onPlayingChange?.(false);
        done?.();
      }
    };

    source.start(startTime);
    return true;
  }

  enqueueChunk(key: string, pcmBase64: string, sampleRate: number): void {
    if (key === this.activeKey && !this.streamEnded) {
      this.scheduleChunk(pcmBase64, sampleRate);
      return;
    }
    const existing = this.bufferedByKey.get(key) ?? [];
    existing.push({ pcmBase64, sampleRate });
    this.bufferedByKey.set(key, existing);
  }

  startStep(params: {
    key: string;
    onPlayingChange: (playing: boolean) => void;
    onFinish: () => void;
    onFallbackAudio: (audioBase64: string | null, finish: () => void) => void;
  }): void {
    this.stopSourcesOnly();
    this.activeKey = params.key;
    this.streamEnded = false;
    this.receivedAnyChunk = false;
    this.nextPlayTime = 0;
    this.onPlayingChange = params.onPlayingChange;
    this.onFinish = params.onFinish;
    this.onFallbackAudio = params.onFallbackAudio;
    this.onPlayingChange(true);

    const queued = this.bufferedByKey.get(params.key);
    if (queued && queued.length > 0) {
      this.bufferedByKey.delete(params.key);
      for (const chunk of queued) {
        this.scheduleChunk(chunk.pcmBase64, chunk.sampleRate);
      }
    }

    if (this.pendingCompletionByKey.has(params.key)) {
      const earlyAudioBase64 = this.pendingCompletionByKey.get(params.key) ?? null;
      this.pendingCompletionByKey.delete(params.key);
      this.completeStep(params.key, earlyAudioBase64);
    }
  }

  completeStep(key: string, audioBase64: string | null): void {
    if (key !== this.activeKey) {
      this.pendingCompletionByKey.set(key, audioBase64);
      return;
    }
    if (this.streamEnded) {
      return;
    }
    this.streamEnded = true;

    const queued = this.bufferedByKey.get(key);
    if (queued && queued.length > 0) {
      this.bufferedByKey.delete(key);
      for (const chunk of queued) {
        this.scheduleChunk(chunk.pcmBase64, chunk.sampleRate);
      }
    }

    if (this.receivedAnyChunk) {
      if (this.activeSources.size === 0) {
        const done = this.onFinish;
        this.onFinish = null;
        this.onPlayingChange?.(false);
        done?.();
      }
      return;
    }

    const done = this.onFinish;
    this.onFinish = null;
    if (this.onFallbackAudio && done) {
      this.onFallbackAudio(audioBase64, done);
      return;
    }
    this.onPlayingChange?.(false);
    done?.();
  }

  private stopSourcesOnly(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source errors.
      }
      source.disconnect();
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
  }

  stop(): void {
    this.stopSourcesOnly();
    this.activeKey = null;
    this.streamEnded = true;
    this.receivedAnyChunk = false;
    this.onFinish = null;
    this.onFallbackAudio = null;
    this.onPlayingChange?.(false);
    this.onPlayingChange = null;
  }

  destroy(): void {
    this.stop();
    this.bufferedByKey.clear();
    this.pendingCompletionByKey.clear();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
