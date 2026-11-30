// Madd counts and the word-chain alignment they are read from (MASTER_PLAN #70): the parts of Quran Lab's engine guide
// (steps 10 and 11) that its engine vectors do not exercise: the stop rule, an even number of short vowels, too few of
// them, a class the calibration keeps off. The vectors themselves are checked by `pnpm engine-vectors` (tools/harness)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MaddCalibration } from '../src/calibration.ts';
import type { CtcFrames } from '../src/ctc.ts';
import { readMadd } from '../src/madd.ts';
import type { Lengthening } from '../src/madd.ts';
import { wordChainSpans } from '../src/timing.ts';
import type { ChainSpan } from '../src/timing.ts';
import { ids, vocabulary } from './support.ts';

// Cuts like model 4.0's at `balanced`, lāzim off on its own
const MADD: MaddCalibration = {
  status: 'validated',
  minShortVowels: 3,
  classStatus: (maddClass) => (maddClass === 'lazim' ? 'off' : 'validated'),
  cuts: (_preset, maddClass) => (maddClass === 'fixed2' ? { twoFour: 9.433, fourSix: 23.6 } : { twoFour: 4.7, fourSix: 23.6 }),
};

// Spans of the given lengths laid end to end
function spansOf(lengths: number[]): ChainSpan[] {
  let start = 0;
  return lengths.map((length) => {
    const span = { start, end: start + length };
    start += length;
    return span;
  });
}

// The madd readings of one word read alone, with the given span lengths
function readWord(names: string, lengths: number[], lengthening: Lengthening[], readWithStop = true) {
  const path = ids(names);
  return readMadd({ vocabulary, madd: MADD, preset: 'balanced', path, pathWords: path.map(() => 0), spans: spansOf(lengths), lengthening, readWithStop });
}

test('at the stop, a long vowel before one last consonant is free (2, 4 or 6), even with no entry of its own', () => {
  // ب a ر a ك a ر ii م: four short vowels of 4 frames, ii held 20 frames → ratio 5, 4 counts, allowed at the stop
  const reading = readWord('ب a ر a ك a ر ii م a', [3, 4, 3, 4, 3, 4, 3, 20, 3, 4], [], false);
  assert.equal(reading.items.length, 0, 'not read with its stop: no stop rule');
  const stopped = readWord('ب a ر a ك a ر ii م', [3, 4, 3, 4, 3, 4, 3, 20, 3], []);
  assert.deepEqual(stopped.items.map((item) => [item.unit, item.maddClass, item.atStop, item.count, item.flagged]), [[7, 'free', true, 4, false]]);
});

test('the stop rule replaces a fixed2 entry but never a muttasil one, and needs exactly one consonant after the vowel', () => {
  const fixed = readWord('ب a ر a ك a ر ii م', [3, 4, 3, 4, 3, 4, 3, 20, 3], [{ unit: 7, maddClass: 'fixed2', scoring: [2] }]);
  assert.deepEqual(fixed.items.map((item) => [item.maddClass, item.atStop]), [['free', true]]);
  const muttasil = readWord('ب a ر a ك a ر ii م', [3, 4, 3, 4, 3, 4, 3, 20, 3], [{ unit: 7, maddClass: 'muttasil', scoring: [4, 5, 6] }]);
  assert.deepEqual(muttasil.items.map((item) => [item.maddClass, item.atStop, item.count, item.flagged]), [['muttasil', false, 4, false]]);
  const nasal = readWord('ب a ر a ك a ر ii ں', [3, 4, 3, 4, 3, 4, 3, 20, 3], [{ unit: 7, maddClass: 'fixed2', scoring: [2] }]);
  assert.deepEqual(nasal.items.map((item) => [item.maddClass, item.atStop]), [['fixed2', false]], 'the ikhfāʾ nasal is not one of the 28 consonants');
});

test('the short-vowel median of an even number is the mean of the two in the middle; too few short vowels read nothing', () => {
  // Short vowels of 2, 4, 6 and 8 frames → median 5; aa held 50 frames → ratio 10, over fixed2's 9.433 → 4 counts, flagged
  const reading = readWord('ب a ر i ك u ر a م aa', [3, 2, 3, 4, 3, 6, 3, 8, 3, 50], [{ unit: 9, maddClass: 'fixed2', scoring: [2] }], false);
  assert.equal(reading.shortVowelMedian, 5);
  assert.deepEqual(reading.items.map((item) => [item.ratio, item.count, item.flagged]), [[10, 4, true]]);
  const fewer = readWord('ب a ر i م aa', [3, 2, 3, 4, 3, 50], [{ unit: 5, maddClass: 'fixed2', scoring: [2] }], false);
  assert.equal(fewer.shortVowelMedian, null);
  assert.deepEqual(fewer.items.map((item) => [item.ratio, item.count, item.flagged]), [[null, null, false]]);
});

test('a madd class the calibration keeps off (lāzim) is counted but never flagged', () => {
  const reading = readWord('ب a ر a ك a م aa', [3, 4, 3, 4, 3, 4, 3, 4], [{ unit: 7, maddClass: 'lazim', scoring: [6] }], false);
  assert.deepEqual(reading.items.map((item) => [item.count, item.flagged]), [[2, false]]);
});

test('the word-chain alignment: a unit holds its frames until the next unit, and a blank stands only between words', () => {
  // Two words, ب a | ت a, over ten frames: blank, ب ب, a a, blank, ت, a a, blank
  const frameTokens = ['<blk>', 'ب', 'ب', 'a', 'a', '<blk>', 'ت', 'a', 'a', '<blk>'];
  const classes = vocabulary.names.length;
  const logProbs = new Float64Array(frameTokens.length * classes).fill(-10);
  frameTokens.forEach((name, frame) => {
    logProbs[frame * classes + vocabulary.names.indexOf(name)] = 0;
  });
  const frames: CtcFrames = { frames: frameTokens.length, classes, blank: vocabulary.blank, logProbs };
  const spans = wordChainSpans(frames, ids('ب a ت a'), [0, 0, 1, 1]);
  assert.deepEqual(spans, [{ start: 1, end: 3 }, { start: 3, end: 5 }, { start: 6, end: 7 }, { start: 7, end: 9 }]);
});
