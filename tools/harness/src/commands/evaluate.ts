// Phase 1: runs a saved take (from `transcribe --save-heads`) through the whole engine (Tracker, Scorer, Pace, Policy)
// at all three strictness settings, and reports what the learner would have seen. On correct recitation every red mark
// is a false flag, which is check 0.8 (≤ 2 red per 100 words at Standard).
import fs from 'node:fs';
import path from 'node:path';
import { buildSessionAyahs, buildVocabulary, colourOf, readCalibration, RecitationSession } from '@hifzai/engine';
import type { Calibration, CtcHead, HifzLevel, Tempo, RecitationRange, ReferenceAyahInput, ReferenceLookup, SdkToken, SessionAyahInput, SettledChunk, Strictness, TakeHeads, Vocabulary, WordEvent, WordResult } from '@hifzai/engine';
import { lookalikeFileName, referenceFileName, wordStem } from '@hifzai/quran-data';
import type { LookalikeTable, QuranText, ReferenceTableData } from '@hifzai/quran-data';
import { HARNESS_DIR, OUTPUT_DIR, displayPath, writeJsonFile } from '../files.ts';
import { asArray, asNumber, asRecord, asString } from '../json.ts';
import { HarnessSetupError } from '../sdk.ts';

const QURAN_DATA_DIR = path.resolve(HARNESS_DIR, '..', '..', 'packages', 'quran-data', 'generated');
const STRICTNESS_LEVELS: Strictness[] = ['lenient', 'standard', 'strict'];
const TARGET_RED_PER_100_WORDS = 2;
// The engine's budget per chunk (ALIGNMENT_ENGINE §5.1): above it the screen falls behind the recitation
const ENGINE_BUDGET_MS_PER_CHUNK = 30;
// Scoring pieces per task, as the app's controller scores them (apps/mobile/src/recitation/controller.ts)
const LIVE_PIECES_PER_STEP = 1;

// The options evaluate accepts
export interface EvaluateOptions {
  runName: string;
  range: string;
  // Seeded swaps (ALIGNMENT_ENGINE §5.4): words whose expected units become those of their look-alike, so a correct
  // recitation of the word is a swap the engine must mark
  swap?: string[];
  // Also replay the take in the hifz gate at this level (ALIGNMENT_ENGINE §11)
  gate?: HifzLevel;
  // Read-along scoring: 'instant' (the engine's default) or 'settled' (engine 0.2.x), to compare the two
  scoring?: 'instant' | 'settled';
  // The learner's speed setting (the app's default is Auto)
  tempo?: Tempo;
  // Words (s:a:w) whose every scoring and gate event is printed, to see why a word was marked
  trace?: string[];
}

// The take replayed in the hifz gate: every try, and what the ladder did. On a correct recitation every fail is false
export interface GateReport {
  level: HifzLevel;
  passed: number;
  failed: string[];
  shown: string[];
  luqmas: string[];
  needsPractice: boolean;
}

// One saved take: its decoded tokens, when each chunk settled how many, and its heads
export interface SavedRun {
  name: string;
  durationMs: number;
  // The model context the take was decoded with (transcribe --context); its calibration scores the take
  context: string | null;
  tokens: SdkToken[];
  chunkRecords: { endMs: number; settled: number; isFinal: boolean }[];
  heads: TakeHeads;
}

// Everything one take showed through the engine, for the console report and for `regress`
export interface TakeEvaluation {
  run: SavedRun;
  range: string;
  tracker: Record<string, number | string[]>;
  trackerEvents: WordEvent[];
  reports: StrictnessReport[];
  // Every scored word at Standard, for comparing two engine versions word by word
  standardScores: { wordKey: string; part: number; wordScore: number; verdict: string }[];
  paceSummary: string;
  live: LiveCheck;
  gate: GateReport | null;
}

// The take replayed chunk by chunk as the app does it: live verdicts, mark delays and the engine's speed
export interface LiveCheck {
  scoredLive: number;
  totalWords: number;
  liveRed: string[];
  // Each word's verdict at the end, as the app scored it (a word in parts: its worst part)
  liveVerdicts: Record<string, string>;
  endRed: string[];
  delaysMs: number[];
  delaysWords: number[];
  speed: EngineSpeed;
}

// How long the engine took per chunk on this computer, and the longest time it fell behind the audio
export interface EngineSpeed {
  meanMs: number;
  p95Ms: number;
  longestMs: number;
  backlogMs: number;
  intervalMs: number;
  // p95 of the two halves of a chunk: the Tracker (pushChunk) and scoring (scoreSettledRuns)
  trackerP95Ms: number;
  scoringP95Ms: number;
  // The longest single task, as the app runs them: a chunk with its first scoring piece, then one piece per task
  longestStepMs: number;
  passes: boolean;
}

// What one strictness setting showed
export interface StrictnessReport {
  strictness: Strictness;
  scoredWords: number;
  red: number;
  amber: number;
  unclear: number;
  redPer100Words: number;
  siteOnlyRed: number;
  redWords: ReportedWord[];
  amberWords: ReportedWord[];
  // Grey: could not hear clearly (low confidence, not scorable, or a start said but not decoded)
  unclearWords: ReportedWord[];
}

// One word in the report, readable without the engine
interface ReportedWord {
  wordKey: string;
  part: number;
  text: string;
  verdict: string;
  wordScore: number;
  findings: string[];
}

// Runs the evaluation and prints the summary; writes out/evaluate/<run>.json
export async function runEvaluate(options: EvaluateOptions): Promise<number> {
  const evaluation = evaluateTake(options);
  printSummary(evaluation.run, evaluation.range, evaluation.tracker, evaluation.reports, evaluation.paceSummary);
  printLiveCheck(evaluation.live);
  if (evaluation.gate !== null) printGateReport(evaluation.gate);
  const reportPath = path.join(OUTPUT_DIR, 'evaluate', `${evaluation.run.name}.json`);
  writeJsonFile(reportPath, { run: evaluation.run.name, range: evaluation.range, tracker: evaluation.tracker, pace: evaluation.paceSummary, reports: evaluation.reports, speed: evaluation.live.speed, trackerEvents: evaluation.trackerEvents });
  console.log(`\nSaved ${displayPath(reportPath)}`);
  return 0;
}

// Replays one saved take through the engine at every strictness, and once more live as the app does it
export function evaluateTake(options: EvaluateOptions): TakeEvaluation {
  const vocabulary = loadVocabulary();
  const calibration = readCalibration(readJson(path.join(OUTPUT_DIR, 'calibration.json'), 'pnpm model-info'));
  const text = readJson(path.join(QURAN_DATA_DIR, 'quran-text.json'), 'pnpm --filter @hifzai/quran-data build-data') as QuranText;
  const reference = loadReference(calibration);
  const ranges = parseRange(options.range, text);
  const ayahs = buildSessionAyahs(vocabulary, ranges, makeLookup(text, reference, loadLookalikes(reference), new Set(options.swap ?? [])));
  const run = loadRun(options.runName);
  const chunks = settledChunks(run);

  const reports: StrictnessReport[] = [];
  let trackerEvents: WordEvent[] = [];
  let standardScores: TakeEvaluation['standardScores'] = [];
  let paceSummary = '';
  for (const strictness of STRICTNESS_LEVELS) {
    const session = new RecitationSession({ vocabulary, calibration, strictness, tempo: options.tempo ?? 'auto', ayahs, ...contextOf(run), ...scoringOf(options) });
    session.startTake(0, run.heads);
    const events = chunks.flatMap((chunk) => session.pushChunk(chunk));
    events.push(...session.finishTake(run.heads));
    printTrace(`${strictness}, end of take`, events, options.trace, vocabulary);
    if (strictness === 'standard') printTracedSounds(session, options.trace, vocabulary);
    if (strictness === 'standard' && process.env['VOWEL_EVIDENCE'] === '1') printVowelEvidence(options.runName, session);
    if (strictness === 'standard' && process.env['WITNESS'] === '1') printWitnessed(options.runName, session, calibration, run.context ?? calibration.defaultContext, vocabulary);
    reports.push(summarizeScoring(strictness, session, calibration, run.context ?? calibration.defaultContext, text, vocabulary));
    if (strictness === 'standard') {
      trackerEvents = events;
      standardScores = [...session.results.values()].map((result) => ({ wordKey: result.wordKey, part: result.part, wordScore: round(result.wordScore), verdict: result.verdict }));
      paceSummary = `ḥaraka ${Math.round(session.pace.harakaMs())} ms from ${session.pace.sampleCount()} recent short vowels`;
    }
  }
  const tracker = summarizeTracker(trackerEvents, ayahs.reduce((total, ayah) => total + (ayah.kind === 'ayah' ? ayah.words.length : 0), 0));
  const live = liveScoringCheck(vocabulary, calibration, ayahs, chunks, run, reports.find((report) => report.strictness === 'standard'), options.trace, { ...scoringOf(options), tempo: options.tempo ?? 'auto' });
  const gate = options.gate === undefined ? null : gateReplay(options.gate, vocabulary, calibration, ayahs, chunks, run, options.trace, options.tempo ?? 'auto');
  return { run, range: options.range, tracker, trackerEvents: trackerEvents.filter((event) => event.type !== 'scored'), reports, standardScores, paceSummary, live, gate };
}

// The model's vocabulary from model-info.json
export function loadVocabulary(): Vocabulary {
  const info = asRecord(readJson(path.join(OUTPUT_DIR, 'model-info.json'), 'pnpm model-info'));
  const names = asArray(asRecord(info?.['tokens'])?.['names']).map((entry) => asString(asRecord(entry)?.['name']) ?? '');
  return buildVocabulary(names);
}

// The built reference table for the loaded calibration's model
export function loadReference(calibration: Calibration): ReferenceTableData {
  const candidates = fs.existsSync(QURAN_DATA_DIR) ? fs.readdirSync(QURAN_DATA_DIR).filter((name) => name.startsWith('reference-')) : [];
  const match = candidates.find((name) => name.endsWith(`-${calibration.tokensSha256.slice(0, 8)}.json`));
  if (match === undefined) {
    throw new HarnessSetupError(`No reference table for tokens ${calibration.tokensSha256.slice(0, 8)} in ${QURAN_DATA_DIR}. Run: pnpm --filter @hifzai/quran-data build-data`);
  }
  const table = readJson(path.join(QURAN_DATA_DIR, match), 'pnpm --filter @hifzai/quran-data build-data') as ReferenceTableData;
  if (referenceFileName(table.model) !== match) throw new HarnessSetupError(`${match} does not describe its own model; rebuild packages/quran-data`);
  return table;
}

// The look-alike stems built for this reference's model (build-lookalikes), or none when the file is not built
function loadLookalikes(reference: ReferenceTableData): LookalikeTable | null {
  const filePath = path.join(QURAN_DATA_DIR, lookalikeFileName(reference.model));
  if (!fs.existsSync(filePath)) {
    console.log(`No ${path.basename(filePath)}: words are tested against nearby look-alikes only. Run: pnpm --filter @hifzai/quran-data build-lookalikes`);
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as LookalikeTable;
}

// The engine's view of the reference table and the text; seeded swaps take their look-alike's units, keeping their
// own ending
function makeLookup(text: QuranText, reference: ReferenceTableData, lookalikes: LookalikeTable | null, swapped: ReadonlySet<string>): ReferenceLookup {
  const vowelIds = new Set(['a', 'i', 'u', 'aa', 'ii', 'uu'].map((name) => reference.tokenNames.indexOf(name)));
  const stemsOf = (units: readonly number[]): number[][] => lookalikes?.stems[wordStem(units, vowelIds).join(',')] ?? [];
  const seeded = (units: number[]): number[] => {
    const swap = stemsOf(units)[0];
    if (swap === undefined) throw new HarnessSetupError('A seeded swap needs a word with a look-alike (build-lookalikes)');
    const ending = vowelIds.has(units[units.length - 1] ?? -1) ? units.slice(-1) : [];
    return [...swap, ...ending];
  };
  const hamzatWasl = new Map<string, boolean>();
  const uthmani = new Map<string, string>();
  for (const surah of text.surahs) {
    for (const ayah of surah.ayahs) {
      for (const word of ayah.words) {
        hamzatWasl.set(word.key, word.startsWithHamzatWasl);
        uthmani.set(word.key, word.textUthmani);
      }
    }
  }
  return {
    ayah: (key): ReferenceAyahInput | undefined => {
      const ayah = reference.ayahs[key];
      if (ayah === undefined) return undefined;
      return { ...ayah, words: ayah.words.map((word) => (swapped.has(word.wordKey) ? { ...word, units: seeded(word.units) } : word)) };
    },
    startsWithHamzatWasl: (wordKey) => hamzatWasl.get(wordKey) ?? false,
    wordText: (wordKey) => uthmani.get(wordKey),
    lookalikeStems: (units) => stemsOf(units),
  };
}

// Several ranges separated by commas ("109,112-114"), each as parseOneRange reads it
function parseRange(range: string, text: QuranText): RecitationRange[] {
  return range.split(',').flatMap((part) => parseOneRange(part.trim(), text));
}

// "105-114" (whole surahs), "112" or "2:1-2:5" (one surah's ayahs) as recitation ranges
function parseOneRange(range: string, text: QuranText): RecitationRange[] {
  const ayahRange = /^(\d+):(\d+)-(?:(\d+):)?(\d+)$/.exec(range);
  if (ayahRange !== null) {
    return [{ surah: Number(ayahRange[1]), fromAyah: Number(ayahRange[2]), toAyah: Number(ayahRange[4]) }];
  }
  const surahRange = /^(\d+)(?:-(\d+))?$/.exec(range);
  if (surahRange === null) throw new HarnessSetupError(`--range must look like 112, 105-114 or 2:1-2:5 (got "${range}")`);
  const first = Number(surahRange[1]);
  const last = Number(surahRange[2] ?? surahRange[1]);
  const ranges: RecitationRange[] = [];
  for (let surah = first; surah <= last; surah++) {
    const ayahCount = text.surahs[surah - 1]?.ayahs.length ?? 0;
    ranges.push({ surah, fromAyah: 1, toAyah: ayahCount });
  }
  return ranges;
}

// A saved take from out/runs/<name>.json and its heads folder
function loadRun(runName: string): SavedRun {
  const name = path.basename(runName, '.json');
  const runPath = path.join(OUTPUT_DIR, 'runs', `${name}.json`);
  const record = asRecord(readJson(runPath, `pnpm transcribe <file.wav> --save-heads`));
  const tokens = asArray(record?.['tokens']).map(readToken);
  const chunkRecords = asArray(record?.['chunkSettleRecords']).map((entry) => {
    const chunk = asRecord(entry);
    return { endMs: asNumber(chunk?.['endMs']) ?? 0, settled: asNumber(chunk?.['settled']) ?? 0, isFinal: chunk?.['isFinal'] === true };
  });
  return { name, durationMs: asNumber(record?.['durationMs']) ?? 0, context: asString(record?.['context']) ?? null, tokens, chunkRecords, heads: loadHeads(path.join(OUTPUT_DIR, 'runs', `${name}.heads`)) };
}

// The session option for the read-along scoring the evaluation asked for (none: the engine's default)
function scoringOf(options: EvaluateOptions): { scoring?: 'instant' | 'settled' } {
  return options.scoring === undefined ? {} : { scoring: options.scoring };
}

// Each word's verdict, the worst of its parts
function worstVerdicts(results: readonly { wordKey: string; verdict: string }[]): Record<string, string> {
  const rank: Record<string, number> = { clean: 0, unclear: 1, amber: 2, red: 3 };
  const verdicts: Record<string, string> = {};
  for (const result of results) {
    const current = verdicts[result.wordKey];
    if (current === undefined || (rank[result.verdict] ?? 0) > (rank[current] ?? 0)) verdicts[result.wordKey] = result.verdict;
  }
  return verdicts;
}

// The session option naming the take's own model context, so that context's calibration scores it
function contextOf(run: SavedRun): { context?: string } {
  return run.context === null ? {} : { context: run.context };
}

// One decoded token from the saved JSON
function readToken(entry: unknown): SdkToken {
  const token = asRecord(entry);
  return {
    id: asNumber(token?.['id']) ?? 0,
    firstMs: asNumber(token?.['firstMs']) ?? 0,
    peakMs: asNumber(token?.['peakMs']) ?? 0,
    lastMs: asNumber(token?.['lastMs']) ?? 0,
    confidence: asNumber(token?.['confidence']) ?? 0,
  };
}

// The three heads the engine reads, from the raw float32 files transcribe --save-heads wrote
function loadHeads(folder: string): TakeHeads {
  const index = asArray(readJson(path.join(folder, 'index.json'), 'pnpm transcribe <file.wav> --save-heads'));
  const head = (name: string): CtcHead | null => {
    const entry = index.map(asRecord).find((candidate) => candidate?.['name'] === name);
    if (entry === undefined || entry === null) return null;
    const bytes = fs.readFileSync(path.join(folder, asString(entry['file']) ?? ''));
    const values = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    return { frameMs: asNumber(entry['frameMs']) ?? 40, frames: asNumber(entry['frames']) ?? 0, classes: asNumber(entry['classes']) ?? 0, values };
  };
  const logProbs = head('log_probs');
  const inter1 = head('inter1_log_probs');
  if (logProbs === null || inter1 === null) throw new HarnessSetupError(`${folder} lacks log_probs or inter1_log_probs; rerun transcribe with --save-heads`);
  return { logProbs, inter1, timing: head('timing_log_probs') };
}

// The chunks as the engine sees them live: each chunk passes the tokens that became settled in it
function settledChunks(run: SavedRun): SettledChunk[] {
  let alreadySettled = 0;
  return run.chunkRecords.map((record) => {
    const settledUpTo = record.isFinal ? run.tokens.length : Math.min(run.tokens.length, record.settled);
    const settledTokens = run.tokens.slice(alreadySettled, settledUpTo);
    alreadySettled = Math.max(alreadySettled, settledUpTo);
    // The tentative tail: tokens already heard by this chunk's end but not settled (the final tokens stand in for it)
    const tail = run.tokens.slice(settledUpTo).filter((token) => token.firstMs < record.endMs);
    const tentative = tail.length === 0 ? {} : { tentativeUntilMs: Math.max(...tail.map((token) => token.lastMs)) };
    return { endMs: record.endMs, settledTokens, isFinal: record.isFinal, ...tentative };
  });
}

// The added-word marks still standing at the end, as the app shows them: an `addedCleared` takes away the marks after its word
function standingAdded(events: WordEvent[]): string[] {
  const standing: string[] = [];
  for (const event of events) {
    if (event.type === 'added') standing.push(`after ${event.afterWordKey}`);
    if (event.type === 'addedCleared') removeAll(standing, `after ${event.afterWordKey}`);
  }
  return standing;
}

// Words shown as a different word said (differentSaid) and never said right afterwards: red marks the learner keeps
function standingDifferent(events: WordEvent[]): string[] {
  const standing = new Set<string>();
  for (const event of events) {
    if (event.type === 'differentSaid') standing.add(event.wordKey);
    if (event.type === 'revealed' && event.corrected) standing.delete(event.wordKey);
    if (event.type === 'wrong') standing.delete(event.wordKey);
  }
  return [...standing];
}

// Removes every copy of a value from a list, in place
function removeAll(list: string[], value: string): void {
  for (let position = list.length - 1; position >= 0; position--) {
    if (list[position] === value) list.splice(position, 1);
  }
}

// Tracker outcomes: what was revealed, and every word-level red mark
function summarizeTracker(events: WordEvent[], wordsInRange: number): Record<string, number | string[]> {
  const count = (type: WordEvent['type']) => events.filter((event) => event.type === type).length;
  const keys = (type: WordEvent['type']) => events.filter((event) => event.type === type).map((event) => ('wordKey' in event ? event.wordKey : 'ayahKey' in event ? event.ayahKey : JSON.stringify(event)));
  return {
    wordsInRange,
    revealed: count('revealed'),
    skipped: keys('skipped'),
    wrong: [...keys('wrong'), ...standingDifferent(events)],
    added: standingAdded(events),
    ayahSkipped: count('ayahSkipped'),
    restarts: keys('restart'),
    prefixSkipped: keys('prefixSkipped'),
    sessionComplete: count('sessionComplete'),
  };
}

// Scoring outcomes for one strictness: verdict counts, red per 100 words, and each red and amber word
function summarizeScoring(strictness: Strictness, session: RecitationSession, calibration: Calibration, context: string, text: QuranText, vocabulary: Vocabulary): StrictnessReport {
  const results = [...session.results.values()];
  const red = results.filter((result) => result.verdict === 'red');
  const amber = results.filter((result) => result.verdict === 'amber');
  const siteOnlyRed = results.filter((result) => result.findings.some((finding) => colourOf({ calibration, context, strictness }, finding.siteClass) === 'red')).length;
  const textOf = wordTexts(text);
  const describe = (result: WordResult): ReportedWord => ({
    wordKey: result.wordKey,
    part: result.part,
    text: textOf(result.wordKey),
    verdict: result.verdict,
    wordScore: round(result.wordScore),
    findings: [
      ...(result.shown.length > 0 ? result.shown : result.findings.slice(0, 2)).map((finding) => `${finding.siteClass} unit ${finding.unitIndex + 1}: ${vocabulary.names[finding.expected]}→${finding.alternative < 0 ? '∅' : vocabulary.names[finding.alternative]} (llr ${round(finding.llr)})`),
      ...(result.lookalike === null ? [] : [`look-alike ${result.lookalike.units.map((unit) => vocabulary.names[unit]).join(' ')} (llr ${round(result.lookalike.llr)})`]),
    ],
  });
  return {
    strictness,
    scoredWords: results.length,
    red: red.length,
    amber: amber.length,
    unclear: results.filter((result) => result.verdict === 'unclear').length,
    redPer100Words: round((100 * red.length) / Math.max(1, results.length)),
    siteOnlyRed,
    redWords: red.map(describe),
    amberWords: amber.map(describe),
    unclearWords: results.filter((result) => result.verdict === 'unclear').map(describe),
  };
}

// A word's Uthmani text by key; Bismillah pseudo-keys (s:0:w) read 1:1, the isti'ādha has none
function wordTexts(text: QuranText): (wordKey: string) => string {
  const byKey = new Map<string, string>();
  for (const surah of text.surahs) {
    for (const ayah of surah.ayahs) {
      for (const word of ayah.words) byKey.set(word.key, word.textUthmani);
    }
  }
  return (wordKey) => {
    const [surah, ayah, word] = wordKey.split(':');
    if (ayah === '0' && surah !== '0') return byKey.get(`1:1:${word}`) ?? '';
    return byKey.get(wordKey) ?? '';
  };
}

// Prints the report in the console
function printSummary(run: SavedRun, range: string, tracker: Record<string, number | string[]>, reports: StrictnessReport[], paceSummary: string): void {
  const list = (value: number | string[] | undefined) => (Array.isArray(value) ? (value.length === 0 ? '0' : `${value.length} (${value.join(', ')})`) : String(value));
  console.log(`\n${run.name}: ${(run.durationMs / 1000).toFixed(1)} s · range ${range}`);
  console.log(`Tracker: ${tracker['wordsInRange']} words in range · revealed ${tracker['revealed']} · skipped ${list(tracker['skipped'])} · wrong ${list(tracker['wrong'])} · added ${list(tracker['added'])}`);
  console.log(`         restarts ${list(tracker['restarts'])} · Bismillah not heard ${list(tracker['prefixSkipped'])} · session complete ${tracker['sessionComplete']}`);
  for (const report of reports) {
    console.log(`\n${report.strictness}: ${report.scoredWords} words scored · red ${report.red} (${report.redPer100Words} per 100 words) · amber ${report.amber} · unclear ${report.unclear} · red by site thresholds alone ${report.siteOnlyRed}`);
    for (const word of report.redWords) console.log(`   red   ${word.wordKey}${word.part > 1 ? `/${word.part}` : ''} ${word.text}  score ${word.wordScore} · ${word.findings.join('; ')}`);
  }
  const standard = reports.find((report) => report.strictness === 'standard');
  console.log(`\nPace: ${paceSummary}`);
  if (standard !== undefined) {
    const passes = standard.redPer100Words <= TARGET_RED_PER_100_WORDS;
    console.log(`Check 0.8 (Standard, ≤ ${TARGET_RED_PER_100_WORDS} red per 100 words on correct recitation): ${standard.redPer100Words} → ${passes ? 'PASS' : 'FAIL'}`);
  }
}

// The app scores each run as soon as the next word is committed (scoreSettledRuns), not at the end of the take.
// Replays the take that way at Standard: the verdicts, how late each mark came, and the engine's time per chunk; with
// --trace, each traced word's events as the app would show them (a repeat of a marked word is scored again here)
function liveScoringCheck(vocabulary: Vocabulary, calibration: Calibration, ayahs: SessionAyahInput[], chunks: SettledChunk[], run: SavedRun, endOfTake: StrictnessReport | undefined, trace: string[] | undefined, choices: { scoring?: 'instant' | 'settled'; tempo: Tempo }): LiveCheck {
  const session = new RecitationSession({ vocabulary, calibration, strictness: 'standard', tempo: choices.tempo, ayahs, ...contextOf(run), ...(choices.scoring === undefined ? {} : { scoring: choices.scoring }) });
  session.startTake(0, run.heads);
  let scoredLive = 0;
  const allEvents: WordEvent[] = [];
  // How long after a word was revealed its mark (verdict) arrived, in seconds and in words recited since
  const revealedAtMs = new Map<number, number>();
  let furthestRevealed = -1;
  const delaysMs: number[] = [];
  const delaysWords: number[] = [];
  // The engine's own time for each chunk, as the app spends it on the JavaScript thread
  const engineMsPerChunk: number[] = [];
  const trackerMsPerChunk: number[] = [];
  let longestStepMs = 0;
  for (const chunk of chunks) {
    const started = performance.now();
    const pushedEvents = session.pushChunk(chunk);
    const tracked = performance.now();
    // As the app does it: one scoring piece with the chunk, then one piece per task until none is left
    const scoredEvents = session.scoreSettledRuns(run.heads, LIVE_PIECES_PER_STEP);
    longestStepMs = Math.max(longestStepMs, performance.now() - started);
    while (session.hasPendingScoring()) {
      const stepStarted = performance.now();
      scoredEvents.push(...session.scoreSettledRuns(run.heads, LIVE_PIECES_PER_STEP));
      longestStepMs = Math.max(longestStepMs, performance.now() - stepStarted);
    }
    engineMsPerChunk.push(performance.now() - started);
    trackerMsPerChunk.push(tracked - started);
    allEvents.push(...pushedEvents, ...scoredEvents);
    for (const event of pushedEvents) {
      if (event.type !== 'revealed' || revealedAtMs.has(event.index)) continue;
      revealedAtMs.set(event.index, event.atMs);
      furthestRevealed = Math.max(furthestRevealed, event.index);
    }
    for (const event of scoredEvents) {
      if (event.type !== 'scored') continue;
      scoredLive++;
      delaysMs.push(event.atMs - (revealedAtMs.get(event.index) ?? event.atMs));
      delaysWords.push(furthestRevealed - event.index);
    }
  }
  allEvents.push(...session.finishTake(run.heads));
  printTrace('standard, live as the app scores', allEvents, trace, vocabulary);
  const results = [...session.results.values()];
  const liveRed = results.filter((result) => result.verdict === 'red').map((result) => result.wordKey);
  const endRed = endOfTake?.redWords.map((word) => word.wordKey) ?? [];
  return { scoredLive, totalWords: results.length, liveRed, liveVerdicts: worstVerdicts(results), endRed, delaysMs, delaysWords, speed: engineSpeed(engineMsPerChunk, trackerMsPerChunk, chunkIntervalMs(chunks), longestStepMs) };
}

// Replays the take chunk by chunk in the hifz gate, as the app will with the words hidden, and counts the tries
function gateReplay(level: HifzLevel, vocabulary: Vocabulary, calibration: Calibration, ayahs: SessionAyahInput[], chunks: SettledChunk[], run: SavedRun, trace: string[] | undefined, tempo: Tempo): GateReport {
  const strictness: Strictness = level === 'easy' ? 'lenient' : level === 'normal' ? 'standard' : 'strict';
  const session = new RecitationSession({ vocabulary, calibration, strictness, tempo, ayahs, gate: { level }, ...contextOf(run) });
  session.startTake(0, run.heads);
  const events = chunks.flatMap((chunk) => [...session.pushChunk(chunk), ...session.scoreSettledRuns(run.heads)]);
  events.push(...session.finishTake(run.heads));
  printTrace(`hifz gate (${level})`, events, trace, vocabulary);
  const report: GateReport = { level, passed: 0, failed: [], shown: [], luqmas: [], needsPractice: false };
  for (const event of events) {
    if (event.type === 'gateTry' && event.verdict === 'pass') report.passed++;
    if (event.type === 'gateTry' && event.verdict === 'fail') report.failed.push(`${event.wordKey} ${event.reason ?? ''}`);
    if (event.type === 'gateShown') report.shown.push(event.wordKey);
    if (event.type === 'luqma') report.luqmas.push(event.wordKeys.join(' '));
    if (event.type === 'needsPractice') report.needsPractice = true;
  }
  return report;
}

// Prints every event of the traced words: what was scored (verdict, word score, findings, the word heard instead) and
// each gate try
function printTrace(label: string, events: WordEvent[], trace: string[] | undefined, vocabulary: Vocabulary): void {
  if (trace === undefined || trace.length === 0) return;
  for (const event of events) {
    if (!('wordKey' in event) || !trace.includes(event.wordKey)) continue;
    const name = (id: number) => (id < 0 ? '∅' : (vocabulary.names[id] ?? String(id)));
    const findings = event.type === 'scored' ? event.shown.map((finding) => `${finding.siteClass} unit ${finding.unitIndex + 1}: ${name(finding.expected)}→${name(finding.alternative)} (llr ${round(finding.llr)})`).join('; ') : '';
    const instead = event.type === 'scored' && event.heardInstead !== undefined ? ` · heard instead ${event.heardInstead.map(name).join(' ')}` : '';
    const detail = event.type === 'scored' ? ` ${event.verdict} score ${round(event.wordScore)}${event.corrected === true ? ' (corrected)' : ''} · ${findings}${instead}` : event.type === 'gateTry' ? ` try ${event.tryNumber} ${event.verdict}${event.reason === undefined ? '' : ` (${event.reason})`}` : '';
    console.log(`  trace [${label}] ${(event.atMs / 1000).toFixed(2)} s ${event.type} ${event.wordKey}${detail}`);
  }
}

// Prints the sounds the Tracker gave each traced word (its newest saying), with their times
function printTracedSounds(session: RecitationSession, trace: string[] | undefined, vocabulary: Vocabulary): void {
  for (const word of session.tracker.words) {
    if (trace === undefined || !trace.includes(word.wordKey)) continue;
    const sounds = word.heard.map((token) => `${vocabulary.names[token.id] ?? token.id}@${(token.takeFirstMs / 1000).toFixed(2)}`).join(' ');
    console.log(`  trace [standard, sounds] ${word.wordKey} attempt ${word.attempt}${word.retaken ? ' (said again)' : ''}: ${sounds}`);
    // Every finding the Scorer made for the word, shown or not, strongest first: the model's whole evidence
    const result = [...session.results.values()].find((entry) => entry.wordKey === word.wordKey);
    const findings = [...(result?.findings ?? [])].sort((one, other) => other.llr - one.llr).map((finding) => `${finding.siteClass} unit ${finding.unitIndex + 1}: ${vocabulary.names[finding.expected] ?? '∅'}→${finding.alternative < 0 ? '∅' : vocabulary.names[finding.alternative]} (llr ${round(finding.llr)})`);
    console.log(`  trace [standard, findings] ${word.wordKey} units ${word.units.map((unit) => vocabulary.names[unit]).join(' ')} · word score ${round(result?.wordScore ?? -Infinity)} · ${findings.join('; ') || 'none'}`);
  }
}

// VOWEL_EVIDENCE=1 (an experiment): how many words reach each strength of their best vowel or letter finding, to see
// where a slip stands out from the model's noise on correct recitation
function printVowelEvidence(runName: string, session: RecitationSession): void {
  const steps = [2, 3, 4, 5, 6, 7];
  const best = (classes: string[]) => [...session.results.values()].map((result) => Math.max(-Infinity, ...result.findings.filter((finding) => classes.includes(finding.siteClass)).map((finding) => finding.llr)));
  const vowel = best(['vowel_sub', 'vowel_del', 'vowel_ins']);
  const letter = best(['cons_sub', 'cons_del']);
  const row = (values: number[]) => steps.map((step) => `≥${step}: ${values.filter((value) => value >= step).length}`).join('  ');
  console.log(`  EVIDENCE ${runName} words ${vowel.length} · vowel ${row(vowel)} · letter ${row(letter)}`);
}

// WITNESS=1 (an experiment, not the app's rule yet): the words not red where a slip passes Quran Lab's strict site
// threshold AND the model's own transcription shows the same change at the same sound: a second witness
function printWitnessed(runName: string, session: RecitationSession, calibration: Calibration, context: string, vocabulary: Vocabulary): void {
  for (const result of session.results.values()) {
    if (result.verdict === 'red') continue;
    const word = session.tracker.words.find((entry) => entry.wordKey === result.wordKey && entry.part === result.part);
    if (word === undefined || word.heard.length === 0) continue;
    const edits = decodedEdits(word.heard.map((token) => token.id), word.units, vocabulary);
    if (process.env['WITNESS_DEBUG'] === result.wordKey) console.log('DEBUG', result.wordKey, 'units', word.units.map((unit) => vocabulary.names[unit]).join(' '), 'heard', word.heard.map((token) => vocabulary.names[token.id]).join(' '), 'edits', edits.join(','), 'findings', result.findings.map((finding) => `${finding.siteClass}@${finding.unitIndex}:${vocabulary.names[finding.alternative] ?? '∅'}:${round(finding.llr)}`).join(' '));
    for (const finding of result.findings) {
      if (colourOf({ calibration, context, strictness: 'standard' }, finding.siteClass) !== 'red') continue;
      if (finding.llr <= calibration.siteThreshold(context, finding.siteClass, 'strict')) continue;
      const edit = edits[finding.unitIndex];
      const agrees = finding.alternative < 0 ? edit === 'del' : edit !== undefined && edit !== 'del' && edit !== 'match' && sameSound(vocabulary.names[finding.alternative] ?? '', edit);
      if (!agrees) continue;
      console.log(`  WITNESS ${runName} ${result.wordKey}/${result.part} ${result.verdict} · ${finding.siteClass} unit ${finding.unitIndex + 1}: ${vocabulary.names[finding.expected]}→${finding.alternative < 0 ? '∅' : vocabulary.names[finding.alternative]} (llr ${round(finding.llr)}, word ${round(result.wordScore)}) · heard ${word.heard.map((token) => vocabulary.names[token.id]).join(' ')}`);
    }
  }
}

// What the decoding did at each expected unit, by edit distance: 'match', 'del', or the name of the sound heard instead
function decodedEdits(heard: number[], expected: number[], vocabulary: Vocabulary): string[] {
  const rows = expected.length + 1;
  const columns = heard.length + 1;
  const cost: number[][] = Array.from({ length: rows }, (_row, i) => Array.from({ length: columns }, (_cell, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < columns; j++) {
      const same = sameSound(vocabulary.names[heard[j - 1] ?? -1] ?? '', vocabulary.names[expected[i - 1] ?? -1] ?? '') ? 0 : 1;
      cost[i]![j] = Math.min(cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1, cost[i - 1]![j - 1]! + same);
    }
  }
  const edits: string[] = new Array(expected.length).fill('del');
  let i = expected.length;
  let j = heard.length;
  while (i > 0 && j > 0) {
    const name = vocabulary.names[heard[j - 1] ?? -1] ?? '';
    const same = sameSound(name, vocabulary.names[expected[i - 1] ?? -1] ?? '');
    if (cost[i]![j] === cost[i - 1]![j - 1]! + (same ? 0 : 1)) {
      edits[i - 1] = same ? 'match' : name;
      i--;
      j--;
    } else if (cost[i]![j] === cost[i - 1]![j]! + 1) {
      edits[i - 1] = 'del';
      i--;
    } else {
      j--;
    }
  }
  return edits;
}

// Two sound names that count as the same vowel quality for the second witness: a vowel and its long form (a, aa),
// and a long vowel written as its letter (ي for ii, و for uu, ا for aa)
function sameSound(one: string, other: string): boolean {
  return one === other || (VOWEL_QUALITY[one] !== undefined && VOWEL_QUALITY[one] === VOWEL_QUALITY[other]);
}

const VOWEL_QUALITY: Record<string, string> = { a: 'a', aa: 'a', 'ا': 'a', i: 'i', ii: 'i', 'ي': 'i', u: 'u', uu: 'u', 'و': 'u' };

// Prints the gate replay
function printGateReport(gate: GateReport): void {
  console.log(`\nHifz gate (${gate.level}): ${gate.passed} tries passed · failed ${gate.failed.length}${gate.failed.length > 0 ? ` (${gate.failed.join(', ')})` : ''} · shown ${gate.shown.length} · luqma ${gate.luqmas.length}${gate.needsPractice ? ' · ended: needs practice' : ''}`);
}

// Prints the live replay: verdicts compared with end-of-take scoring, mark delays, and the engine's speed
function printLiveCheck(live: LiveCheck): void {
  const same = live.liveRed.length === live.endRed.length && live.liveRed.every((key, index) => key === live.endRed[index]);
  console.log(`Live scoring (as the app does it): ${live.scoredLive} of ${live.totalWords} words scored while reciting · red ${live.liveRed.length} (${live.liveRed.join(', ') || 'none'}) · ${same ? 'same verdicts as end-of-take scoring' : `DIFFERS from end-of-take (${live.endRed.join(', ') || 'none'})`}`);
  console.log(`Mark delay while reciting: mean ${(average(live.delaysMs) / 1000).toFixed(1)} s (${average(live.delaysWords).toFixed(1)} words) · longest ${(Math.max(0, ...live.delaysMs) / 1000).toFixed(1)} s (${Math.max(0, ...live.delaysWords)} words)`);
  const speed = live.speed;
  console.log(`Engine time per chunk (Node; the phone is slower): mean ${speed.meanMs.toFixed(1)} ms · p95 ${speed.p95Ms.toFixed(1)} ms · longest ${speed.longestMs.toFixed(0)} ms · longest fall-behind ${(speed.backlogMs / 1000).toFixed(2)} s with a chunk every ${speed.intervalMs} ms · p95 Tracker ${speed.trackerP95Ms.toFixed(1)} ms, scoring ${speed.scoringP95Ms.toFixed(1)} ms · longest single task ${speed.longestStepMs.toFixed(0)} ms`);
  console.log(`Speed check (p95 ≤ ${ENGINE_BUDGET_MS_PER_CHUNK} ms, never behind): ${speed.passes ? 'PASS' : 'FAIL'}`);
}

// The engine's speed from its time per chunk: mean, p95, longest, and how far it fell behind the audio
function engineSpeed(engineMsPerChunk: number[], trackerMsPerChunk: number[], intervalMs: number, longestStepMs: number): EngineSpeed {
  const sorted = [...engineMsPerChunk].sort((first, second) => first - second);
  const p95Ms = percentile95(engineMsPerChunk);
  const backlogMs = longestBacklogMs(engineMsPerChunk, intervalMs);
  return {
    meanMs: average(engineMsPerChunk),
    p95Ms,
    longestMs: sorted[sorted.length - 1] ?? 0,
    backlogMs,
    intervalMs,
    trackerP95Ms: percentile95(trackerMsPerChunk),
    scoringP95Ms: percentile95(engineMsPerChunk.map((spentMs, index) => spentMs - (trackerMsPerChunk[index] ?? 0))),
    longestStepMs,
    passes: p95Ms <= ENGINE_BUDGET_MS_PER_CHUNK && backlogMs === 0,
  };
}

// The 95th percentile of some times (0 for none)
function percentile95(values: number[]): number {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
}

// The usual time between chunks (the median gap), which is how often the app hands the engine a chunk
function chunkIntervalMs(chunks: SettledChunk[]): number {
  const gaps = chunks.slice(1).map((chunk, index) => chunk.endMs - (chunks[index]?.endMs ?? 0)).filter((gap) => gap > 0);
  const sorted = gaps.sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)] ?? 320;
}

// The longest time the engine is behind the audio when a chunk arrives every intervalMs: the freeze a learner sees
function longestBacklogMs(engineMsPerChunk: number[], intervalMs: number): number {
  let backlogMs = 0;
  let longestMs = 0;
  for (const spentMs of engineMsPerChunk) {
    backlogMs = Math.max(0, backlogMs + spentMs - intervalMs);
    longestMs = Math.max(longestMs, backlogMs);
  }
  return longestMs;
}

// The mean of some numbers (0 for none)
function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Reads JSON, naming the command that writes the file when it is missing
function readJson(filePath: string, writtenBy: string): unknown {
  if (!fs.existsSync(filePath)) throw new HarnessSetupError(`Missing ${filePath}. Run: ${writtenBy}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// Two decimals
function round(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : value;
}
