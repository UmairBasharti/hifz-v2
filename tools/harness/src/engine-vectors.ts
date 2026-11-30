// Quran Lab's engine vectors (sdk.quranlab.ai/docs/engine, MASTER_PLAN #67): what their documented feedback engine gives
// on each model's sample clips, to a thousandth of a nat. One file per calibration, named by the sha256 of
// calibration.json's text. Our Scorer must give the same LLR on each head, the same fused value and every site and word
// flag exactly, the same timing spans frame for frame and the same madd and qalqalah readings (#70). A case whose heads
// are not in the file (the contexts other than the default) cannot be replayed and is counted apart. Gemination is not
// compared: the calibration keeps it off
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { prepareCtcFrames, prepareHeads, readCalibration, readMadd, readQalqalah, wordChainSpans, wordSites } from '@hifzai/engine';
import type { Calibration, ChainSpan, CtcHead, ScoredWordSpan, ScoringHeads, SiteEvidence, Vocabulary } from '@hifzai/engine';
import { OUTPUT_DIR } from './files.ts';

export const VECTORS_FORMAT = 'quranlab.engine-vectors/1';
export const VECTORS_INDEX_URL = 'https://sdk.quranlab.ai/engine-vectors/index.json';
export const VECTORS_DIR = path.join(OUTPUT_DIR, 'engine-vectors');

// The parts of a vectors file this check reads (the file has more: madd, qalqalah, gemination, spans)
interface VectorHead {
  frames: number;
  classes: number;
  float32le_base64: string;
}

interface VectorSiteClass {
  alternative: number[];
  label: string;
  llr_log_probs: number | null;
  llr_inter1: number | null;
  fused: number | null;
}

interface VectorSite {
  i: number;
  classes: Record<string, VectorSiteClass>;
  flagged: Record<string, { classes: string[] }>;
}

interface VectorWord {
  word: number;
  fused: number | null;
  flagged: Record<string, boolean>;
}

interface VectorMaddItem {
  i: number;
  class: string;
  scoring: number[];
  aared_at_stop: boolean;
  ratio: number | null;
  count: Record<string, number | null>;
  flagged: Record<string, boolean>;
}

interface VectorCase {
  id: string;
  context: string;
  kind: string;
  calibration_changes: Record<string, unknown>;
  opt_in: string[];
  path: number[];
  path_word: number[];
  sites: VectorSite[];
  words: VectorWord[];
  input: { lengthening: { unit: number; class: string; scoring: number[] }[] };
  spans: number[][];
  madd: { short_vowel_median_frames: number | null; items: VectorMaddItem[] } | null;
  qalqalah: { i: number; p_burst: number | null; flagged: Record<string, boolean> }[] | null;
  heads?: Record<string, VectorHead>;
  heads_from?: string | null;
}

export interface VectorsFile {
  format: string;
  model: { id: string; version: string; calibration_sha256: string };
  tolerance: { llr: number; ratio: number; probability: number };
  presets: { sites: string[]; word: string[]; lengthening: string[] };
  calibration: string;
  cases: VectorCase[];
}

// What the check found
export interface VectorsReport {
  casesRun: number;
  casesWithoutHeads: number;
  valuesCompared: number;
  largestDifference: number;
  // Which value differs most, and the two values
  largestAt: string;
  mismatches: string[];
}

// The sha256 of a calibration's text: the name of its vectors file
export function calibrationSha256(calibrationText: string): string {
  return crypto.createHash('sha256').update(calibrationText, 'utf8').digest('hex');
}

// Where the vectors for a calibration are kept once downloaded
export function vectorsPathFor(calibrationText: string): string {
  return path.join(VECTORS_DIR, `${calibrationSha256(calibrationText)}.json`);
}

// Reads a downloaded vectors file, checking its format so a future, different file fails loudly instead of misreading
export function readVectors(filePath: string): VectorsFile {
  const vectors = JSON.parse(fs.readFileSync(filePath, 'utf8')) as VectorsFile;
  if (vectors.format !== VECTORS_FORMAT) {
    throw new Error(`Unsupported engine vectors format "${String(vectors.format)}" in ${filePath}; this check reads ${VECTORS_FORMAT}`);
  }
  return vectors;
}

// Replays every case that carries heads through our Scorer and lists every value or flag that differs
export function checkVectors(vectors: VectorsFile, vocabulary: Vocabulary): VectorsReport {
  const report: VectorsReport = { casesRun: 0, casesWithoutHeads: 0, valuesCompared: 0, largestDifference: 0, largestAt: '', mismatches: [] };
  const casesById = new Map(vectors.cases.map((vectorCase) => [vectorCase.id, vectorCase]));
  for (const vectorCase of vectors.cases) {
    const heads = headsOf(vectorCase, casesById);
    if (heads === null) {
      report.casesWithoutHeads++;
      continue;
    }
    report.casesRun++;
    checkCase(vectors, vectorCase, heads, vocabulary, report);
  }
  return report;
}

// A case's heads: its own, or those of the case it names (a mutated case reuses its clean clip's heads)
function headsOf(vectorCase: VectorCase, casesById: Map<string, VectorCase>): Record<string, VectorHead> | null {
  if (vectorCase.heads !== undefined) return vectorCase.heads;
  const source = vectorCase.heads_from == null ? undefined : casesById.get(vectorCase.heads_from);
  return source === undefined ? null : headsOf(source, casesById);
}

// One case: every site's LLRs and flags, and every word's score and flags
function checkCase(vectors: VectorsFile, vectorCase: VectorCase, heads: Record<string, VectorHead>, vocabulary: Vocabulary, report: VectorsReport): void {
  const calibration = calibrationOf(vectors, vectorCase);
  const scoring = scoringHeadsOf(heads, vectorCase.path, vocabulary);
  if (scoring === null) {
    report.mismatches.push(`${vectorCase.id}: the expected sequence could not be scored on these heads`);
    return;
  }
  const spans = wordSpans(vectorCase.path_word);
  const input = { vocabulary, calibration, context: vectorCase.context, sitePreset: '', logProbs: scoring.main.frames, inter1: scoring.inter.frames, sequence: vectorCase.path, words: spans };
  const ours = new Map<string, SiteEvidence>();
  const wordScores = spans.map((span) => {
    const sites = wordSites(input, scoring, span);
    sites.forEach((site) => ours.set(`${span.start + site.edit.unitIndex}:${site.edit.siteClass}`, site));
    return Math.max(-Infinity, ...sites.map((site) => site.fused));
  });
  for (const site of vectorCase.sites) {
    checkSite(vectors, vectorCase, calibration, site, ours, report);
  }
  for (const word of vectorCase.words) {
    checkWord(vectors, vectorCase, calibration, word, wordScores[word.word] ?? -Infinity, report);
  }
  checkTiming(vectors, vectorCase, calibration, heads, vocabulary, report);
}

// The word-chain spans on timing_log_probs, frame for frame, then the madd readings at every lengthening preset
function checkTiming(vectors: VectorsFile, vectorCase: VectorCase, calibration: Calibration, heads: Record<string, VectorHead>, vocabulary: Vocabulary, report: VectorsReport): void {
  const timing = heads['timing_log_probs'];
  const madd = calibration.madd(vectorCase.context);
  if (timing === undefined) return;
  const spans = wordChainSpans(prepareCtcFrames(decodeHead(timing), 0, timing.frames, vocabulary.blank, vocabulary.wordBar), vectorCase.path, vectorCase.path_word);
  const ourSpans = (spans ?? []).map((span, index) => [index, span.start, span.end]);
  if (JSON.stringify(ourSpans) !== JSON.stringify(vectorCase.spans)) report.mismatches.push(`${vectorCase.id}: timing spans differ`);
  if (spans === null) return;
  checkQalqalah(vectors, vectorCase, calibration, heads, vocabulary, spans, report);
  if (madd === null || vectorCase.madd === null) return;
  for (const preset of vectors.presets.lengthening) {
    const lengthening = vectorCase.input.lengthening.map((entry) => ({ unit: entry.unit, maddClass: entry.class, scoring: entry.scoring }));
    const reading = readMadd({ vocabulary, madd, preset, path: vectorCase.path, pathWords: vectorCase.path_word, spans, lengthening, readWithStop: true });
    compareValue(vectors, report, `${vectorCase.id} short-vowel median`, reading.shortVowelMedian ?? NaN, vectorCase.madd.short_vowel_median_frames, vectors.tolerance.ratio);
    checkMaddItems(vectors, vectorCase, preset, vectorCase.madd.items, reading.items, report);
  }
}

// Each qalqalah site: the same sites, P(burst) within the vectors' probability tolerance, and the flag at each preset
// (experimental: only when the case chose it)
function checkQalqalah(vectors: VectorsFile, vectorCase: VectorCase, calibration: Calibration, heads: Record<string, VectorHead>, vocabulary: Vocabulary, spans: ChainSpan[], report: VectorsReport): void {
  const attr = heads['attr_qalqalah'];
  const qalqalah = calibration.qalqalah(vectorCase.context);
  if (attr === undefined || qalqalah === null || vectorCase.qalqalah === null) return;
  const chosen = vectorCase.opt_in.includes('qalqalah');
  for (const preset of vectors.presets.lengthening) {
    const ours = readQalqalah({ vocabulary, qalqalah, preset, path: vectorCase.path, spans, attr: decodeHead(attr), chosen });
    const theirSites = vectorCase.qalqalah.map((site) => site.i).join(',');
    const ourSites = ours.map((site) => site.unit).join(',');
    if (theirSites !== ourSites) {
      report.mismatches.push(`${vectorCase.id} qalqalah sites: they read [${theirSites}], we read [${ourSites}]`);
      return;
    }
    vectorCase.qalqalah.forEach((site, index) => {
      const mine = ours[index];
      if (mine === undefined) return;
      compareValue(vectors, report, `${vectorCase.id} qalqalah ${site.i} P(burst)`, mine.pBurst ?? NaN, site.p_burst, vectors.tolerance.probability);
      if ((site.flagged[preset] ?? false) !== mine.flagged) report.mismatches.push(`${vectorCase.id} qalqalah ${site.i} at ${preset}: they ${site.flagged[preset] ? 'flag' : 'do not flag'} it, we ${mine.flagged ? 'do' : 'do not'}`);
    });
  }
}

// Each long vowel's madd: the same vowels, class, allowed counts and stop rule, the ratio, and the count and flag at
// the preset
function checkMaddItems(vectors: VectorsFile, vectorCase: VectorCase, preset: string, expected: readonly VectorMaddItem[], ours: ReturnType<typeof readMadd>['items'], report: VectorsReport): void {
  const describe = (unit: number, maddClass: string, scoring: readonly number[], atStop: boolean) => `${unit} ${maddClass} [${scoring.join(',')}]${atStop ? ' at stop' : ''}`;
  const theirList = expected.map((item) => describe(item.i, item.class, item.scoring, item.aared_at_stop)).join('; ');
  const ourList = ours.map((item) => describe(item.unit, item.maddClass, item.scoring, item.atStop)).join('; ');
  if (theirList !== ourList) {
    report.mismatches.push(`${vectorCase.id} madd entries: they read ${theirList}, we read ${ourList}`);
    return;
  }
  expected.forEach((item, index) => {
    const mine = ours[index];
    if (mine === undefined) return;
    compareValue(vectors, report, `${vectorCase.id} madd ${item.i} ratio`, mine.ratio ?? NaN, item.ratio, vectors.tolerance.ratio);
    if ((item.count[preset] ?? null) !== mine.count || (item.flagged[preset] ?? false) !== mine.flagged) {
      report.mismatches.push(`${vectorCase.id} madd ${item.i} at ${preset}: they count ${item.count[preset]}${item.flagged[preset] ? ' (flagged)' : ''}, we count ${mine.count}${mine.flagged ? ' (flagged)' : ''}`);
    }
  });
}

// The case's calibration: the file's own text with the case's changes made (a moved threshold, a class turned off)
function calibrationOf(vectors: VectorsFile, vectorCase: VectorCase): Calibration {
  const json = JSON.parse(vectors.calibration) as Record<string, unknown>;
  for (const [dottedPath, value] of Object.entries(vectorCase.calibration_changes)) {
    setAtPath(json, dottedPath.split('.'), value);
  }
  return readCalibration(json);
}

// Sets one value deep inside the calibration ("contexts.c16_l64.sites.cons_del.thresholds.strict")
function setAtPath(root: Record<string, unknown>, keys: string[], value: unknown): void {
  let node = root;
  for (const key of keys.slice(0, -1)) {
    node = node[key] as Record<string, unknown>;
  }
  node[keys[keys.length - 1] ?? ''] = value;
}

// Both CTC heads of a case, the word bar merged into blank as the app does it, with the tables for its sequence
function scoringHeadsOf(heads: Record<string, VectorHead>, sequence: readonly number[], vocabulary: Vocabulary): ScoringHeads | null {
  const main = heads['log_probs'];
  const inter = heads['inter1_log_probs'];
  if (main === undefined || inter === undefined) return null;
  const framesOf = (head: VectorHead) => prepareCtcFrames(decodeHead(head), 0, head.frames, vocabulary.blank, vocabulary.wordBar);
  return prepareHeads(framesOf(main), framesOf(inter), sequence);
}

// A head's float32 values from base64 (little-endian, frames × classes)
function decodeHead(head: VectorHead): CtcHead {
  const bytes = Buffer.from(head.float32le_base64, 'base64');
  const values = new Float32Array(head.frames * head.classes);
  for (let index = 0; index < values.length; index++) {
    values[index] = bytes.readFloatLE(index * 4);
  }
  return { frameMs: 0, frames: head.frames, classes: head.classes, values };
}

// Each word's labels [start, end) in the sequence, from the word index of every label
function wordSpans(pathWords: readonly number[]): ScoredWordSpan[] {
  const wordCount = Math.max(-1, ...pathWords) + 1;
  return Array.from({ length: wordCount }, (_unused, word) => ({ start: pathWords.indexOf(word), end: pathWords.lastIndexOf(word) + 1 }));
}

// One site: each class's LLR on both heads and fused, then its flags at every site preset. The file lists each head's
// LLR clipped to the fusion's range as well (−30 where a head says far less); the fused value is clipped only after
// fusing, as the guide says and the Scorer does
function checkSite(vectors: VectorsFile, vectorCase: VectorCase, calibration: Calibration, site: VectorSite, ours: Map<string, SiteEvidence>, report: VectorsReport): void {
  const fusion = calibration.fusion(vectorCase.context);
  const clip = (llr: number) => Math.min(fusion.clipHigh, Math.max(fusion.clipLow, llr));
  for (const [siteClass, expected] of Object.entries(site.classes)) {
    const key = `${site.i + labelOffset(expected.label)}:${siteClass}`;
    const found = ours.get(key);
    if (found === undefined) {
      report.mismatches.push(`${vectorCase.id} site ${site.i} ${siteClass} (${expected.label}): not tested by our Scorer`);
      continue;
    }
    compareValue(vectors, report, `${vectorCase.id} site ${site.i} ${siteClass} log_probs`, clip(found.llrMain), expected.llr_log_probs);
    compareValue(vectors, report, `${vectorCase.id} site ${site.i} ${siteClass} inter1`, clip(found.llrInter), expected.llr_inter1);
    compareValue(vectors, report, `${vectorCase.id} site ${site.i} ${siteClass} fused`, found.fused, expected.fused);
  }
  for (const preset of vectors.presets.sites) {
    const theirs = [...(site.flagged[preset]?.classes ?? [])].sort();
    const flaggedByUs = Object.entries(site.classes).filter(([siteClass, expected]) => siteFlags(calibration, vectorCase, siteClass, preset, ours.get(`${site.i + labelOffset(expected.label)}:${siteClass}`)));
    const mine = flaggedByUs.map(([siteClass]) => siteClass).sort();
    if (theirs.join(',') !== mine.join(',')) report.mismatches.push(`${vectorCase.id} site ${site.i} at ${preset}: they flag [${theirs.join(', ')}], we flag [${mine.join(', ')}]`);
  }
}

// Which unit of the site's window a class is about: "sub1:a" and "del1" the vowel after the consonant, the rest the
// consonant (an insertion follows it, which our edits record on the consonant too)
function labelOffset(label: string): number {
  return label.startsWith('sub1') || label.startsWith('del1') ? 1 : 0;
}

// Whether a site class flags at a preset: shown (validated, or experimental and chosen; never off) and strictly above
// its threshold, as the app's Scorer and Policy decide it
function siteFlags(calibration: Calibration, vectorCase: VectorCase, siteClass: string, preset: string, found: SiteEvidence | undefined): boolean {
  if (found === undefined) return false;
  const status = calibration.siteStatus(vectorCase.context, found.edit.siteClass);
  const shown = status === 'validated' || (status === 'experimental' && vectorCase.opt_in.includes(siteClass));
  return shown && found.fused > calibration.siteThreshold(vectorCase.context, found.edit.siteClass, preset);
}

// One word: its score (the strongest site) and its flags at every word preset (at or above the preset's tau)
function checkWord(vectors: VectorsFile, vectorCase: VectorCase, calibration: Calibration, word: VectorWord, ourScore: number, report: VectorsReport): void {
  compareValue(vectors, report, `${vectorCase.id} word ${word.word} score`, ourScore, word.fused);
  for (const preset of vectors.presets.word) {
    const theirs = word.flagged[preset] ?? false;
    const mine = ourScore >= calibration.wordTau(vectorCase.context, preset);
    if (theirs !== mine) report.mismatches.push(`${vectorCase.id} word ${word.word} at ${preset}: they ${theirs ? 'flag' : 'do not flag'} it, we ${mine ? 'do' : 'do not'}`);
  }
}

// One number against the vectors' value within a tolerance (their LLR one unless given); a value they give as null (no
// reading) is not compared. The largest difference is kept for LLRs only, the scale the tolerance report is about
function compareValue(vectors: VectorsFile, report: VectorsReport, what: string, ours: number, theirs: number | null, tolerance = vectors.tolerance.llr): void {
  if (theirs === null) return;
  report.valuesCompared++;
  const difference = Math.abs(ours - theirs);
  if (tolerance === vectors.tolerance.llr && Number.isFinite(difference) && difference > report.largestDifference) {
    report.largestDifference = difference;
    report.largestAt = `${what}: ours ${ours.toFixed(6)}, theirs ${theirs}`;
  }
  if (!(difference <= tolerance)) report.mismatches.push(`${what}: ours ${ours.toFixed(6)}, theirs ${theirs}`);
}
