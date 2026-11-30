// HifzAI's bridge to Quran Lab's TajweedFormer Android SDK (ARCHITECTURE §4.3). The key stays native; audio never
// leaves the phone. During recitation every chunk brings its newly settled tokens and its heads. Every recitation event
// carries the run id its caller chose, so a screen ignores the late events of a run it did not start.
import { NativeModule, requireNativeModule } from 'expo';

// One decoded token that will not change again in its take. Times are take-relative ms (start of a 40 ms frame)
export type SettledToken = {
  id: number;
  firstMs: number;
  peakMs: number;
  lastMs: number;
  confidence: number;
};

// One head of one chunk: frames × classes float32 (little-endian bytes), placed at firstFrame within the take
export type ChunkHead = {
  frameMs: number;
  frames: number;
  classes: number;
  firstFrame: number;
  data: Uint8Array;
};

export type ChunkEvent = {
  run: number;
  take: number;
  index: number;
  startMs: number;
  endMs: number;
  isFinal: boolean;
  speech: boolean;
  // Where the chunk's tentative tail ends (take-relative ms), or null without one: the reciter is still being heard
  tentativeUntilMs: number | null;
  tokens: SettledToken[];
  heads: Partial<Record<'log_probs' | 'inter1_log_probs' | 'timing_log_probs', ChunkHead>>;
};

export type ModelInfo = {
  id: string;
  version: string;
  build: string;
  defaultContext: string;
  contexts: string[];
  chunkMs: Record<string, number>;
  tokenNames: string[];
  referenceAvailable: boolean;
  referenceDownloaded: boolean;
  sharingOffered: boolean;
};

export type LevelEvent = { run: number; rmsDb: number; peakDb: number; clipping: boolean; quiet: boolean };

// runId: chosen with nextRunId() and carried by every event of the run
export type StartOptions = { runId: number; context?: string; keepReplay?: boolean; sessionStartMs?: number };

// unmeteredOnly: download the model on Wi-Fi only (a model already on the phone opens anyway)
export type PrepareOptions = { unmeteredOnly?: boolean };

// What model preparation is doing: looking at what is on the phone, downloading (with bytes), or opening
export type ModelPhase = 'checking' | 'downloading' | 'opening';

export type Connection = 'unmetered' | 'metered' | 'none';

// What the SDK holds on the phone: each model build with its size, and recordings waiting to be shared (always none)
export type SdkStorage = { models: { version: string; build: string; bytes: number }[]; sharingQueueBytes: number };

export type PermissionResponse = { granted: boolean; status: string; canAskAgain?: boolean };

type TajweedSdkEvents = {
  onModelProgress: (event: { phase: ModelPhase; done: number; total: number }) => void;
  onNote: (event: { message: string }) => void;
  onTakeStarted: (event: { run: number; take: number; sessionStartMs: number }) => void;
  onChunk: (event: ChunkEvent) => void;
  onTakeEnded: (event: { run: number; take: number; reason: string }) => void;
  onLevel: (event: LevelEvent) => void;
  // reason: stopped, restarted, background, interrupted (a call), closed, or error (with the error)
  onStopped: (event: { run: number; reason: string; error: string | null }) => void;
};

declare class TajweedSdkModule extends NativeModule<TajweedSdkEvents> {
  // Fails with a coded error: the SDK's code (needs_connection, storage_full, …) or waiting_for_wifi
  prepareModel(options: PrepareOptions): Promise<ModelInfo>;
  getModelInfo(): ModelInfo | null;
  getCalibrationJson(): string | null;
  fetchReference(): Promise<boolean>;
  getReferenceUnits(surah: number, ayah: number): number[];
  diagnose(): Promise<string>;
  getStorage(): Promise<SdkStorage | null>;
  removeModels(): Promise<boolean>;
  getConnection(): Connection;
  requestMicrophonePermission(): Promise<PermissionResponse>;
  // Fails with the coded error microphone_busy while a call holds the microphone
  startRecitation(options: StartOptions): Promise<boolean>;
  // Stops the run with this id; null stops whatever runs
  stopRecitation(runId: number | null): Promise<boolean>;
  // Mutes / unmutes the microphone while the app plays a sound (the take goes on with silence)
  pauseMic(): boolean;
  resumeMic(): boolean;
  playReplay(fromMs: number, toMs: number): boolean;
  stopReplay(): void;
  clearReplay(): void;
  setKeepReplay(keep: boolean): void;
  // The learner's Save: the session's audio between two session times as an M4A in Music/HifzAI (Android 10+);
  // resolves with the folder and name it was saved under. Fails with save_unsupported or recording_failed
  saveRecording(fromMs: number, toMs: number, name: string): Promise<string>;
  // The learner's Share: the same file, handed to the app they pick in Android's share sheet
  shareRecording(fromMs: number, toMs: number, name: string): Promise<boolean>;
  // Whether this phone can Save (Android 10 and later); Share works on every phone
  canSaveRecording(): boolean;
  // Downloads in the background: shows or updates the notification that keeps the app working while it downloads
  // (percent -1 when the size is not known), and hides it when the last download ends
  showDownloads(title: string, text: string, percent: number): void;
  hideDownloads(): void;
}

export const TajweedSdk = requireNativeModule<TajweedSdkModule>('TajweedSdk');

let lastRunId = 0;

// A new id for a recitation run (the recitation screen and voice search each start their own)
export function nextRunId(): number {
  lastRunId += 1;
  return lastRunId;
}

// The stable code of an error from the native module (the SDK's code, waiting_for_wifi, microphone_busy), or null
export function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code: unknown }).code;
  return typeof code === 'string' ? code : null;
}

// A CTC head growing as a take's chunks arrive, in the engine's CtcHead shape (frames × classes, row major)
export class GrowingHead {
  frameMs: number;
  classes: number;
  frames = 0;
  values: Float32Array;

  // Starts empty with room for about a minute
  constructor(frameMs: number, classes: number) {
    this.frameMs = frameMs;
    this.classes = classes;
    this.values = new Float32Array((60_000 / frameMs) * classes);
  }

  // Copies one chunk's frames into place, growing the buffer when needed
  add(head: ChunkHead): void {
    const endFrame = head.firstFrame + head.frames;
    this.ensureFrames(endFrame);
    const floats = toFloat32(head.data);
    this.values.set(floats.subarray(0, head.frames * this.classes), head.firstFrame * this.classes);
    this.frames = Math.max(this.frames, endFrame);
  }

  // Doubles the buffer until it holds the frames
  private ensureFrames(frames: number): void {
    if (frames * this.classes <= this.values.length) return;
    let size = this.values.length;
    while (size < frames * this.classes) size *= 2;
    const grown = new Float32Array(size);
    grown.set(this.values);
    this.values = grown;
  }
}

// Reads little-endian float32 bytes (copying when they are not 4-byte aligned)
function toFloat32(bytes: Uint8Array): Float32Array {
  if (bytes.byteOffset % 4 === 0) return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  return new Float32Array(bytes.slice().buffer);
}
