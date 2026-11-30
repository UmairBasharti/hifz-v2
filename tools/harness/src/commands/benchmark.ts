import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { prepareCtcFrames, readCalibration, readMadd, wordChainSpans } from '@hifzai/engine';
import type { Lengthening, Strictness, Vocabulary } from '@hifzai/engine';
import { displayPath, HARNESS_DIR, OUTPUT_DIR, writeJsonFile } from '../files.ts';
import { HarnessSetupError } from '../sdk.ts';
import { evaluateTake, loadReference, loadVocabulary } from './evaluate.ts';
import { runTranscribe } from './transcribe.ts';

// pnpm benchmark (MASTER_PLAN #66, #68): false alarms the leaderboard's way on Quran Lab's public correct recitations,
// huggingface.co/datasets/Quran-Lab/quran-tajweed-benchmark (NPL-1.2; gated: the owner accepts its terms while logged
// in and writes a read token into .env as HF_TOKEN). Bulk processing only to measure the model (NPL-1.3 §16–17): the
// audio stays in recordings/benchmark (git-ignored), never trained on or shared.
//   pnpm benchmark fetch <config> [--limit n]   rows and audio (16 kHz mono WAV) into recordings/benchmark/<config>
//   pnpm benchmark transcribe <config>          each clip not yet run through the model (runs saved with their heads)
//   pnpm benchmark score <config>               each clip through the engine: clips with any mark per level and per
//                                               reciter, the hidden-words gate, and madd flags per class

const DATASET = 'Quran-Lab/quran-tajweed-benchmark';
const ROWS_URL = 'https://datasets-server.huggingface.co/rows';
const PAGE = 100;
const BENCHMARK_DIR = path.resolve(HARNESS_DIR, '..', '..', 'recordings', 'benchmark');
const DEFAULT_FFMPEG = path.join(process.env['APPDATA'] ?? '', 'Python', 'Python313', 'site-packages', 'imageio_ffmpeg', 'binaries', 'ffmpeg-win-x86_64-v9.0.2.exe');
const LEVELS: Strictness[] = ['lenient', 'standard', 'strict'];
// A flaky connection retries each request a few times, waiting a little longer each time
const TRIES = 5;
const RETRY_WAIT_MS = 3000;

// One clip of the benchmark, as kept beside its audio
interface BenchmarkRow {
  name: string;
  rowIndex: number;
  ayah: string;
  speakerId: string;
  speakerName: string;
  channel: string;
}

// What the engine did with one clip
interface ClipResult {
  name: string;
  ayah: string;
  speakerName: string;
  trackerMarks: string[];
  red: Record<Strictness, string[]>;
  amber: Record<Strictness, string[]>;
  gateFails: string[];
  madd: { unit: number; maddClass: string; count: number | null; flagged: Record<string, boolean> }[];
}

// Runs one step of the benchmark
export async function runBenchmark(step: string | undefined, config: string | undefined, limit: number | undefined, perReciter?: number): Promise<number> {
  if (config === undefined || !/^[a-z0-9_]+$/.test(config)) throw new HarnessSetupError('benchmark needs a config, for example: pnpm benchmark fetch correct_t1p_dev');
  if (step === 'fetch') return perReciter === undefined ? fetchConfig(config, limit ?? Infinity) : fetchSample(config, perReciter);
  if (step === 'transcribe') return transcribeConfig(config);
  if (step === 'score') return scoreConfig(config);
  throw new HarnessSetupError('benchmark steps: fetch, transcribe, score');
}

// The rows and audio of one config, page by page, skipping clips already on this machine
async function fetchConfig(config: string, limit: number): Promise<number> {
  const token = process.env['HF_TOKEN'];
  if (token === undefined || token.trim() === '') {
    throw new HarnessSetupError(`No HF_TOKEN in tools/harness/.env. On huggingface.co, logged in: accept the terms at https://huggingface.co/datasets/${DATASET}, make a read token (Settings, Access Tokens) and add the line HF_TOKEN=<token> to tools/harness/.env`);
  }
  const folder = path.join(BENCHMARK_DIR, config);
  fs.mkdirSync(folder, { recursive: true });
  const rows: BenchmarkRow[] = [];
  let total = Infinity;
  for (let offset = 0; offset < Math.min(total, limit); offset += PAGE) {
    const page = await fetchPage(config, offset, Math.min(PAGE, limit - offset), token);
    total = page.total;
    for (const entry of page.rows) {
      const row = rowOf(config, entry);
      await saveAudio(folder, row.name, entry.audioUrl, token);
      rows.push(row);
    }
    // Written after every page, so a download that stops still lists every clip it saved (running it again goes on)
    fs.writeFileSync(path.join(folder, 'rows.jsonl'), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    console.log(`  ${rows.length} of ${Math.min(total, limit)} clips`);
  }
  console.log(`Saved ${rows.length} clips of ${config} to ${displayPath(folder)}`);
  return 0;
}

// A fair sample, quicker than the whole config (2 cores, 4 GB: about 14 clips a minute): every row's reciter is read
// first (no audio), then up to perReciter clips of each reciter, spread evenly through that reciter's recordings, are
// downloaded. The sample's rows replace rows.jsonl; clips already on this machine are not downloaded again
async function fetchSample(config: string, perReciter: number): Promise<number> {
  const token = process.env['HF_TOKEN'];
  if (token === undefined || token.trim() === '') throw new HarnessSetupError('No HF_TOKEN in tools/harness/.env (see: pnpm benchmark fetch)');
  const folder = path.join(BENCHMARK_DIR, config);
  fs.mkdirSync(folder, { recursive: true });
  const all: { index: number; row: Record<string, unknown>; audioUrl: string }[] = [];
  let total = Infinity;
  for (let offset = 0; offset < total; offset += PAGE) {
    const page = await fetchPage(config, offset, PAGE, token);
    total = page.total;
    all.push(...page.rows);
  }
  const chosen = [...new Set(all.map((entry) => String(entry.row['speaker_name'] ?? '')))].flatMap((speaker) => evenlySpread(all.filter((entry) => String(entry.row['speaker_name'] ?? '') === speaker), perReciter));
  const rows: BenchmarkRow[] = [];
  for (const entry of chosen) {
    const row = rowOf(config, entry);
    await saveAudio(folder, row.name, entry.audioUrl, token);
    rows.push(row);
    fs.writeFileSync(path.join(folder, 'rows.jsonl'), rows.map((saved) => JSON.stringify(saved)).join('\n') + '\n');
    if (rows.length % 50 === 0) console.log(`  ${rows.length} of ${chosen.length} clips`);
  }
  console.log(`Saved a sample of ${rows.length} clips of ${config} (up to ${perReciter} per reciter, from ${all.length}) to ${displayPath(folder)}`);
  return 0;
}

// Up to count items spread evenly through a list (all of them when it is short)
function evenlySpread<Item>(items: Item[], count: number): Item[] {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_unused, index) => items[Math.floor((index * items.length) / count)] as Item);
}

// One page of rows from Hugging Face's rows service, with each row's audio link
async function fetchPage(config: string, offset: number, length: number, token: string): Promise<{ total: number; rows: { index: number; row: Record<string, unknown>; audioUrl: string }[] }> {
  const url = `${ROWS_URL}?dataset=${encodeURIComponent(DATASET)}&config=${config}&split=test&offset=${offset}&length=${length}`;
  const response = await fetchWithRetries(url, { headers: { Authorization: `Bearer ${token}` } }, `rows ${offset}-${offset + length} of ${config}`);
  if (response.status === 401 || response.status === 403) {
    throw new HarnessSetupError(`Hugging Face refused the token for ${DATASET} (${response.status}): accept the dataset's terms on its page while logged in, and check HF_TOKEN in tools/harness/.env`);
  }
  if (!response.ok) throw new Error(`Fetching rows ${offset}-${offset + length} of ${config} failed: ${response.status} ${response.statusText}`);
  const body = (await response.json()) as { num_rows_total?: number; rows?: { row_idx: number; row: Record<string, unknown> }[] };
  const rows = (body.rows ?? []).map((entry) => {
    const audio = entry.row['audio'];
    const first = Array.isArray(audio) ? (audio[0] as { src?: string } | undefined) : undefined;
    return { index: entry.row_idx, row: entry.row, audioUrl: first?.src ?? '' };
  });
  return { total: body.num_rows_total ?? rows.length, rows };
}

// One request, tried again after a dropped connection or a busy server (429, 5xx), up to TRIES times
async function fetchWithRetries(url: string, init: RequestInit, what: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, init);
      if ((response.status === 429 || response.status >= 500) && attempt < TRIES) throw new Error(`the server answered ${response.status}`);
      return response;
    } catch (error) {
      if (attempt >= TRIES) throw new Error(`Fetching ${what} failed after ${TRIES} tries: ${error instanceof Error ? error.message : String(error)}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS * attempt));
    }
  }
}

// What is kept about a row (no audio, no text)
function rowOf(config: string, entry: { index: number; row: Record<string, unknown> }): BenchmarkRow {
  const text = (key: string) => String(entry.row[key] ?? '');
  return { name: `bench-${config}-${entry.index}`, rowIndex: entry.index, ayah: text('ayah'), speakerId: text('speaker_id'), speakerName: text('speaker_name'), channel: text('channel') };
}

// Downloads one clip and turns it into the 16 kHz mono 16-bit WAV the harness reads, unless it is already there
async function saveAudio(folder: string, name: string, audioUrl: string, token: string): Promise<void> {
  const target = path.join(folder, `${name}.wav`);
  if (fs.existsSync(target)) return;
  if (audioUrl === '') throw new Error(`Row ${name} has no audio link`);
  const headers: Record<string, string> = new URL(audioUrl).hostname.endsWith('huggingface.co') ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetchWithRetries(audioUrl, { headers }, `the audio of ${name}`);
  if (!response.ok) throw new Error(`Downloading the audio of ${name} failed: ${response.status} ${response.statusText}`);
  const source = path.join(folder, `${name}.download`);
  fs.writeFileSync(source, Buffer.from(await response.arrayBuffer()));
  const ffmpeg = process.env['FFMPEG'] ?? DEFAULT_FFMPEG;
  if (!fs.existsSync(ffmpeg)) throw new HarnessSetupError(`ffmpeg not found at ${ffmpeg}; set FFMPEG in tools/harness/.env`);
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', source, '-ac', '1', '-ar', '16000', '-sample_fmt', 's16', target]);
  fs.rmSync(source);
}

// The rows of a fetched config
function readRows(config: string): BenchmarkRow[] {
  const file = path.join(BENCHMARK_DIR, config, 'rows.jsonl');
  if (!fs.existsSync(file)) throw new HarnessSetupError(`No clips of ${config} yet. Run: pnpm benchmark fetch ${config}`);
  return fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as BenchmarkRow);
}

// Each clip not yet run through the model, in the model's default context, heads saved for the engine
async function transcribeConfig(config: string): Promise<number> {
  const missing = readRows(config).filter((row) => !fs.existsSync(path.join(OUTPUT_DIR, 'runs', `${row.name}.json`)));
  console.log(`${missing.length} clips of ${config} to run through the model`);
  if (missing.length === 0) return 0;
  return runTranscribe({ wavPaths: missing.map((row) => path.join(BENCHMARK_DIR, config, `${row.name}.wav`)), context: undefined, saveHeads: true });
}

// Every clip through the engine, then the share of correct clips with any mark (the leaderboard's false alarms)
async function scoreConfig(config: string): Promise<number> {
  const rows = readRows(config).filter((row) => fs.existsSync(path.join(OUTPUT_DIR, 'runs', `${row.name}.json`)));
  if (rows.length === 0) throw new HarnessSetupError(`No clip of ${config} has been run yet. Run: pnpm benchmark transcribe ${config}`);
  const vocabulary = loadVocabulary();
  const calibration = readCalibration(JSON.parse(fs.readFileSync(path.join(OUTPUT_DIR, 'calibration.json'), 'utf8')));
  const reference = loadReference(calibration);
  const lengthening = loadLengthening(calibration.tokensSha256);
  const results = rows.map((row) => scoreClip(row, vocabulary, calibration, reference, lengthening));
  const summary = summarize(results);
  printSummary(config, summary);
  writeJsonFile(path.join(OUTPUT_DIR, 'benchmark', `${config}.json`), { config, summary, clips: results });
  return 0;
}

// One clip: the engine's marks at each level, the gate at Normal, and its madd readings over the whole clip
function scoreClip(row: BenchmarkRow, vocabulary: Vocabulary, calibration: ReturnType<typeof readCalibration>, reference: ReturnType<typeof loadReference>, lengthening: Record<string, [number, string, number[]][]>): ClipResult {
  const [surah = '0', ayah = '0'] = row.ayah.split(':');
  const evaluation = evaluateTake({ runName: row.name, range: `${surah}:${ayah}-${ayah}`, gate: 'normal' });
  const trackerList = (key: string) => {
    const value = evaluation.tracker[key];
    return Array.isArray(value) ? value : [];
  };
  const report = (level: Strictness) => evaluation.reports.find((entry) => entry.strictness === level);
  const red = Object.fromEntries(LEVELS.map((level) => [level, (report(level)?.redWords ?? []).map((word) => word.wordKey)])) as Record<Strictness, string[]>;
  const amber = Object.fromEntries(LEVELS.map((level) => [level, (report(level)?.amberWords ?? []).map((word) => word.wordKey)])) as Record<Strictness, string[]>;
  const madd = maddOfClip(row.ayah, evaluation.run.heads.timing, vocabulary, calibration, reference, lengthening);
  return { name: row.name, ayah: row.ayah, speakerName: row.speakerName, trackerMarks: [...trackerList('wrong'), ...trackerList('skipped'), ...trackerList('added')], red, amber, gateFails: evaluation.gate?.failed ?? [], madd };
}

// The madd of a whole clip of one ayah, at both lengthening presets, as Quran Lab's engine reads it
function maddOfClip(ayahKey: string, timing: Parameters<typeof prepareCtcFrames>[0] | null, vocabulary: Vocabulary, calibration: ReturnType<typeof readCalibration>, reference: ReturnType<typeof loadReference>, lengthening: Record<string, [number, string, number[]][]>): ClipResult['madd'] {
  const madd = calibration.madd(calibration.defaultContext);
  const words = reference.ayahs[ayahKey]?.words ?? [];
  if (timing === null || madd === null || words.length === 0) return [];
  const path = words.flatMap((word) => word.units);
  const pathWords = words.flatMap((word, index) => word.units.map(() => index));
  const spans = wordChainSpans(prepareCtcFrames(timing, 0, timing.frames, vocabulary.blank, vocabulary.wordBar), path, pathWords);
  if (spans === null) return [];
  const entries: Lengthening[] = (lengthening[ayahKey] ?? []).map(([unit, maddClass, scoring]) => ({ unit, maddClass, scoring }));
  const byPreset = ['strict', 'balanced'].map((preset) => readMadd({ vocabulary, madd, preset, path, pathWords, spans, lengthening: entries, readWithStop: true }));
  return (byPreset[0]?.items ?? []).map((item, index) => ({ unit: item.unit, maddClass: item.maddClass, count: item.count, flagged: { strict: item.flagged, balanced: byPreset[1]?.items[index]?.flagged ?? false } }));
}

// The madd table built for the model's tokens (packages/quran-data build-lengthening)
function loadLengthening(tokensSha256: string): Record<string, [number, string, number[]][]> {
  const folder = path.resolve(HARNESS_DIR, '..', '..', 'packages', 'quran-data', 'generated');
  const name = fs.existsSync(folder) ? fs.readdirSync(folder).find((file) => file.startsWith('lengthening-') && file.endsWith(`-${tokensSha256.slice(0, 8)}.json`)) : undefined;
  if (name === undefined) {
    console.warn('No lengthening table for this model: madd is not read. Run: pnpm --filter @hifzai/quran-data build-lengthening');
    return {};
  }
  return (JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')) as { ayahs: Record<string, [number, string, number[]][]> }).ayahs;
}

// The shares the leaderboard counts, per level, per reciter, and the madd flags per class
function summarize(results: readonly ClipResult[]) {
  const marked = (result: ClipResult, level: Strictness) => result.trackerMarks.length > 0 || result.red[level].length > 0 || result.amber[level].length > 0;
  const share = (count: number) => Math.round((count / Math.max(1, results.length)) * 1000) / 10;
  const levels = Object.fromEntries(LEVELS.map((level) => [level, { clipsMarked: share(results.filter((result) => marked(result, level)).length), clipsWithRed: share(results.filter((result) => result.trackerMarks.length > 0 || result.red[level].length > 0).length) }]));
  const reciters = [...new Set(results.map((result) => result.speakerName))].map((speaker) => {
    const own = results.filter((result) => result.speakerName === speaker);
    return { speaker, clips: own.length, markedAtStandard: own.filter((result) => marked(result, 'standard')).length };
  });
  const maddClasses = [...new Set(results.flatMap((result) => result.madd.map((item) => item.maddClass)))].map((maddClass) => {
    const sites = results.flatMap((result) => result.madd.filter((item) => item.maddClass === maddClass));
    return { maddClass, sites: sites.length, flaggedStrict: sites.filter((item) => item.flagged['strict']).length, flaggedBalanced: sites.filter((item) => item.flagged['balanced']).length };
  });
  return { clips: results.length, levels, gateClipsFailed: share(results.filter((result) => result.gateFails.length > 0).length), reciters, maddClasses };
}

// The summary in a few lines
function printSummary(config: string, summary: ReturnType<typeof summarize>): void {
  console.log(`\n${config}: ${summary.clips} correct clips`);
  for (const level of LEVELS) {
    const entry = summary.levels[level];
    console.log(`  ${level.padEnd(9)} clips with any mark ${entry?.clipsMarked}% · with a red or tracker mark ${entry?.clipsWithRed}%`);
  }
  console.log(`  hidden words (Normal): clips with a failed try ${summary.gateClipsFailed}%`);
  for (const entry of summary.maddClasses) console.log(`  madd ${entry.maddClass.padEnd(8)} ${entry.sites} sites · flagged at strict ${entry.flaggedStrict}, at balanced ${entry.flaggedBalanced}`);
  console.log('  per reciter (marked at Standard): ' + summary.reciters.map((entry) => `${entry.speaker} ${entry.markedAtStandard}/${entry.clips}`).join(', '));
}
