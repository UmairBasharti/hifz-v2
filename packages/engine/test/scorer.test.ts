import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareCtcFrames } from '../src/ctc.ts';
import type { CtcHead } from '../src/ctc.ts';
import { wordEdits } from '../src/edits.ts';
import { decideWord } from '../src/policy.ts';
import { scoreSegment } from '../src/scorer.ts';
import { forcedAlignSpans } from '../src/timing.ts';
import { ids, testCalibration, vocabulary } from './support.ts';

const TARGET_PROBABILITY = 0.9;

// A head whose frames each favour one token ('_' is blank), the rest of the mass spread evenly
function spelledHead(frameTokens: string[]): CtcHead {
  const classes = vocabulary.names.length;
  const values = new Float32Array(frameTokens.length * classes);
  const rest = Math.log((1 - TARGET_PROBABILITY) / (classes - 1));
  frameTokens.forEach((name, frame) => {
    const target = name === '_' ? vocabulary.blank : (ids(name)[0] ?? vocabulary.blank);
    for (let token = 0; token < classes; token++) {
      values[frame * classes + token] = token === target ? Math.log(TARGET_PROBABILITY) : rest;
    }
  });
  return { frameMs: 40, frames: frameTokens.length, classes, values };
}

// Frames that say each unit for two frames with a blank after it
function framesSaying(names: string): string[] {
  return ['_', ...names.split(' ').flatMap((name) => [name, name, '_']), '_'];
}

// Scores one word over a spelled head, with both heads the same
function scoreOneWord(spoken: string, expected: string) {
  const head = spelledHead(framesSaying(spoken));
  const frames = prepareCtcFrames(head, 0, head.frames, vocabulary.blank, vocabulary.wordBar);
  const sequence = ids(expected);
  const [evidence] = scoreSegment({ vocabulary, calibration: testCalibration(), context: 'c16_l64', sitePreset: 'balanced', logProbs: frames, inter1: frames, sequence, words: [{ start: 0, end: sequence.length }] });
  assert.ok(evidence !== undefined);
  return evidence;
}

test('a word said as expected scores far below the word tau and has no findings', () => {
  const evidence = scoreOneWord('ق u ل', 'ق u ل');
  assert.ok(evidence.wordScore < 0, `word score ${evidence.wordScore}`);
  assert.deepEqual(evidence.findings, []);
});

test('a swapped vowel is a vowel_sub finding at that unit, with the vowel heard', () => {
  const evidence = scoreOneWord('ق a ل', 'ق u ل');
  assert.ok(evidence.wordScore > 5);
  assert.equal(evidence.bestEdit?.siteClass, 'vowel_sub');
  const top = evidence.findings[0];
  assert.equal(top?.siteClass, 'vowel_sub');
  assert.equal(top?.unitIndex, 1);
  assert.equal(top?.alternative, ids('a')[0]);
});

test('a lengthened vowel is short_to_long, a swapped letter cons_sub, a missing letter cons_del', () => {
  assert.equal(scoreOneWord('ق uu ل', 'ق u ل').bestEdit?.siteClass, 'short_to_long');
  assert.equal(scoreOneWord('ك u ل', 'ق u ل').bestEdit?.siteClass, 'cons_sub');
  assert.equal(scoreOneWord('ق u', 'ق u ل').bestEdit?.siteClass, 'cons_del');
  assert.equal(scoreOneWord('ق u ل a', 'ق u ل').bestEdit?.siteClass, 'vowel_ins');
});

test('a clear vowel slip is red, a lengthened vowel amber, a word said as expected clean', () => {
  const calibration = testCalibration();
  const decide = (spoken: string, expected: string) => {
    const evidence = scoreOneWord(spoken, expected);
    return decideWord({ calibration, context: 'c16_l64', strictness: 'standard', wordScore: evidence.wordScore, findings: evidence.findings, meanConfidence: 0.95, tokenNames: vocabulary.names });
  };
  assert.equal(decide('ق u ل', 'ق u ل').verdict, 'clean');
  assert.equal(decide('ق a ل', 'ق u ل').verdict, 'red');
  assert.equal(decide('ق uu ل', 'ق u ل').verdict, 'amber');
});

test('the edits of a word follow the calibration readout exactly', () => {
  const sequence = ids('ق u ل');
  const edits = wordEdits(vocabulary, sequence, 0, 3);
  const consonantTargets = vocabulary.consonantTargets.length;
  const expectedCount = (consonantTargets - 1 + 1) + (5 + 1) + (consonantTargets - 1 + 1 + 6);
  assert.equal(consonantTargets, 29, '28 consonants + the ikhfāʾ nasal');
  assert.equal(edits.length, expectedCount);
  assert.equal(edits.filter((edit) => edit.kind === 'insert').length, 6, 'vowels go only after ل, the consonant with no vowel after it');
  assert.equal(wordEdits(vocabulary, ids('ق'), 0, 1).some((edit) => edit.kind === 'delete'), false, 'deleting the only unit would empty the word');
});

test('forced alignment on a timing head finds how long each unit was held', () => {
  const head = spelledHead(['_', '_', 'a', 'a', 'a', 'a', 'a', '_', 'ب', 'ب', '_']);
  const frames = prepareCtcFrames(head, 0, head.frames, vocabulary.blank, vocabulary.wordBar);
  assert.deepEqual(forcedAlignSpans(frames, ids('a ب')), [{ firstFrame: 2, lastFrame: 6 }, { firstFrame: 8, lastFrame: 9 }]);
});
