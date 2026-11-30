// The Tracker scenarios of ALIGNMENT_ENGINE §9.1, as scripted token streams
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSessionAyahs } from '../src/prefixes.ts';
import type { ReferenceLookup } from '../src/prefixes.ts';
import { latestSayingOutcome, RecitationSession, retakeOutcome } from '../src/session.ts';
import type { TakeHeads } from '../src/session.ts';
import type { SessionAyahInput, WordEvent } from '../src/types.ts';
import { chunksOf, headSaying, ids, keysOf, runScript, SAMPLE_AYAHS, sampleWord as word, scriptTokens, testCalibration, vocabulary } from './support.ts';
import type { ScriptPart } from './support.ts';

const AYAH_1 = SAMPLE_AYAHS[0] ?? [];
const AYAH_2 = SAMPLE_AYAHS[1] ?? [];
const AYAH_3 = SAMPLE_AYAHS[2] ?? [];
const ALL_KEYS = ['900:1:1', '900:1:2', '900:1:3', '900:1:4', '900:2:1', '900:2:2', '900:2:3', '900:3:1', '900:3:2', '900:3:3', '900:3:4'];
const PAUSE = { pauseMs: 1200 };

// The red and restart events, which most scenarios expect to be empty
function problems(events: WordEvent[]): string[] {
  return events.filter((event) => ['skipped', 'wrong', 'added', 'ayahSkipped', 'restart'].includes(event.type)).map((event) => JSON.stringify(event));
}

test('clean recitation reveals every word once, in order, and completes each ayah and the session', () => {
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2 }, PAUSE, { say: AYAH_3 }]);
  assert.deepEqual(keysOf(events, 'revealed'), ALL_KEYS);
  assert.deepEqual(keysOf(events, 'ayahComplete'), ['900:1', '900:2', '900:3']);
  assert.equal(events.filter((event) => event.type === 'sessionComplete').length, 1);
  assert.deepEqual(problems(events), []);
});

test('recitation joined across ayahs without pauses is tracked the same', () => {
  const { events } = runScript([{ say: [...AYAH_1, ...AYAH_2, ...AYAH_3] }]);
  assert.deepEqual(keysOf(events, 'revealed'), ALL_KEYS);
  assert.deepEqual(problems(events), []);
});

test('a skipped word is marked skipped once the next words confirm it', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'skipped'), ['900:1:3']);
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 3), ['900:1:1', '900:1:2', '900:1:4']);
});

test('two skipped words are a local skip', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'skipped'), ['900:1:2', '900:1:3']);
  assert.equal(keysOf(events, 'ayahSkipped').length, 0);
});

test('starting at a later ayah of the session leaves the ayahs before it unrecited, with no mark (#61)', () => {
  const { events, session } = runScript([{ say: AYAH_2 }, PAUSE, { say: AYAH_3 }]);
  assert.deepEqual(keysOf(events, 'skipped'), []);
  assert.equal(events.filter((event) => event.type === 'ayahSkipped').length, 0);
  assert.deepEqual(keysOf(events, 'revealed'), ALL_KEYS.slice(4));
  assert.equal(session.tracker.words.find((tracked) => tracked.wordKey === '900:1:1')?.state, 'notRecited');
});

test('three or more skipped words are an ayah jump, anchored by three matched words', () => {
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_3 }]);
  assert.equal(events.filter((event) => event.type === 'ayahSkipped').length, 1);
  assert.deepEqual(keysOf(events, 'skipped'), ['900:2:1', '900:2:2', '900:2:3']);
  assert.deepEqual(keysOf(events, 'revealed').slice(-4), ['900:3:1', '900:3:2', '900:3:3', '900:3:4']);
});

for (const back of [1, 2, 3]) {
  test(`repeating the previous ${back} word(s) is a restart, never an error`, () => {
    const repeated = AYAH_1.slice(3 - back, 3);
    const { events } = runScript([{ say: [...AYAH_1.slice(0, 3), ...repeated, word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
    assert.deepEqual(keysOf(events, 'revealed').slice(0, 4), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
    assert.equal(keysOf(events, 'restart').length, 1);
    assert.deepEqual(problems(events).filter((event) => !event.includes('restart')), []);
  });
}

test('restarting the ayah from its first word after a pause is a restart', () => {
  const fromStart = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2.slice(0, 2) }, PAUSE, { say: AYAH_2 }, PAUSE, { say: AYAH_3 }]);
  assert.deepEqual(keysOf(fromStart.events, 'revealed'), ALL_KEYS);
  assert.equal(keysOf(fromStart.events, 'restart').length, 1);
  assert.deepEqual(problems(fromStart.events).filter((event) => !event.includes('restart')), []);
});

test('a stutter (part of a word, then the whole word) reports nothing', () => {
  const { events } = runScript([{ say: ['ق u', ...AYAH_1] }, PAUSE, { say: ['م a', ...AYAH_2] }]);
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 7), ALL_KEYS.slice(0, 7));
  assert.deepEqual(problems(events), []);
});

test('an added word between two words is reported after the first of them', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ u غ ث', word(1, 3), word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  const added = events.filter((event) => event.type === 'added');
  assert.equal(added.length, 1);
  assert.equal(added[0]?.type === 'added' ? added[0].afterWordKey : null, '900:1:2');
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 4), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
  assert.equal(events.filter((event) => event.type === 'addedCleared').length, 0);
});

// The added word cleared by a restart, as an `addedCleared` for the word before it
function clearedAfter(events: WordEvent[]): string[] {
  return events.filter((event) => event.type === 'addedCleared').map((event) => (event.type === 'addedCleared' ? event.afterWordKey : ''));
}

test('words of another surah said, then the ayah said again right, clears the added mark (the owner\'s An-Nās take)', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ u غ ث', 'ض a ث ظ', 'غ i ظ'] }, PAUSE, { say: AYAH_1 }, PAUSE, { say: AYAH_2 }]);
  // One slip, one mark: the expected word shown red at once, no + left after the word before it
  assert.deepEqual(events.filter((event) => event.type === 'differentSaid').map((event) => ('wordKey' in event ? event.wordKey : '')), ['900:1:3']);
  assert.equal(events.filter((event) => event.type === 'added').length, clearedAfter(events).length);
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 4), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
});

test('an added word between two words, then the ayah said again right, clears the added mark', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ u غ ث', word(1, 3), word(1, 4)] }, PAUSE, { say: AYAH_1 }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(clearedAfter(events), ['900:1:2']);
});

// The words shown as a different word said (differentSaid)
function differentSaid(events: WordEvent[]): string[] {
  return events.filter((event) => event.type === 'differentSaid').map((event) => (event.type === 'differentSaid' ? event.wordKey : ''));
}

test('a different word said straight on, then a pause, is shown at once on the expected word and fixed when said right (the owner\'s An-Nās take)', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ غ ث ض'] }, PAUSE, { say: AYAH_1 }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(differentSaid(events), ['900:1:3']);
  const fixed = events.filter((event) => event.type === 'revealed' && event.corrected).map((event) => ('wordKey' in event ? event.wordKey : ''));
  assert.deepEqual(fixed, ['900:1:3']);
  assert.deepEqual(keysOf(events, 'wrong'), []);
});

test('reading along, a different word is shown at once even when the learner goes straight on with other words (no pause)', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), 'ظ غ ث ض', 'ض ث ظ غ', 'غ ظ ض ث'] }, PAUSE, { say: AYAH_1 }, PAUSE, { say: AYAH_2 }]);
  const shown = events.find((event) => event.type === 'differentSaid');
  const pauseStarts = events.find((event) => event.type === 'restart')?.atMs ?? Infinity;
  assert.equal(shown?.type === 'differentSaid' ? shown.wordKey : null, '900:1:3');
  assert.ok((shown?.atMs ?? Infinity) < pauseStarts, 'shown before the learner went back');
});

test('going back, a different word said between two words said right is marked, and fixed when said right again', () => {
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: [word(1, 1), word(1, 2), 'ظ غ ث ض', word(1, 4)] }, PAUSE, { say: AYAH_1 }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'wrong'), ['900:1:3']);
  const fixed = events.filter((event) => event.type === 'revealed' && event.corrected).map((event) => ('wordKey' in event ? event.wordKey : ''));
  assert.deepEqual(fixed, ['900:1:3']);
});

test('sounds that fit no word after a pause (talk, a noise) are not shown as a different word', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2)] }, PAUSE, { say: ['ظ غ ث ض'] }, PAUSE, { say: AYAH_1.slice(2) }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(differentSaid(events), []);
});

test('a different word in place of the expected one is marked wrong and the cursor moves on', () => {
  const { events } = runScript([{ say: [word(1, 1), 'ظ a غ ض', word(1, 3), word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'wrong'), ['900:1:2']);
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 3), ['900:1:1', '900:1:3', '900:1:4']);
});

test('repeating a skipped word corrects it', () => {
  const { events } = runScript([{ say: [word(1, 1), word(1, 2), word(1, 4)] }, PAUSE, { say: [word(1, 3), word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'skipped'), ['900:1:3']);
  const corrected = events.filter((event) => event.type === 'revealed' && event.corrected);
  assert.deepEqual(corrected.map((event) => ('wordKey' in event ? event.wordKey : '')), ['900:1:3']);
});

test('a revealed word said again in a restart keeps its newest saying for re-scoring', () => {
  const { session } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2 }, PAUSE, { say: AYAH_2 }, PAUSE, { say: AYAH_3 }]);
  const firstOfAyah2 = session.tracker.words.find((tracked) => tracked.wordKey === '900:2:1');
  const firstOfAyah1 = session.tracker.words.find((tracked) => tracked.wordKey === '900:1:1');
  assert.equal(firstOfAyah2?.retaken, true);
  assert.equal(firstOfAyah1?.retaken, false);
  assert.ok((firstOfAyah2?.attempt ?? -1) > (firstOfAyah1?.attempt ?? -1));
});

// Three ayahs where the last two open with the same word, as 105:1–2 (أَلَمْ) and 109:3–4 (وَلَآ) do
const SHARED_OPENING = 'و a ل aa';
const TWIN_AYAHS: string[][] = [
  ['ق u ل', 'ه u و a', 'ر a ب i'],
  [SHARED_OPENING, 'ء a ن ت u م', 'ع aa ب i د uu ن a'],
  [SHARED_OPENING, 'ء a ن aa', 'ع aa ب i د u ں', 'م a ع a ب a د'],
];
const DIFFERENT_WORD = 'ظ a غ ض';

// Session ayahs for TWIN_AYAHS (keys 901:a:w)
function twinAyahs(): SessionAyahInput[] {
  return TWIN_AYAHS.map((words, ayahIndex) => ({
    key: `901:${ayahIndex + 1}`,
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map((names, wordIndex) => ({ wordKey: `901:${ayahIndex + 1}:${wordIndex + 1}`, part: 1, partCount: 1, units: ids(names) })),
  }));
}

// The tracked word with this key
function trackedWord(session: RecitationSession, wordKey: string) {
  return session.tracker.words.find((tracked) => tracked.wordKey === wordKey);
}

test('restarting an ayah that opens like the next one is matched to the ayah said, not the nearer one', () => {
  const [first = [], second = [], third = []] = TWIN_AYAHS;
  const { session } = runScript([{ say: first }, PAUSE, { say: second }, PAUSE, { say: third.slice(0, 3) }, PAUSE, { say: second }, PAUSE, { say: third.slice(3) }], { ayahs: twinAyahs() });
  assert.equal(trackedWord(session, '901:2:1')?.retaken, true);
  assert.equal(trackedWord(session, '901:3:1')?.retaken, false);
});

test('saying only the wrong first word of an ayah fixes it, even when the next ayah opens with the same word', () => {
  const [first = [], second = [], third = []] = TWIN_AYAHS;
  const script = [{ say: first }, PAUSE, { say: [DIFFERENT_WORD, ...second.slice(1)] }, PAUSE, { say: third.slice(0, 3) }, PAUSE, { say: [SHARED_OPENING] }, PAUSE, { say: third.slice(3) }];
  const { events, session } = runScript(script, { ayahs: twinAyahs() });
  assert.deepEqual(keysOf(events, 'wrong'), ['901:2:1']);
  const corrected = events.filter((event) => event.type === 'revealed' && event.corrected);
  assert.deepEqual(corrected.map((event) => ('wordKey' in event ? event.wordKey : '')), ['901:2:1']);
  assert.equal(trackedWord(session, '901:3:1')?.retaken, false);
});

test('a slip in the last ayah can still be fixed by saying it again before the session completes', () => {
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2 }, PAUSE, { say: [DIFFERENT_WORD, ...AYAH_3.slice(1)] }, PAUSE, { say: AYAH_3 }]);
  assert.deepEqual(keysOf(events, 'wrong'), ['900:3:1']);
  const corrected = events.filter((event) => event.type === 'revealed' && event.corrected);
  assert.deepEqual(corrected.map((event) => ('wordKey' in event ? event.wordKey : '')), ['900:3:1']);
  assert.equal(events.filter((event) => event.type === 'sessionComplete').length, 1);
});

// Runs a script without ending the take (the learner stays on the screen), returning the session and its last time
function runOpenTake(script: { say: string[] } | { pauseMs: number }, more: ({ say: string[] } | { pauseMs: number })[]): { session: RecitationSession; events: WordEvent[]; endMs: number } {
  const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'standard', tempo: 'tadwir', ayahs: runScriptAyahs() });
  const chunks = chunksOf(scriptTokens([script, ...more]));
  const events = chunks.map((chunk) => ({ ...chunk, isFinal: false })).flatMap((chunk) => session.pushChunk(chunk));
  return { session, events, endMs: chunks.at(-1)?.endMs ?? 0 };
}

test('after the last word the session completes once the learner stops, later while a slip can still be fixed', () => {
  const clean = runOpenTake({ say: AYAH_1 }, [PAUSE, { say: AYAH_2 }, PAUSE, { say: AYAH_3 }]);
  assert.equal(clean.events.filter((event) => event.type === 'sessionComplete').length, 0);
  assert.equal(clean.session.tracker.isQuietAtEnd(clean.endMs), true);
  assert.equal(clean.session.tracker.slipInReach(), false);
  assert.equal(clean.session.tracker.completeIfQuiet(clean.endMs, 0).length, 1);

  const slipped = runOpenTake({ say: AYAH_1 }, [PAUSE, { say: AYAH_2 }, PAUSE, { say: [DIFFERENT_WORD, ...AYAH_3.slice(1)] }]);
  assert.equal(slipped.session.tracker.slipInReach(), true);
  assert.deepEqual(slipped.session.tracker.completeIfQuiet(slipped.endMs, 4000), []);
  assert.equal(slipped.session.tracker.completeIfQuiet(slipped.endMs + 4000, 4000).length, 1);
});

test('a word heard with half its sounds right is shown and left to the Scorer, not marked a different word', () => {
  const { events, session } = runScript([{ say: [word(1, 1), word(1, 2), 'ر a ف u', word(1, 4)] }, PAUSE, { say: AYAH_2 }]);
  assert.deepEqual(keysOf(events, 'wrong'), []);
  assert.equal(trackedWord(session, '900:1:3')?.state, 'revealed');
});

test('a skipped word followed by a badly heard one does not hold the Tracker: the gap is shown plainly', () => {
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2 }, PAUSE, { say: ['ش u ز', ...AYAH_3.slice(2)] }]);
  assert.deepEqual(keysOf(events, 'skipped'), []);
  assert.ok(keysOf(events, 'revealed').includes('900:3:1'));
  assert.deepEqual(keysOf(events, 'wrong'), ['900:3:2']);
  assert.equal(events.filter((event) => event.type === 'sessionComplete').length, 1);
});

test('after the isti\'ādha, garbled sound over the optional Bismillah is let go: the ayah follows without marks', () => {
  const ayahs = buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 1, toAyah: 3 }], sampleLookup());
  const { events } = runScript([{ say: ISTIADHA }, PAUSE, { say: ['ب i ق', ...AYAH_1] }, PAUSE, { say: AYAH_2 }], { ayahs });
  assert.deepEqual(keysOf(events, 'revealed').filter((key) => key.startsWith('900:1:')), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
  assert.deepEqual(problems(events).filter((event) => !event.includes('restart')), []);
});

test('a lone repeat of a word the Scorer marked red is matched to it, ready to be scored again', () => {
  const [first = [], second = [], third = []] = TWIN_AYAHS;
  const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'standard', tempo: 'tadwir', ayahs: twinAyahs() });
  const before = scriptTokens([{ say: first }, PAUSE, { say: second }, PAUSE, { say: third.slice(0, 3) }]);
  for (const chunk of chunksOf(before).map((chunk) => ({ ...chunk, isFinal: false }))) session.pushChunk(chunk);
  const red = trackedWord(session, '901:2:1');
  session.tracker.setMarked(red?.index ?? -1, true);
  const startMs = (before.at(-1)?.lastMs ?? 0) + 4000;
  const after = scriptTokens([{ say: [SHARED_OPENING] }, PAUSE, { say: third.slice(3) }], startMs);
  for (const chunk of chunksOf(after).filter((chunk) => chunk.endMs > startMs - 320)) session.pushChunk(chunk);
  assert.equal(red?.retaken, true);
  assert.equal(trackedWord(session, '901:3:1')?.retaken, false);
});

test('a repeat only ever improves a word: red to clean is corrected, nothing gets worse', () => {
  assert.equal(retakeOutcome(undefined, 'red'), 'first');
  assert.equal(retakeOutcome('red', 'clean'), 'improved');
  assert.equal(retakeOutcome('red', 'amber'), 'improved');
  assert.equal(retakeOutcome('red', 'red'), 'unchanged');
  assert.equal(retakeOutcome('clean', 'red'), 'unchanged');
  assert.equal(retakeOutcome('red', 'unclear'), 'unchanged', 'a mumbled repeat does not clear red');
});

// A lookup over the sample surah plus a Bismillah at 1:1, for the prefix scenarios
function sampleLookup(): ReferenceLookup {
  const bismillah = ['ب i س م i', 'ل aa ه i', 'ر a ح م aa ن i', 'ر a ح ii م'];
  const ayahs = new Map<string, { key: string; words: { wordKey: string; part: number; partCount: number; units: number[] }[] }>();
  ayahs.set('1:1', { key: '1:1', words: bismillah.map((names, index) => ({ wordKey: `1:1:${index + 1}`, part: 1, partCount: 1, units: ids(names) })) });
  SAMPLE_AYAHS.forEach((words, ayahIndex) => {
    const key = `900:${ayahIndex + 1}`;
    ayahs.set(key, { key, words: words.map((names, wordIndex) => ({ wordKey: `${key}:${wordIndex + 1}`, part: 1, partCount: 1, units: ids(names) })) });
  });
  return { ayah: (key) => ayahs.get(key), startsWithHamzatWasl: () => false };
}

const ISTIADHA = ['ء a ع uu ذ u', 'ب i ل aa ه i', 'م i ن a', 'ش a ي ط aa ن i', 'ر a ج ii م'];
const BISMILLAH = ['ب i س م i', 'ل aa ه i', 'ر a ح م aa ن i', 'ر a ح ii م'];

test('starting straight at ayah 1 skips the optional prefixes: a Bismillah note, never red', () => {
  const ayahs = buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 1, toAyah: 3 }], sampleLookup());
  const { events } = runScript([{ say: AYAH_1 }, PAUSE, { say: AYAH_2 }], { ayahs });
  assert.deepEqual(keysOf(events, 'prefixSkipped'), ['900:0']);
  assert.deepEqual(keysOf(events, 'skipped'), []);
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 4), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
});

test('the Bismillah, when said, is revealed like an ayah', () => {
  const ayahs = buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 1, toAyah: 3 }], sampleLookup());
  const { events } = runScript([{ say: BISMILLAH }, PAUSE, { say: AYAH_1 }], { ayahs });
  assert.deepEqual(keysOf(events, 'revealed').slice(0, 5), ['900:0:1', '900:0:2', '900:0:3', '900:0:4', '900:1:1']);
  assert.deepEqual(keysOf(events, 'prefixSkipped'), []);
});

test('the isti\'ādha and the Bismillah are both consumed when said', () => {
  const ayahs = buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 1, toAyah: 3 }], sampleLookup());
  const { events } = runScript([{ say: ISTIADHA }, PAUSE, { say: BISMILLAH }, PAUSE, { say: AYAH_1 }], { ayahs });
  assert.deepEqual(keysOf(events, 'revealed').slice(5, 10), ['900:0:1', '900:0:2', '900:0:3', '900:0:4', '900:1:1']);
  assert.deepEqual(problems(events), []);
});

test('a custom range starting mid-surah takes an optional Bismillah that is never scored', () => {
  const ayahs = buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 2, toAyah: 3 }], sampleLookup(), false);
  assert.equal(ayahs[0]?.kind, 'bismillah');
  assert.equal(ayahs[0]?.scored, false);
  const { events } = runScript([{ say: AYAH_2 }], { ayahs });
  assert.deepEqual(keysOf(events, 'prefixSkipped'), []);
});

test('a breath pause mid-ayah starts a new run of words (they are scored as two runs)', () => {
  const { session } = runScript([{ say: [word(1, 1), word(1, 2)] }, PAUSE, { say: [word(1, 3), word(1, 4)] }]);
  const attempts = session.tracker.words.slice(0, 4).map((tracked) => tracked.attempt);
  assert.equal(attempts[0], attempts[1]);
  assert.equal(attempts[2], attempts[3]);
  assert.notEqual(attempts[1], attempts[2]);
});

// Runs two takes on one session; the second take's times start at secondTakeStartMs
function runTwoTakes(first: string[], second: string[], secondTakeStartMs: number): WordEvent[] {
  const fresh = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'standard', tempo: 'tadwir', ayahs: runScriptAyahs() });
  const events: WordEvent[] = [];
  fresh.startTake(0);
  for (const chunk of chunksOf(scriptTokens([{ say: first }]), 0)) events.push(...fresh.pushChunk(chunk));
  events.push(...fresh.finishTake(null));
  fresh.startTake(secondTakeStartMs);
  for (const chunk of chunksOf(scriptTokens([{ say: second }]))) events.push(...fresh.pushChunk(chunk));
  events.push(...fresh.finishTake(null));
  return events;
}

// The sample surah's session ayahs (no prefixes)
function runScriptAyahs(): ReturnType<typeof buildSessionAyahs> {
  return buildSessionAyahs(vocabulary, [{ surah: 900, fromAyah: 1, toAyah: 3 }], sampleLookup(), false).filter((ayah) => ayah.kind === 'ayah');
}

test('a take that ends mid-word, then a new take that says the word again, reveals it once', () => {
  const events = runTwoTakes([word(1, 1), word(1, 2), 'ر a'], [word(1, 3), word(1, 4)], 60_000);
  assert.deepEqual(keysOf(events, 'revealed'), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
  assert.deepEqual(problems(events), []);
});

test('after backgrounding, a new take resumes at the cursor', () => {
  const events = runTwoTakes(AYAH_1, AYAH_2, 120_000);
  assert.deepEqual(keysOf(events, 'revealed'), ALL_KEYS.slice(0, 7));
  assert.deepEqual(problems(events), []);
});

test('silence after a word escalates the stuck hint each further T_stuck, without marking anything wrong', () => {
  const { events } = runScript([{ say: [word(1, 1)] }], { trailingSilenceMs: 10_000 });
  const levels = events.filter((event) => event.type === 'stuck').map((event) => (event.type === 'stuck' ? event.level : 0));
  assert.deepEqual(levels, [1, 2, 3]);
  assert.ok(events.every((event) => event.type !== 'stuck' || event.wordKey === '900:1:2'));
  assert.deepEqual(problems(events), []);
});

test('foreign speech longer than 600 ms is reported and ignored', () => {
  const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'standard', tempo: 'tadwir', ayahs: runScriptAyahs() });
  const foreign = Array.from({ length: 12 }, (_, index) => ({ id: vocabulary.foreign, firstMs: 500 + index * 80, peakMs: 500 + index * 80, lastMs: 500 + index * 80, confidence: 0.9 }));
  const tokens = [...foreign, ...scriptTokens([{ say: AYAH_1 }], 2000)];
  const events: WordEvent[] = [];
  for (const chunk of chunksOf(tokens)) events.push(...session.pushChunk(chunk));
  assert.equal(events.filter((event) => event.type === 'nonQuranSpeech').length, 1);
  assert.deepEqual(keysOf(events, 'revealed'), ALL_KEYS.slice(0, 4));
});

test('a word heard in full previews at once, before the next word or a pause commits it', () => {
  const { events } = runScript([{ say: AYAH_1 }, { pauseMs: 2000 }, { say: AYAH_2 }]);
  const lastWordOfAyah = (type: WordEvent['type']) => events.find((event) => event.type === type && 'wordKey' in event && event.wordKey === '900:1:4');
  const preview = lastWordOfAyah('tentative');
  const commit = lastWordOfAyah('revealed');
  assert.ok(preview !== undefined && commit !== undefined, 'both a preview and a commit');
  const timeOf = (event: WordEvent) => ('atMs' in event ? event.atMs : Number.NaN);
  assert.ok(timeOf(preview) < timeOf(commit), `preview at ${timeOf(preview)} ms, commit at ${timeOf(commit)} ms`);
  assert.ok(events.indexOf(preview) < events.indexOf(commit));
  assert.deepEqual(problems(events), []);
});

test('a word previews only once', () => {
  const { events } = runScript([{ say: AYAH_1 }]);
  const previews = events.filter((event) => event.type === 'tentative').map((event) => ('wordKey' in event ? event.wordKey : ''));
  assert.equal(new Set(previews).size, previews.length);
});

// Scores a take of TWIN_AYAHS as the app does, whose decoded tokens follow `said` while the model's heads follow
// `heard` (the same number of units, so the same times): the decoder can spell a word a little off where the heads,
// the model's full output, say the word
function scoredTwinTake(said: ScriptPart[], heard: ScriptPart[] = said): RecitationSession {
  // At Strict (the `balanced` set), so a one-sound slip in these scripted heads is marked and repeats can be followed
  const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'strict', tempo: 'tadwir', ayahs: twinAyahs() });
  const chunks = chunksOf(scriptTokens(said));
  const head = headSaying(scriptTokens(heard), chunks.at(-1)?.endMs ?? 0);
  const heads: TakeHeads = { logProbs: head, inter1: head, timing: null };
  session.startTake(0, heads);
  for (const chunk of chunks) {
    session.pushChunk(chunk);
    session.scoreSettledRuns(heads);
  }
  session.finishTake(heads);
  return session;
}

// The verdict a scored take ends with for one word
function verdictOf(session: RecitationSession, wordKey: string): string | undefined {
  return [...session.results.values()].find((result) => result.wordKey === wordKey)?.verdict;
}

// TWIN_AYAHS with one word of ayah 2 said differently, then (after ayah 3's first words) that word said again alone
function sayAgainScript(slipAt: number, slip: string, repeat: string): ScriptPart[] {
  const [first = [], second = [], third = []] = TWIN_AYAHS;
  const withSlip = second.map((names, index) => (index === slipAt ? slip : names));
  return [{ say: first }, PAUSE, { say: withSlip }, PAUSE, { say: third.slice(0, 3) }, PAUSE, { say: [repeat] }, PAUSE, { say: third.slice(3) }];
}

test('a marked word said again is judged like a first saying: the same slip keeps the mark, the word said right clears it', () => {
  const slip = 'و i ل aa';
  const marked = verdictOf(scoredTwinTake(sayAgainScript(0, slip, slip)), '901:2:1');
  assert.ok(marked === 'red' || marked === 'amber', `the slip said twice keeps its mark (${marked})`);
  assert.equal(verdictOf(scoredTwinTake(sayAgainScript(0, slip, SHARED_OPENING)), '901:2:1'), 'clean');
});

test('every saying counts with instant scoring: a better one corrects, the latest replaces, a grey one never does', () => {
  assert.equal(latestSayingOutcome(undefined, 'clean'), 'first');
  assert.equal(latestSayingOutcome('red', 'clean'), 'improved');
  assert.equal(latestSayingOutcome('amber', 'clean'), 'improved');
  assert.equal(latestSayingOutcome('clean', 'red'), 'replaced');
  assert.equal(latestSayingOutcome('amber', 'amber'), 'replaced');
  assert.equal(latestSayingOutcome('red', 'unclear'), 'unchanged', 'could not hear clearly: the last verdict stays');
});

test('a green word said again with a slip is marked, as a teacher would: the latest saying counts', () => {
  const word = TWIN_AYAHS[1]?.[1] ?? '';
  const slip = 'ء a ن ر u م';
  assert.equal(verdictOf(scoredTwinTake(sayAgainScript(1, word, word)), '901:2:2'), 'clean');
  const marked = verdictOf(scoredTwinTake(sayAgainScript(1, word, slip)), '901:2:2');
  assert.ok(marked === 'red' || marked === 'amber', `said right, then with a slip: marked (${marked})`);
});

test('a correct repeat the decoder spelled well off still clears a marked word, because the model heard the word', () => {
  const word = TWIN_AYAHS[1]?.[1] ?? '';
  const slip = 'ء a ن ر u م';
  const spelledOff = 'ء i ن ت a ب';
  const said = sayAgainScript(1, slip, spelledOff);
  const heard = sayAgainScript(1, slip, word);
  const marked = verdictOf(scoredTwinTake(sayAgainScript(1, slip, slip)), '901:2:2');
  assert.ok(marked === 'red' || marked === 'amber', `the slip is marked (${marked})`);
  assert.equal(verdictOf(scoredTwinTake(said, heard), '901:2:2'), 'clean');
  assert.equal(verdictOf(scoredTwinTake(said, said), '901:2:2'), marked, 'the model heard those other sounds too: the mark stays');
});

test('repeating an ayah again and again behind the cursor never raises a stuck hint', () => {
  const repeats = [PAUSE, { say: AYAH_1 }, { pauseMs: 300 }, { say: AYAH_1 }, { pauseMs: 300 }, { say: AYAH_1 }, { pauseMs: 300 }, { say: AYAH_1 }];
  const { events } = runScript([{ say: AYAH_1 }, ...repeats], { trailingSilenceMs: 1500 });
  assert.equal(events.filter((event) => event.type === 'stuck').length, 0);
  assert.equal(keysOf(events, 'restart').length > 0, true);
});
