import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCtcTables, deletionLogP, emissionProbabilities, insertionLogP, logAdd, occupiedFrames, oneLabelReplacementsLogP, prepareCtcFrames, replacementLogP, sequenceLogP, stretchWindow, substitutionLogP } from '../src/ctc.ts';
import type { CtcFrames, CtcHead } from '../src/ctc.ts';

const BLANK = 0;
const WORD_BAR = 1;

// A small deterministic random generator, so failures reproduce
function randomGenerator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// A random head of log-softmax rows
function randomHead(frames: number, classes: number, seed: number): CtcHead {
  const random = randomGenerator(seed);
  const values = new Float32Array(frames * classes);
  for (let frame = 0; frame < frames; frame++) {
    const logits = Array.from({ length: classes }, () => random() * 4 - 2);
    const normalizer = Math.log(logits.reduce((sum, logit) => sum + Math.exp(logit), 0));
    logits.forEach((logit, token) => {
      values[frame * classes + token] = logit - normalizer;
    });
  }
  return { frameMs: 40, frames, classes, values };
}

// The CTC collapse of a frame path: merge repeats, then drop blanks
function collapse(path: number[]): number[] {
  const labels: number[] = [];
  path.forEach((token, index) => {
    if (token !== BLANK && token !== path[index - 1]) labels.push(token);
  });
  return labels;
}

// log P(labels) by enumerating every frame path, for checking the fast passes on tiny inputs
function bruteForceLogP(frames: CtcFrames, labels: number[]): number {
  let total = -Infinity;
  const pathCount = frames.classes ** frames.frames;
  for (let code = 0; code < pathCount; code++) {
    const path: number[] = [];
    let rest = code;
    let logP = 0;
    for (let frame = 0; frame < frames.frames; frame++) {
      const token = rest % frames.classes;
      rest = Math.floor(rest / frames.classes);
      path.push(token);
      logP += frames.logProbs[frame * frames.classes + token] ?? -Infinity;
    }
    if (collapse(path).join(',') === labels.join(',')) total = logAdd(total, logP);
  }
  return total;
}

test('logAdd matches log(e^a + e^b) and handles −∞', () => {
  assert.ok(Math.abs(logAdd(Math.log(0.25), Math.log(0.5)) - Math.log(0.75)) < 1e-12);
  assert.equal(logAdd(-Infinity, -2), -2);
});

test('preparing frames merges the word bar into blank', () => {
  const head = randomHead(3, 5, 7);
  const frames = prepareCtcFrames(head, 0, 3, BLANK, WORD_BAR);
  const expectedBlank = logAdd(head.values[0] ?? 0, head.values[1] ?? 0);
  assert.ok(Math.abs((frames.logProbs[0] ?? 0) - expectedBlank) < 1e-6);
  assert.equal(frames.logProbs[1], -Infinity);
});

test('the forward pass equals brute-force enumeration, with and without repeated labels', () => {
  const frames = prepareCtcFrames(randomHead(5, 5, 11), 0, 5, BLANK, WORD_BAR);
  for (const labels of [[2], [2, 3], [2, 2], [3, 2, 3], [4, 4, 2]]) {
    const fast = computeCtcTables(frames, labels).logP;
    const slow = bruteForceLogP(frames, labels);
    assert.ok(Math.abs(fast - slow) < 1e-9, `labels ${labels}: ${fast} vs ${slow}`);
  }
});

test('α and β agree on log P at every frame', () => {
  const frames = prepareCtcFrames(randomHead(12, 6, 3), 0, 12, BLANK, WORD_BAR);
  const tables = computeCtcTables(frames, [2, 3, 3, 4]);
  for (let frame = 0; frame < frames.frames; frame++) {
    let total = -Infinity;
    for (let state = 0; state < tables.states; state++) {
      const token = state % 2 === 0 ? BLANK : (tables.labels[(state - 1) / 2] ?? 0);
      const value = (tables.alpha[frame * tables.states + state] ?? -Infinity) + (tables.beta[frame * tables.states + state] ?? -Infinity) - (frames.logProbs[frame * frames.classes + token] ?? 0);
      total = logAdd(total, value);
    }
    assert.ok(Math.abs(total - tables.logP) < 1e-9, `frame ${frame}`);
  }
});

test('every substitution, deletion and insertion equals a fresh pass over the edited sequence', () => {
  const frames = prepareCtcFrames(randomHead(20, 7, 5), 0, 20, BLANK, WORD_BAR);
  for (const labels of [[2, 3, 4, 5], [2, 2, 3], [4, 3, 4], [5, 6]]) {
    const tables = computeCtcTables(frames, labels);
    for (let position = 0; position < labels.length; position++) {
      for (const token of [2, 3, 4, 5, 6]) {
        if (token === labels[position]) continue;
        const edited = labels.with(position, token);
        assertClose(substitutionLogP(frames, tables, position, token), sequenceLogP(frames, edited), `sub ${labels} @${position}→${token}`);
      }
      if (labels.length > 1) {
        const edited = labels.toSpliced(position, 1);
        assertClose(deletionLogP(frames, tables, position), sequenceLogP(frames, edited), `del ${labels} @${position}`);
      }
    }
    for (let gap = 0; gap <= labels.length; gap++) {
      for (const token of [2, 3, 6]) {
        const edited = labels.toSpliced(gap, 0, token);
        assertClose(insertionLogP(frames, tables, gap, token), sequenceLogP(frames, edited), `ins ${labels} @${gap}+${token}`);
      }
    }
  }
});

test('a frame range shorter than the labels can need gives −∞, never NaN', () => {
  const frames = prepareCtcFrames(randomHead(2, 5, 9), 0, 2, BLANK, WORD_BAR);
  assert.equal(sequenceLogP(frames, [2, 2, 3]), -Infinity);
});

test('replacing any stretch of labels with any new labels equals a fresh pass (stopping forms, look-alike words)', () => {
  const frames = prepareCtcFrames(randomHead(24, 7, 21), 0, 24, BLANK, WORD_BAR);
  const labels = [2, 3, 4, 4, 5, 6];
  const tables = computeCtcTables(frames, labels);
  const replacements = [[], [2], [6, 5], [3, 3], [4, 2, 6], [5, 6, 2, 3]];
  for (let start = 0; start <= labels.length; start++) {
    for (let end = start; end <= Math.min(labels.length, start + 3); end++) {
      for (const newLabels of replacements) {
        const edited = labels.toSpliced(start, end - start, ...newLabels);
        assertClose(replacementLogP(frames, tables, start, end, newLabels), sequenceLogP(frames, edited), `[${start}, ${end}) → ${newLabels}`);
      }
    }
  }
});

test('batched substitutions and insertions equal one exact replacement each, with and without a window', () => {
  const frames = prepareCtcFrames(randomHead(26, 7, 33), 0, 26, BLANK, WORD_BAR);
  const emissions = emissionProbabilities(frames);
  const tokens = [2, 3, 4, 5, 6];
  for (const labels of [[2, 3, 4, 5], [2, 2, 3], [6]]) {
    const tables = computeCtcTables(frames, labels);
    for (const window of [undefined, { firstFrame: 3, lastFrame: 20 }]) {
      for (let start = 0; start <= labels.length; start++) {
        const ends = start < labels.length ? [start, start + 1] : [start];
        for (const end of ends) {
          const batch = oneLabelReplacementsLogP(frames, emissions, tables, start, end, tokens, window);
          tokens.forEach((token, index) => {
            const exact = replacementLogP(frames, tables, start, end, [token], window);
            assertClose(batch[index] ?? Number.NaN, exact, `${labels} [${start}, ${end}) → ${token}, window ${window?.firstFrame ?? 'none'}`);
          });
        }
      }
    }
  }
});

test('the forward pass alone gives the same total as the forward and backward tables', () => {
  const frames = prepareCtcFrames(randomHead(15, 6, 4), 0, 15, BLANK, WORD_BAR);
  for (const labels of [[], [2], [2, 2], [3, 4, 3, 5]]) {
    assertClose(sequenceLogP(frames, labels), computeCtcTables(frames, labels).logP, `labels ${labels}`);
  }
});

test('a window over the whole range changes nothing, and a word window lies inside the frames', () => {
  const frames = prepareCtcFrames(randomHead(30, 7, 8), 0, 30, BLANK, WORD_BAR);
  const tables = computeCtcTables(frames, [2, 3, 4, 5, 6, 2]);
  const whole = { firstFrame: 0, lastFrame: 29 };
  assertClose(substitutionLogP(frames, tables, 2, 6, whole), substitutionLogP(frames, tables, 2, 6), 'whole-range window');
  assert.deepEqual(stretchWindow(occupiedFrames(frames, tables, 1000), 30, 2, 4, 2), whole, 'with no margin every state is occupied somewhere');
  const tight = stretchWindow(occupiedFrames(frames, tables, 5), 30, 2, 3, 0);
  assert.ok(tight.firstFrame >= 0 && tight.lastFrame <= 29 && tight.firstFrame <= tight.lastFrame);
});

// Two log-probabilities agree to numerical precision (both may be −∞)
function assertClose(actual: number, expected: number, label: string): void {
  if (expected === -Infinity) {
    assert.equal(actual, -Infinity, label);
    return;
  }
  assert.ok(Math.abs(actual - expected) < 1e-8, `${label}: ${actual} vs ${expected}`);
}
