// Scorer (ALIGNMENT_ENGINE §5): per-word evidence by likelihood ratio, Quran Lab's reference method.
// For each single-unit edit of a word: llr_h = log P(edited sequence) − log P(expected sequence) on log_probs and on
// inter1_log_probs, fused as a·llr(log_probs) + (1 − a)·llr(inter1) with the class's weight, clipped. The word score is
// the largest fused LLR over the word's edits (the calibration's `word` readout); each class's best edit per unit is a
// site finding when it is above that class's threshold.
import { fusionWeightFor } from './calibration.ts';
import type { Calibration, Fusion } from './calibration.ts';
import { computeCtcTables, deletionLogP, emissionProbabilities, occupiedFrames, oneLabelReplacementsLogP, replacementLogP, stretchWindow } from './ctc.ts';
import type { CtcFrames, CtcTables, FrameWindow } from './ctc.ts';
import { wordEdits } from './edits.ts';
import type { UnitEdit } from './edits.ts';
import type { SiteClass, SiteFinding } from './types.ts';
import type { Vocabulary } from './vocabulary.ts';

// Where one word sits in the scored sequence: labels [start, end)
export interface ScoredWordSpan {
  start: number;
  end: number;
}

// What scoring found for one word
export interface WordEvidence {
  // Largest fused LLR over every edit of the word (−∞ when the segment could not be scored)
  wordScore: number;
  bestEdit: UnitEdit | null;
  // Each class's best edit per unit that is above the class threshold for the preset, strongest first
  findings: SiteFinding[];
}

// The inputs of one scoring pass: one run of words recited in one go, over the frames that hold it
export interface ScoreSegmentInput {
  vocabulary: Vocabulary;
  calibration: Calibration;
  context: string;
  sitePreset: string;
  logProbs: CtcFrames;
  inter1: CtcFrames;
  sequence: readonly number[];
  words: readonly ScoredWordSpan[];
  // Tables already built for this sequence (prepareHeads), so they are not built twice
  heads?: ScoringHeads | null;
}

// Word windows (§5.1): an edit inside a word is summed over the frames where that word's states hold a share of the
// paths within this many nats of the whole sequence's likelihood, padded by WINDOW_PAD_FRAMES. Paths further below
// change no LLR the calibration can see. Engine constants, not calibration values
const WINDOW_MARGIN_NATS = 30;
const WINDOW_PAD_FRAMES = 2;

// One head's tables over the run and where each state is occupied
export interface HeadTables {
  frames: CtcFrames;
  tables: CtcTables;
  occupied: { first: Int32Array; last: Int32Array };
  emissions: Float64Array;
}

// Both heads ready for scoring one sequence
export interface ScoringHeads {
  main: HeadTables;
  inter: HeadTables;
}

// Builds both heads' tables for a sequence; null when the sequence cannot be scored on these frames (no finite
// likelihood): its words are then "could not hear clearly", never clean (MASTER_PLAN #5)
export function prepareHeads(logProbs: CtcFrames, inter1: CtcFrames, sequence: readonly number[]): ScoringHeads | null {
  const tablesMain = computeCtcTables(logProbs, sequence);
  const tablesInter = computeCtcTables(inter1, sequence);
  if (!Number.isFinite(tablesMain.logP) || !Number.isFinite(tablesInter.logP)) return null;
  return { main: headTables(logProbs, tablesMain), inter: headTables(inter1, tablesInter) };
}

// How much better (in fused nats, with the calibration's default weight) the sequence fits with labels [start, end)
// replaced by newLabels: a stopping or starting form of a word, or a look-alike word (§5.4, §6.3). −∞ when it cannot
// be said at all
export function replacementGain(heads: ScoringHeads, defaultWeight: number, start: number, end: number, newLabels: readonly number[]): number {
  const gainOn = (head: HeadTables): number => {
    const window = stretchWindow(head.occupied, head.frames.frames, start, end, WINDOW_PAD_FRAMES);
    return replacementLogP(head.frames, head.tables, start, end, newLabels, window) - head.tables.logP;
  };
  const main = gainOn(heads.main);
  const inter = gainOn(heads.inter);
  if (!Number.isFinite(main) || !Number.isFinite(inter)) return -Infinity;
  return defaultWeight * main + (1 - defaultWeight) * inter;
}

// One class's best edit at one unit of a word, with its LLR on each head and the two fused: what Quran Lab's engine
// vectors list for each site (MASTER_PLAN #67)
export interface SiteEvidence {
  edit: UnitEdit;
  llrMain: number;
  llrInter: number;
  fused: number;
}

// Scores every word of the run against the full sequence of the run
export function scoreSegment(input: ScoreSegmentInput): WordEvidence[] {
  const heads = input.heads === undefined ? prepareHeads(input.logProbs, input.inter1, input.sequence) : input.heads;
  if (heads === null) return input.words.map(() => ({ wordScore: -Infinity, bestEdit: null, findings: [] }));
  return input.words.map((span) => scoreWord(input, span, heads));
}

// Every class's best edit per unit of one word: each edit's LLR on both heads, fused with the class's weight, the best
// per class and unit kept (the first of equals, as Quran Lab's engine does)
export function wordSites(input: ScoreSegmentInput, heads: ScoringHeads, span: ScoredWordSpan): SiteEvidence[] {
  const fusion = input.calibration.fusion(input.context);
  const edits = wordEdits(input.vocabulary, input.sequence, span.start, span.end);
  const llrsMain = editLLRs(heads.main, edits, wordWindow(heads.main, span));
  const llrsInter = editLLRs(heads.inter, edits, wordWindow(heads.inter, span));
  const bestBySite = new Map<string, SiteEvidence>();
  edits.forEach((edit, index) => {
    const llrMain = llrsMain[index] ?? -Infinity;
    const llrInter = llrsInter[index] ?? -Infinity;
    const fused = fuse(fusion, edit.siteClass, llrMain, llrInter);
    const siteKey = `${edit.siteClass}:${edit.unitIndex}`;
    const previous = bestBySite.get(siteKey);
    if (previous === undefined || fused > previous.fused) bestBySite.set(siteKey, { edit, llrMain, llrInter, fused });
  });
  return [...bestBySite.values()];
}

// One head ready for scoring: its tables, where each state is occupied, and its frames as probabilities
function headTables(frames: CtcFrames, tables: CtcTables): HeadTables {
  return { frames, tables, occupied: occupiedFrames(frames, tables, WINDOW_MARGIN_NATS), emissions: emissionProbabilities(frames) };
}

// The frames of one head an edit inside this word is summed over
function wordWindow(head: HeadTables, span: ScoredWordSpan): FrameWindow {
  return stretchWindow(head.occupied, head.frames.frames, span.start, span.end, WINDOW_PAD_FRAMES);
}

// One word's score (its strongest site, the calibration's `word` readout), its best edit and the sites above threshold
function scoreWord(input: ScoreSegmentInput, span: ScoredWordSpan, heads: ScoringHeads): WordEvidence {
  const sites = wordSites(input, heads, span);
  let best: SiteEvidence | null = null;
  for (const site of sites) {
    if (best === null || site.fused > best.fused) best = site;
  }
  return { wordScore: best?.fused ?? -Infinity, bestEdit: best?.edit ?? null, findings: siteFindings(input, span, sites) };
}

// Every edit's LLR on one head, inside the word's window: the substitutions at one place, or the insertions at one
// gap, in a single batched pass; deletions one at a time
function editLLRs(head: HeadTables, edits: readonly UnitEdit[], window: FrameWindow): Float64Array {
  const llrs = new Float64Array(edits.length);
  const groups = new Map<number, number[]>();
  edits.forEach((edit, index) => {
    if (edit.kind === 'delete') {
      llrs[index] = deletionLogP(head.frames, head.tables, edit.position, window) - head.tables.logP;
      return;
    }
    // A substitution replaces label [position, position + 1); an insertion fills the empty stretch [position, position)
    const groupKey = 2 * edit.position + (edit.kind === 'substitute' ? 1 : 0);
    const group = groups.get(groupKey) ?? [];
    group.push(index);
    groups.set(groupKey, group);
  });
  for (const [groupKey, indexes] of groups) {
    const start = Math.floor(groupKey / 2);
    const tokens = indexes.map((index) => edits[index]?.token ?? -1);
    const logPs = oneLabelReplacementsLogP(head.frames, head.emissions, head.tables, start, start + (groupKey % 2), tokens, window);
    indexes.forEach((editIndex, position) => {
      llrs[editIndex] = (logPs[position] ?? -Infinity) - head.tables.logP;
    });
  }
  return llrs;
}

// a·llr(log_probs) + (1 − a)·llr(inter1), clipped to the calibration's range
export function fuse(fusion: Fusion, siteClass: SiteClass, llrMain: number, llrInter: number): number {
  const weight = fusionWeightFor(fusion, siteClass);
  const fused = weight * llrMain + (1 - weight) * llrInter;
  if (Number.isNaN(fused)) return fusion.clipLow;
  return Math.min(fusion.clipHigh, Math.max(fusion.clipLow, fused));
}

// The per-unit, per-class bests that pass their class threshold (strictly above it), strongest margin first
function siteFindings(input: ScoreSegmentInput, span: ScoredWordSpan, sites: readonly SiteEvidence[]): SiteFinding[] {
  const findings: SiteFinding[] = [];
  for (const { edit, fused } of sites) {
    const threshold = input.calibration.siteThreshold(input.context, edit.siteClass, input.sitePreset);
    if (fused <= threshold) continue;
    findings.push({
      siteClass: edit.siteClass,
      unitIndex: edit.unitIndex,
      expected: input.sequence[span.start + edit.unitIndex] ?? -1,
      alternative: edit.token,
      llr: fused,
      margin: fused - threshold,
    });
  }
  return findings.sort((first, second) => second.margin - first.margin);
}
