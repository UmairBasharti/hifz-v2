import fs from 'node:fs';
import path from 'node:path';
import type { TajweedHeads, TajweedModel } from '@quran-lab/tajweedformer';
import { OUTPUT_DIR, displayPath, resolveUserPath, writeJsonFile } from '../files.ts';
import { tokenSettleLatencies } from '../latency.ts';
import { closeModel, HarnessSetupError, openModel } from '../sdk.ts';
import { formatMillisecondSummary, summarize } from '../stats.ts';
import { runTake } from '../take.ts';
import { readWavFile } from '../wav.ts';

// The options transcribe accepts after the WAV paths
export interface TranscribeOptions {
  wavPaths: string[];
  context: string | undefined;
  saveHeads: boolean;
}

// Runs each WAV through the model as fast as this PC allows and saves what it heard, with settle latencies
export async function runTranscribe(options: TranscribeOptions): Promise<number> {
  if (options.wavPaths.length === 0) {
    throw new HarnessSetupError('transcribe needs at least one WAV file, for example: pnpm transcribe ../../recordings/112-ikhlas.wav');
  }
  const audioFiles = options.wavPaths.map((wavPath) => resolveUserPath(wavPath));
  const missing = audioFiles.filter((filePath) => !fs.existsSync(filePath));
  if (missing.length > 0) {
    throw new HarnessSetupError(`WAV file not found: ${missing.join(', ')}`);
  }
  const opened = await openModel();
  try {
    for (const audioFile of audioFiles) {
      await transcribeOneFile(opened.model, audioFile, options);
    }
    return 0;
  } finally {
    await closeModel(opened);
  }
}

// Decodes one WAV, runs one take over it, prints a summary and writes out/runs/<name>.json
async function transcribeOneFile(model: TajweedModel, audioFile: string, options: TranscribeOptions): Promise<void> {
  const audio = readWavFile(audioFile);
  const contextName = options.context ?? model.defaultContext;
  console.log(`\n${path.basename(audioFile)}: ${(audio.durationMs / 1000).toFixed(1)} s at ${audio.sampleRate} Hz, ${audio.sourceChannelCount} channel(s) · context ${contextName}`);

  const take = await runTake(model, { samples: audio.samples, sampleRate: audio.sampleRate }, contextName, options.saveHeads);
  const latencies = tokenSettleLatencies(take.decoded.tokens, take.chunkRecords, model.tokens.wordBar);
  const latencySummary = summarize(latencies);
  const realTimeFactor = take.computeMs / Math.max(1, audio.durationMs);

  console.log(`  heard (${take.decoded.words.length} words, ${take.decoded.tokens.length} tokens): ${take.decoded.text}`);
  console.log(`  chunks: ${take.chunkRecords.length} · compute on this PC: ${take.computeMs} ms (real-time factor ${realTimeFactor.toFixed(3)})`);
  console.log(`  sound settle latency (audio time, end of take excluded): ${formatMillisecondSummary(latencySummary)}`);

  const baseName = path.basename(audioFile, path.extname(audioFile));
  const reportPath = path.join(OUTPUT_DIR, 'runs', `${baseName}.json`);
  writeJsonFile(reportPath, {
    file: audioFile,
    durationMs: audio.durationMs,
    sampleRate: audio.sampleRate,
    model: { id: model.id, version: model.version, build: model.build },
    context: contextName,
    chunkMs: model.chunkMs(contextName),
    computeMs: take.computeMs,
    realTimeFactor,
    text: take.decoded.text,
    tokens: take.decoded.tokens,
    words: take.decoded.words.map((word) => ({ index: word.index, text: word.text, firstMs: word.firstMs, lastMs: word.lastMs, confidence: word.confidence })),
    tokenSettleLatencyMs: { ...latencySummary, values: latencies },
    chunkSettleRecords: take.chunkRecords,
    events: take.events,
  });
  console.log(`  saved ${displayPath(reportPath)}`);
  if (options.saveHeads) {
    saveHeads(take.heads, path.join(OUTPUT_DIR, 'runs', `${baseName}.heads`));
  }
}

// Writes every head of the take as raw little-endian float32 (frames × classes, row major) plus an index.json
function saveHeads(heads: TajweedHeads, folder: string): void {
  fs.mkdirSync(folder, { recursive: true });
  const index = [];
  for (const headName of heads.names) {
    const head = heads.get(headName);
    if (head === null) {
      continue;
    }
    const bytes = Buffer.from(head.values.buffer, head.values.byteOffset, head.values.byteLength);
    fs.writeFileSync(path.join(folder, `${headName}.f32`), bytes);
    index.push({ name: head.name, kind: head.kind, frameMs: head.frameMs, frames: head.frames, classes: head.classes, file: `${headName}.f32` });
  }
  writeJsonFile(path.join(folder, 'index.json'), index);
  console.log(`  saved ${index.length} heads to ${displayPath(folder)}`);
}
