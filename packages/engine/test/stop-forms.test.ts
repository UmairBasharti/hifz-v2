// Stopping and joined forms from the written word (ALIGNMENT_ENGINE §6.3, MASTER_PLAN #1, #6): the reader of the Uthmani
// ending, the rules on real words, and scored sessions where a correct stop must stay clean and a slip must not
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionAyahInput } from '../src/types.ts';
import { writtenJoinedEndings, writtenStopForm } from '../src/variants.ts';
import { readWrittenEnding } from '../src/written.ts';
import { ids, runScoredScript, vocabulary } from './support.ts';

// Units as space-separated names, for readable assertions
function named(units: readonly number[] | null): string {
  return units === null ? 'none' : units.map((unit) => vocabulary.names[unit]).join(' ');
}

// The stopping form of a word given its waṣl units (as the reference writes it inside an ayah) and its text
function stopOf(waslUnits: string, text: string, beforeHamzatWasl = false): string {
  return named(writtenStopForm(vocabulary, ids(waslUnits), readWrittenEnding(text), beforeHamzatWasl));
}

test('the written ending is read from the last pronounced letter and the stop sign after the word', () => {
  assert.deepEqual(readWrittenEnding('أَسْفَارًۢا ۚ'), { kind: 'tanwin', vowel: 'a', taMarbuta: false, consonant: null, joinedIntoNext: false, stopSign: 'stop' });
  assert.equal(readWrittenEnding('فَإِنَّهُۥ').kind, 'sila');
  assert.equal(readWrittenEnding('كَذَّبُوا۟').kind, 'long', 'the silent alif after the wāw is passed over');
  assert.equal(readWrittenEnding('لَّـٰكِنَّا۠').kind, 'long', 'an alif said only at a stop');
  assert.deepEqual(readWrittenEnding('مِن'), { kind: 'consonant', vowel: null, taMarbuta: false, consonant: 'ن', joinedIntoNext: true, stopSign: null });
  assert.equal(readWrittenEnding('لَمْ').joinedIntoNext, false);
  assert.equal(readWrittenEnding('ٱلتَّوْرَىٰةَ').taMarbuta, true);
  assert.equal(readWrittenEnding('لِلْمُتَّقِينَ ۙ').stopSign, 'noStop');
});

test('stopping forms undo the join: iqlāb, idghām, ikhfāʾ, ṣila, a shortened long vowel, tāʾ marbūṭa', () => {
  assert.equal(stopOf('ء a س ف aa ر a م', 'أَسْفَارًۢا ۚ'), 'ء a س ف aa ر aa');
  assert.equal(stopOf('ه u د a', 'هُدًۭى'), 'ه u د aa');
  assert.equal(stopOf('ن uu ح u ن i', 'نُوحٌ', true), 'ن uu ح');
  assert.equal(stopOf('ي a ه د i', 'يَهْدِى'), 'ي a ه د ii');
  assert.equal(stopOf('ف a ء i ن a ه uu', 'فَإِنَّهُۥ'), 'ف a ء i ن a ه');
  assert.equal(stopOf('ء i ں', 'إِن'), 'ء i ن');
  assert.equal(stopOf('م i', 'مِن'), 'م i ن');
  assert.equal(stopOf('ت a و ر aa ت a', 'ٱلتَّوْرَىٰةَ'), 'ت a و ر aa ه');
  assert.equal(stopOf('ل a م', 'لَمْ'), 'none', 'already the stopping form');
});

test('the joined ending of an ayah\'s last word brings back only its own vowel, with the nūn the next word calls for', () => {
  const ending = readWrittenEnding('أَحَدٌ');
  const beforeAllah = writtenJoinedEndings(vocabulary, ids('ء a ح a د'), ending, { units: ids('ء a ل aa ه u'), startsWithHamzatWasl: true });
  assert.deepEqual(beforeAllah.map(named), ['ء a ح a د u ن i']);
  const beforeLam = writtenJoinedEndings(vocabulary, ids('ء a ح a د'), ending, { units: ids('ل a م'), startsWithHamzatWasl: false });
  assert.deepEqual(beforeLam.map(named), ['ء a ح a د u'], 'idghām before ل; never another vowel');
  const vowelEnding = writtenJoinedEndings(vocabulary, ids('ت a ع م a ل uu ن'), readWrittenEnding('تَعْمَلُونَ'), { units: ids('ي aa'), startsWithHamzatWasl: false });
  assert.deepEqual(vowelEnding.map(named), ['ت a ع م a ل uu ن a']);
});

// 62:5, words 9–13: ٱلْحِمَارِ يَحْمِلُ أَسْفَارًۢا ۚ بِئْسَ مَثَلُ, with or without the written text
function asfaranAyah(withText: boolean): SessionAyahInput[] {
  const words: [string, string][] = [['ل ح i م aa ر i', 'ٱلْحِمَارِ'], ['ي a ح م i ل u', 'يَحْمِلُ'], ['ء a س ف aa ر a م', 'أَسْفَارًۢا ۚ'], ['ب i ء س a', 'بِئْسَ'], ['م a ث a ل u', 'مَثَلُ']];
  return [{
    key: '962:5',
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map(([units, text], index) => ({ wordKey: `962:5:${index + 1}`, part: 1, partCount: 1, units: ids(units), startsWithHamzatWasl: index === 0, ...(withText ? { text } : {}) })),
  }];
}

// The verdict the session gave a word
function verdictOf(session: ReturnType<typeof runScoredScript>['session'], wordKey: string): string | undefined {
  return [...session.results.values()].find((result) => result.wordKey === wordKey)?.verdict;
}

const BEFORE_STOP = ['ل ح i م aa ر i', 'ي a ح م i ل u'];
const AFTER_STOP = ['ب i ء س a', 'م a ث a ل u'];

test('a short stop at أَسْفَارًۢا said as "asfārā" is clean; with the units alone it was flagged (62:5)', () => {
  const script = [{ say: [...BEFORE_STOP, 'ء a س ف aa ر aa'] }, { pauseMs: 400 }, { say: AFTER_STOP }];
  const withText = runScoredScript(script, { ayahs: asfaranAyah(true), strictness: 'strict' });
  assert.equal(verdictOf(withText.session, '962:5:3'), 'clean', 'clean even at Strict');
  const unitsOnly = runScoredScript(script, { ayahs: asfaranAyah(false), strictness: 'strict' });
  assert.notEqual(verdictOf(unitsOnly.session, '962:5:3'), 'clean', 'without the text the stop is mistaken for a slip');
});

test('أَسْفَارًۢا joined to the next word is clean too, and a wrong vowel is not hidden by the stopping form', () => {
  const joined = runScoredScript([{ say: [...BEFORE_STOP, 'ء a س ف aa ر a م', ...AFTER_STOP] }], { ayahs: asfaranAyah(true), strictness: 'strict' });
  assert.equal(verdictOf(joined.session, '962:5:3'), 'clean');
  const slip = runScoredScript([{ say: [...BEFORE_STOP, 'ء a س ف aa ر i م', ...AFTER_STOP] }], { ayahs: asfaranAyah(true), strictness: 'strict' });
  assert.notEqual(verdictOf(slip.session, '962:5:3'), 'clean', 'the slip still shows (amber or red by its strength, O1)');
});

test('the hifz gate passes أَسْفَارًۢا said in its stopping form; the final-vowel rule alone failed it as a different word (62:5, 2026-11-27)', () => {
  const script = [{ say: [...BEFORE_STOP, 'ء a س ف aa ر aa'] }, { pauseMs: 1200 }, { say: AFTER_STOP }, { pauseMs: 1200 }];
  const { events } = runScoredScript(script, { ayahs: asfaranAyah(true), gate: 'normal' });
  const tries = events.flatMap((event) => (event.type === 'gateTry' && event.wordKey === '962:5:3' ? [`${event.verdict}${event.reason === undefined ? '' : ` ${event.reason}`}`] : []));
  assert.deepEqual(tries, ['pass']);
});
