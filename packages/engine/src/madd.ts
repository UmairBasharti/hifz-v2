// Madd counts (ALIGNMENT_ENGINE §5.2, MASTER_PLAN #70), read exactly as Quran Lab's engine guide gives it (step 11):
// each long vowel's span in the word-chain alignment on timing_log_probs, over the median span of the path's short
// vowels, bucketed into 2, 4 or 6 counts with the calibration's cuts; a count outside the long vowel's allowed counts is
// flagged. This module only reads; what a learner is shown is the Policy's choice, and nothing of it is shown before it
// is measured on Quran Lab's correct set (#68). The calibration's own test on unseen reciters flags 10% of correct
// muttasil sites (fixed2 0.39%, free 0%), so muttasil must stay hidden whatever the numbers say for the rest
import type { MaddCalibration } from './calibration.ts';
import type { ChainSpan } from './timing.ts';
import { isLongVowel, isShortVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// One long vowel's madd: where it is in the path, its class (fixed2, muttasil, free, lazim) and the counts allowed
export interface Lengthening {
  unit: number;
  maddClass: string;
  scoring: readonly number[];
}

// What was read for one long vowel
export interface MaddReading {
  unit: number;
  maddClass: string;
  scoring: readonly number[];
  // Made free (2, 4 or 6) by the stop at the end of the reading
  atStop: boolean;
  // The span over the short-vowel median; null when there were too few short vowels
  ratio: number | null;
  count: number | null;
  flagged: boolean;
}

export interface MaddInput {
  vocabulary: Vocabulary;
  madd: MaddCalibration;
  preset: string;
  path: readonly number[];
  pathWords: readonly number[];
  spans: readonly ChainSpan[];
  lengthening: readonly Lengthening[];
  // The last word was read with its stop (a whole ayah, or a stop the learner made)
  readWithStop: boolean;
}

// The counts a long vowel before the stop may take
const AT_STOP_COUNTS: readonly number[] = [2, 4, 6];

// The median short-vowel span and every long vowel's reading
export function readMadd(input: MaddInput): { shortVowelMedian: number | null; items: MaddReading[] } {
  const shortVowelMedian = medianShortVowelSpan(input);
  const items = withStopRule(input).map((entry) => readOne(input, entry, shortVowelMedian));
  return { shortVowelMedian, items };
}

// The median span length of the path's short vowels (the mean of the two in the middle for an even number), or null
// with fewer than the calibration's minimum
function medianShortVowelSpan(input: MaddInput): number | null {
  const lengths: number[] = [];
  input.path.forEach((unit, index) => {
    const span = input.spans[index];
    if (span !== undefined && isShortVowel(input.vocabulary, unit)) lengths.push(span.end - span.start);
  });
  if (lengths.length === 0 || lengths.length < input.madd.minShortVowels) return null;
  lengths.sort((first, second) => first - second);
  const middle = Math.floor(lengths.length / 2);
  if (lengths.length % 2 === 1) return lengths[middle] ?? null;
  return ((lengths[middle - 1] ?? 0) + (lengths[middle] ?? 0)) / 2;
}

// The lengthening entries, with the stop rule: in the last word read with its stop, a long vowel followed by exactly
// one more unit, one of the 28 consonants (not the ikhfāʾ nasal), is free with counts 2, 4 and 6 when its entry was
// fixed2 or it had none
function withStopRule(input: MaddInput): (Lengthening & { atStop: boolean })[] {
  const entries = input.lengthening.map((entry) => ({ ...entry, atStop: false }));
  const stopVowel = input.path.length - 2;
  if (!input.readWithStop || !isLongVowel(input.vocabulary, input.path[stopVowel] ?? -1)) return entries;
  if (input.vocabulary.kinds[input.path[stopVowel + 1] ?? -1] !== 'consonant') return entries;
  if (input.pathWords[stopVowel] !== input.pathWords[stopVowel + 1]) return entries;
  const existing = entries.find((entry) => entry.unit === stopVowel);
  if (existing !== undefined && existing.maddClass !== 'fixed2') return entries;
  const atStop = { unit: stopVowel, maddClass: 'free', scoring: AT_STOP_COUNTS, atStop: true };
  return [...entries.filter((entry) => entry.unit !== stopVowel), atStop].sort((first, second) => first.unit - second.unit);
}

// One long vowel: its ratio, its count by the class's cuts, and whether that count is outside the allowed ones (only
// for a class the calibration shows)
function readOne(input: MaddInput, entry: Lengthening & { atStop: boolean }, shortVowelMedian: number | null): MaddReading {
  const span = input.spans[entry.unit];
  if (shortVowelMedian === null || span === undefined) return { ...entry, ratio: null, count: null, flagged: false };
  const ratio = (span.end - span.start) / shortVowelMedian;
  const cuts = input.madd.cuts(input.preset, entry.maddClass);
  const count = ratio < cuts.twoFour ? 2 : ratio < cuts.fourSix ? 4 : 6;
  const shown = input.madd.status === 'validated' && input.madd.classStatus(entry.maddClass) === 'validated';
  return { ...entry, ratio, count, flagged: shown && !entry.scoring.includes(count) };
}
