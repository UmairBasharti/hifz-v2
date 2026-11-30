// Tracker behaviours found on the owner's Phase 0 recording (2026-11-19), pinned as scripted scenarios
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAlignmentCosts } from '../src/alignment.ts';
import { ibtidaTokensFor, Tracker } from '../src/tracker.ts';
import type { HeardToken } from '../src/tracker.ts';
import type { SessionAyahInput, WordEvent } from '../src/types.ts';
import { chunksOf, ids, keysOf, runScript, SAMPLE_AYAHS, sampleWord as word, scriptTokens, vocabulary } from './support.ts';

const PAUSE = { pauseMs: 1200 };

// Two ayahs like 112:1–2: the second starts with ٱللَّهُ, given in ibtidāʾ form (ء a ل aa ه u) by the reference,
// and the first ends with the same word's waṣl form nearby (ل aa ه u), as in قُلْ هُوَ ٱللَّهُ أَحَدٌ
function ikhlasLikeAyahs(): SessionAyahInput[] {
  const make = (key: string, words: string[], hamzatWasl: boolean[]): SessionAyahInput => ({
    key,
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map((names, index) => ({ wordKey: `${key}:${index + 1}`, part: 1, partCount: 1, units: ids(names), startsWithHamzatWasl: hamzatWasl[index] ?? false })),
  });
  return [
    make('901:1', ['ق u ل', 'ه u و a', 'ل aa ه u', 'ء a ح a د'], [false, false, true, false]),
    make('901:2', ['ء a ل aa ه u', 'ص a م a د'], [true, true]),
    make('901:3', ['ل a م', 'ي a ل i د'], [false, false]),
  ];
}

test('an ayah-first hamzat al-waṣl word joined to the previous ayah (no glottal stop) is revealed, not a repeat', () => {
  const { events } = runScript([{ say: ['ق u ل', 'ه u و a', 'ل aa ه u', 'ء a ح a د', 'ل aa ه u', 'ص a م a د'] }, PAUSE, { say: ['ل a م', 'ي a ل i د'] }], { ayahs: ikhlasLikeAyahs() });
  assert.deepEqual(keysOf(events, 'revealed'), ['901:1:1', '901:1:2', '901:1:3', '901:1:4', '901:2:1', '901:2:2', '901:3:1', '901:3:2']);
  assert.deepEqual(keysOf(events, 'restart'), []);
  assert.deepEqual(keysOf(events, 'skipped'), []);
});

test('starting on a mid-ayah hamzat al-waṣl word after a pause (adding ء a) is revealed cleanly', () => {
  const { events } = runScript([{ say: ['ق u ل', 'ه u و a', 'ل aa ه u', 'ء a ح a د'] }, PAUSE, { say: ['ء a ل aa ه u'] }, PAUSE, { say: ['ء a ص a م a د'] }], { ayahs: ikhlasLikeAyahs() });
  assert.deepEqual(keysOf(events, 'revealed').slice(4, 6), ['901:2:1', '901:2:2']);
  assert.deepEqual(keysOf(events, 'wrong'), []);
});

// Runs a script through a bare Tracker whose gap evidence is fixed, to test the skip check in isolation
function trackWithEvidence(script: Parameters<typeof scriptTokens>[0], evidence: number): WordEvent[] {
  const ayahs: SessionAyahInput[] = SAMPLE_AYAHS.map((words, ayahIndex) => ({
    key: `900:${ayahIndex + 1}`,
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map((names, wordIndex) => ({ wordKey: `900:${ayahIndex + 1}:${wordIndex + 1}`, part: 1, partCount: 1, units: ids(names) })),
  }));
  const timing = { breathPauseMs: () => 840, stuckMs: () => 2520, gapEvidence: () => evidence };
  const tracker = new Tracker(ayahs, buildAlignmentCosts(vocabulary), timing, ibtidaTokensFor(vocabulary));
  const events: WordEvent[] = [];
  for (const chunk of chunksOf(scriptTokens(script))) {
    const heard: HeardToken[] = chunk.settledTokens.map((token) => ({ ...token, take: 0, takeFirstMs: token.firstMs, takeLastMs: token.lastMs }));
    events.push(...tracker.addTokens(heard, chunk.endMs));
    if (chunk.isFinal) events.push(...tracker.update(chunk.endMs, true));
  }
  return events;
}

test('a word the model heard but did not decode (the heads show it in the gap) is revealed, never red', () => {
  const script = [{ say: [word(1, 1), word(1, 2)] }, { pauseMs: 900 }, { say: [word(1, 4)] }, PAUSE, { say: SAMPLE_AYAHS[1] ?? [] }];
  const heardInHeads = trackWithEvidence(script, 1.5);
  assert.deepEqual(keysOf(heardInHeads, 'skipped'), []);
  assert.deepEqual(keysOf(heardInHeads, 'revealed').slice(0, 4), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
  const silentGap = trackWithEvidence(script, -9);
  assert.deepEqual(keysOf(silentGap, 'skipped'), ['900:1:3']);
});

test('fragments separated by a pause are not an added word, even if together they are three units', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ u'] }, { pauseMs: 1500 }, { say: ['غ', word(1, 3), word(1, 4)] }, PAUSE, { say: SAMPLE_AYAHS[1] ?? [] }]);
  assert.deepEqual(keysOf(events, 'added'), []);
});

test('a self-correction that mostly repeats nearby words is not an added word', () => {
  const { events } = runScript([{ say: [word(3, 1), word(3, 2), 'و a س و', 'و a س و aa س i', word(3, 4)] }], { ayahs: undefined });
  assert.deepEqual(keysOf(events, 'added'), []);
});

test('restarting from two ayahs back is a restart, not added words', () => {
  const ayah1 = SAMPLE_AYAHS[0] ?? [];
  const ayah2 = SAMPLE_AYAHS[1] ?? [];
  const ayah3 = SAMPLE_AYAHS[2] ?? [];
  const { events } = runScript([{ say: ayah1 }, PAUSE, { say: ayah2 }, PAUSE, { say: [ayah3[0] ?? ''] }, PAUSE, { say: ayah1 }, PAUSE, { say: ayah2 }, PAUSE, { say: ayah3 }]);
  assert.deepEqual(keysOf(events, 'added'), []);
  assert.deepEqual(keysOf(events, 'skipped'), []);
  assert.equal(keysOf(events, 'restart').length, 1);
  assert.equal(events.filter((event) => event.type === 'sessionComplete').length, 1);
});
