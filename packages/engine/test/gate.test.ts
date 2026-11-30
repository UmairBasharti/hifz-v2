// The hifz gate (ALIGNMENT_ENGINE §11, the help ladder of 2026-11-29) as scripted token streams: tries judged at the
// word, the ladder per level for wrong tries, silence and the Hint button, the luqma, the Strict ending, "I said it
// right", and restarts that are not tries
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HifzLevel } from '../src/gate.ts';
import { RecitationSession } from '../src/session.ts';
import type { SessionAyahInput, WordEvent } from '../src/types.ts';
import type { CtcHead } from '../src/ctc.ts';
import { chunksOf, headSaying, ids, keysOf, runScoredScript, SAMPLE_AYAHS, sampleSessionAyahs, sampleWord as word, scriptTokens, testCalibration, vocabulary } from './support.ts';
import type { ScriptPart } from './support.ts';

const AYAH_1 = SAMPLE_AYAHS[0] ?? [];
const PAUSE = { pauseMs: 1200 };
const WRONG = 'ظ a غ ض';
const STRICTNESS: Record<HifzLevel, 'lenient' | 'standard' | 'strict'> = { easy: 'lenient', normal: 'standard', strict: 'strict' };

// A session over the sample surah in the hifz gate at a level
function gateSession(level: HifzLevel): RecitationSession {
  return new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: STRICTNESS[level], tempo: 'tadwir', ayahs: sampleSessionAyahs(), gate: { level } });
}

// Feeds a script to a session without ending the take (the learner stays on the screen) and returns the events
function feed(session: RecitationSession, script: ScriptPart[]): WordEvent[] {
  return chunksOf(scriptTokens(script)).map((chunk) => ({ ...chunk, isFinal: false })).flatMap((chunk) => session.pushChunk(chunk));
}

// The gate tries, as "wordKey pass" or "wordKey fail reason"
function tries(events: WordEvent[]): string[] {
  return events.flatMap((event) => (event.type === 'gateTry' ? [`${event.wordKey} ${event.verdict}${event.reason === undefined ? '' : ` ${event.reason}`}`] : []));
}

// A script that says the first word, then `count` wrong words, each after a pause
function wrongTries(count: number): ScriptPart[] {
  return [{ say: [word(1, 1)] }, ...Array.from({ length: count }, () => [PAUSE, { say: [WRONG] }]).flat(), PAUSE];
}

test('each word said passes at the word and shows, with no marks', () => {
  const events = feed(gateSession('normal'), [{ say: AYAH_1 }, PAUSE]);
  assert.deepEqual(tries(events), ['900:1:1 pass', '900:1:2 pass', '900:1:3 pass', '900:1:4 pass']);
  assert.deepEqual(keysOf(events, 'revealed'), ['900:1:1', '900:1:2', '900:1:3', '900:1:4']);
  assert.deepEqual(keysOf(events, 'wrong').concat(keysOf(events, 'skipped')), []);
});

test('a different word fails the try and the word stays hidden; saying it then passes', () => {
  const events = feed(gateSession('normal'), [{ say: [word(1, 1)] }, PAUSE, { say: [WRONG] }, PAUSE, { say: [word(1, 2), word(1, 3)] }, PAUSE]);
  assert.deepEqual(tries(events), ['900:1:1 pass', '900:1:2 fail differentWord', '900:1:2 pass', '900:1:3 pass']);
  const fail = events.find((event) => event.type === 'gateTry' && event.verdict === 'fail');
  assert.equal(fail?.type === 'gateTry' ? fail.triesLeft : -1, 2, 'three tries before the qari says the word');
  assert.deepEqual(keysOf(events, 'revealed'), ['900:1:1', '900:1:2', '900:1:3']);
});

test('saying the next word with this one left out fails it as skipped; the app does not move on', () => {
  const session = gateSession('normal');
  const events = feed(session, [{ say: [word(1, 1), word(1, 3), word(1, 4)] }, PAUSE]);
  assert.deepEqual(tries(events), ['900:1:1 pass', '900:1:2 fail skipped']);
  assert.equal(session.tracker.words[session.tracker.cursor]?.wordKey, '900:1:2');
});

// The help given at a word, in order: "nudge", "show", "note", "luqma"
function helpAt(events: WordEvent[], wordKey: string): string[] {
  return events.flatMap((event) => {
    if (event.type === 'gateHelp' && event.wordKey === wordKey) return [event.step];
    if (event.type === 'luqma' && event.wordKeys[0] === wordKey) return ['luqma'];
    return [];
  });
}

// Feeds a script followed by a long silence, as a learner who stops and waits
function feedThenSilence(session: RecitationSession, script: ScriptPart[], silenceMs: number): WordEvent[] {
  return chunksOf(scriptTokens(script), silenceMs).map((chunk) => ({ ...chunk, isFinal: false })).flatMap((chunk) => session.pushChunk(chunk));
}

test('the help ladder on wrong tries: Easy nudge, show, luqma; Normal try again, nudge, luqma; Strict try again twice, then luqma (2026-11-29)', () => {
  const expected: Record<HifzLevel, string[]> = { easy: ['nudge', 'show', 'luqma'], normal: ['nudge', 'luqma'], strict: ['luqma'] };
  for (const level of ['easy', 'normal', 'strict'] as const) {
    const events = feed(gateSession(level), wrongTries(3));
    assert.deepEqual(helpAt(events, '900:1:2'), expected[level], level);
    assert.equal(tries(events).filter((entry) => entry === '900:1:2 fail differentWord').length, 3, level);
    assert.equal(keysOf(events, 'revealed').includes('900:1:2'), false, `${level}: the word waits to be said`);
  }
});

test('Strict ends gently at its first luqma; Easy and Normal never end', () => {
  const strict = feed(gateSession('strict'), wrongTries(3));
  assert.deepEqual(keysOf(strict, 'needsPractice'), ['900:1:2']);
  assert.equal(strict.filter((event) => event.type === 'sessionComplete').length, 1);
  for (const level of ['easy', 'normal'] as const) assert.deepEqual(keysOf(feed(gateSession(level), wrongTries(9)), 'needsPractice'), [], level);
});

test('after a luqma the learner says the word once: said, it passes; wrong again, it is shown and the app moves on', () => {
  const said = feed(gateSession('normal'), [...wrongTries(3), { say: [word(1, 2)] }, PAUSE]);
  assert.ok(tries(said).includes('900:1:2 pass'));
  assert.ok(keysOf(said, 'revealed').includes('900:1:2'));
  const session = gateSession('normal');
  const wrongAgain = feed(session, wrongTries(4));
  assert.deepEqual(keysOf(wrongAgain, 'gateShown'), ['900:1:2']);
  assert.equal(session.tracker.words[session.tracker.cursor]?.wordKey, '900:1:3');
});

test('the Hint button climbs one step at a time, and in Strict goes straight to the luqma that ends the session', () => {
  const easy = gateSession('easy');
  feed(easy, [{ say: [word(1, 1)] }, PAUSE]);
  const steps = [easy.gateHint(), easy.gateHint(), easy.gateHint(), easy.gateHint()].map((events) => helpAt(events, '900:1:2').join(''));
  assert.deepEqual(steps, ['nudge', 'show', 'luqma', ''], 'one step each, nothing past the luqma');
  const strict = gateSession('strict');
  feed(strict, [{ say: [word(1, 1)] }, PAUSE]);
  const hinted = strict.gateHint();
  assert.deepEqual(helpAt(hinted, '900:1:2'), ['luqma']);
  assert.deepEqual(keysOf(hinted, 'needsPractice'), ['900:1:2']);
});

test('a long silence: Easy climbs the ladder, Strict gives no help by itself, only the note to tap Hint', () => {
  const easy = feedThenSilence(gateSession('easy'), [{ say: [word(1, 1)] }], 14_000);
  assert.deepEqual(helpAt(easy, '900:1:2'), ['nudge', 'show', 'luqma']);
  assert.equal(easy.filter((event) => event.type === 'stuck').length, 0, 'no read-along stuck events in the gate');
  const strict = feedThenSilence(gateSession('strict'), [{ say: [word(1, 1)] }], 14_000);
  assert.deepEqual(helpAt(strict, '900:1:2'), ['note']);
  assert.deepEqual(keysOf(strict, 'needsPractice'), []);
});

test('"I said it right" passes the word after a fail in Easy and Normal, and is refused in Strict', () => {
  const normal = gateSession('normal');
  feed(normal, wrongTries(1));
  const overridden = normal.saidItRight();
  assert.deepEqual(overridden.map((event) => event.type), ['gateOverride', 'revealed']);
  assert.equal(normal.tracker.words[normal.tracker.cursor]?.wordKey, '900:1:3');
  assert.deepEqual(normal.saidItRight(), [], 'only right after a fail');
  const strict = gateSession('strict');
  feed(strict, wrongTries(1));
  assert.deepEqual(strict.saidItRight(), []);
});

test('going back to repeat earlier words for momentum is a restart, never a try', () => {
  const events = feed(gateSession('normal'), [{ say: [word(1, 1), word(1, 2)] }, PAUSE, { say: [word(1, 1), word(1, 2), word(1, 3)] }, PAUSE]);
  assert.deepEqual(tries(events), ['900:1:1 pass', '900:1:2 pass', '900:1:3 pass']);
  assert.equal(keysOf(events, 'restart').length, 1);
});

test('a word the Tracker accepts but the Scorer finds red stays hidden: the 62:8/9 swap fails the try', () => {
  const ayah = (key: string, words: [string, string][]): SessionAyahInput => ({ key, kind: 'ayah', optional: false, scored: true, words: words.map(([units, text], index) => ({ wordKey: `${key}:${index + 1}`, part: 1, partCount: 1, units: ids(units), text })) });
  const ayahs = [ayah('963:8', [['ب i م aa', 'بِمَا'], ['ك u ں ت u م', 'كُنتُمْ'], ['ت a ع م a ل uu ن', 'تَعْمَلُونَ']]), ayah('963:9', [['ء i ں', 'إِن'], ['ك u ں ت u م', 'كُنتُمْ'], ['ت a ع ل a م uu ن', 'تَعْلَمُونَ']])];
  const script = [{ say: ['ب i م aa', 'ك u ں ت u م', 'ت a ع م a ل uu ن'] }, PAUSE, { say: ['ء i ں', 'ك u ں ت u م', 'ت a ع م a ل uu ن'] }, PAUSE];
  const { events } = runScoredScript(script, { ayahs, strictness: 'standard', gate: 'normal' });
  assert.ok(tries(events).includes('963:9:3 fail differentWord'), tries(events).join(' | '));
  assert.equal(keysOf(events, 'revealed').includes('963:9:3'), false);
});

// A 20 ms timing head that holds one token from fromMs to toMs and is blank everywhere else
function timingHolding(token: number, fromMs: number, toMs: number, endMs: number): CtcHead {
  const classes = vocabulary.names.length;
  const frames = Math.ceil(endMs / 20) + 1;
  const values = new Float32Array(frames * classes).fill(Math.log(0.1 / (classes - 1)));
  for (let frame = 0; frame < frames; frame++) {
    const held = frame * 20 >= fromMs && frame * 20 < toMs;
    values[frame * classes + (held ? token : vocabulary.blank)] = Math.log(0.9);
  }
  return { frameMs: 20, frames, classes, values };
}

test('a held sound is not silence: the gate waits for the last sound of a word (تَرْمِيهِم بِحِجَارَةٍ, a held ghunna, 2026-11-27)', () => {
  // 105:4 as the owner said it: "tarmīhi", the mīm held 1.5 s before the model gives it a token, then بِحِجَارَةٍ
  const ayahs: SessionAyahInput[] = [{ key: '905:4', kind: 'ayah', optional: false, scored: true, words: [['ت a ر م ii ه i م', 'تَرْمِيهِم'], ['ب i ح i ج aa ر a ت i ں', 'بِحِجَارَةٍۢ']].map(([units, text], index) => ({ wordKey: `905:4:${index + 1}`, part: 1, partCount: 1, units: ids(units ?? ''), text: text ?? '' })) }];
  const script = [{ say: ['ت a ر م ii ه i'] }, { pauseMs: 1500 }, { say: ['م', 'ب i ح i ج aa ر a ت i ں'] }, PAUSE];
  const tokens = scriptTokens(script);
  const chunks = chunksOf(tokens).map((chunk) => ({ ...chunk, isFinal: false }));
  const endMs = chunks.at(-1)?.endMs ?? 0;
  const beforeHold = tokens[6];
  const held = tokens[7];
  const run = (timing: CtcHead | null) => {
    const session = new RecitationSession({ vocabulary, calibration: testCalibration(), strictness: 'standard', tempo: 'tadwir', ayahs, gate: { level: 'normal' } });
    const head = headSaying(tokens, endMs);
    const heads = { logProbs: head, inter1: head, timing };
    session.startTake(0, heads);
    return tries(chunks.flatMap((chunk) => [...session.pushChunk(chunk), ...session.scoreSettledRuns(heads)]));
  };
  const holding = timingHolding(held?.id ?? 0, (beforeHold?.lastMs ?? 0) + 40, held?.firstMs ?? 0, endMs);
  assert.deepEqual(run(holding), ['905:4:1 pass', '905:4:2 pass'], 'with the hold heard');
  assert.equal(run(null)[0], '905:4:1 fail differentWord', 'without it the word closed during the hold (the bug)');
});

// 18:14, words 13–16 as the owner said them: مِن دُونِهِۦٓ, a stutter "ʾilā", then إِلَـٰهًا and لَّقَدْ
const STUTTER_AYAH: SessionAyahInput[] = [{ key: '918:14', kind: 'ayah', optional: false, scored: true, words: [['م i ن', 'مِن'], ['د uu ن i ه ii', 'دُونِهِۦٓ'], ['ء i ل aa ه a', 'إِلَـٰهًۭا'], ['ل a ق a د', 'لَّقَدْ']].map(([units, text], index) => ({ wordKey: `918:14:${index + 1}`, part: 1, partCount: 1, units: ids(units ?? ''), text: text ?? '' })) }];
const STUTTER_SCRIPT = [{ say: ['م i ن', 'د uu ن i ه ii', 'ء i ل aa', 'ء i ل aa ه a', 'ل a ق a د'] }, PAUSE];

test('a stutter is no slip: "ʾilā ʾilāha" scores the word on its whole saying, and the gate passes it at once (Al-Kahf 18:14, 2026-11-27)', () => {
  const readAlong = runScoredScript(STUTTER_SCRIPT, { ayahs: STUTTER_AYAH });
  const verdict = [...readAlong.session.results.values()].find((result) => result.wordKey === '918:14:3')?.verdict;
  assert.notEqual(verdict, 'red', 'the stutter is dropped, not scored as missing sounds');
  const gate = runScoredScript(STUTTER_SCRIPT, { ayahs: STUTTER_AYAH, gate: 'normal' });
  assert.deepEqual(tries(gate.events).filter((entry) => entry.startsWith('918:14:3')), ['918:14:3 pass']);
});

test('a word whose own sounds repeat its opening is never taken for a stutter (سَلْسَبِيلًا)', () => {
  const ayahs: SessionAyahInput[] = [{ key: '976:18', kind: 'ayah', optional: false, scored: true, words: [['س a ل س a ب ii ل a', 'سَلْسَبِيلًا'], ['و a ي a ط uu ف u', 'وَيَطُوفُ']].map(([units, text], index) => ({ wordKey: `976:18:${index + 1}`, part: 1, partCount: 1, units: ids(units ?? ''), text: text ?? '' })) }];
  const script = [{ say: ['س a ل س a ب ii ل a', 'و a ي a ط uu ف u'] }, PAUSE];
  const gate = runScoredScript(script, { ayahs, gate: 'normal' });
  assert.deepEqual(tries(gate.events), ['976:18:1 pass', '976:18:2 pass']);
  const readAlong = runScoredScript(script, { ayahs });
  assert.equal([...readAlong.session.results.values()].find((result) => result.wordKey === '976:18:1')?.verdict, 'clean');
});
