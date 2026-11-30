// Look-alike words (ALIGNMENT_ENGINE §5.4, MASTER_PLAN #2): the stem rules, and a scored session where the 62:8/9 swap is
// caught by the nearby check alone (no Quran-wide list given)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearbyLookalike, withOwnEnding, wordStem } from '../src/lookalikes.ts';
import type { SessionAyahInput, WordEvent } from '../src/types.ts';
import { ids, runScoredScript, vocabulary } from './support.ts';

test('a stem drops the final vowel; nearby look-alikes are exactly two units apart and at least four long', () => {
  assert.deepEqual(wordStem(vocabulary, ids('ت a ع م a ل uu ن a')), ids('ت a ع م a ل uu ن'));
  assert.equal(nearbyLookalike(ids('ت a ع م a ل uu ن'), ids('ت a ع ل a م uu ن')), true, 'two consonants swapped');
  assert.equal(nearbyLookalike(ids('ت a ع م a ل uu ن'), ids('ت a ع م a ل uu')), false, 'one unit apart: a single edit, the Scorer\'s job');
  assert.equal(nearbyLookalike(ids('و a ل'), ids('ل a و')), false, 'too short');
  assert.deepEqual(withOwnEnding(vocabulary, ids('ت a ع ل a م uu ن'), ids('ت a ع م a ل uu ن a')), ids('ت a ع ل a م uu ن a'));
});

// Two ayahs ending like 62:8 and 62:9: بِمَا كُنتُمْ تَعْمَلُونَ, then إِن كُنتُمْ تَعْلَمُونَ
function twoEndings(): SessionAyahInput[] {
  const ayah = (key: string, words: [string, string][]): SessionAyahInput => ({
    key,
    kind: 'ayah',
    optional: false,
    scored: true,
    words: words.map(([units, text], index) => ({ wordKey: `${key}:${index + 1}`, part: 1, partCount: 1, units: ids(units), text })),
  });
  return [
    ayah('963:8', [['ب i م aa', 'بِمَا'], ['ك u ں ت u م', 'كُنتُمْ'], ['ت a ع م a ل uu ن', 'تَعْمَلُونَ']]),
    ayah('963:9', [['ء i ں', 'إِن'], ['ك u ں ت u م', 'كُنتُمْ'], ['ت a ع ل a م uu ن', 'تَعْلَمُونَ']]),
  ];
}

// The last `scored` event of a word
function lastScored(events: WordEvent[], wordKey: string): Extract<WordEvent, { type: 'scored' }> | undefined {
  return events.filter((event): event is Extract<WordEvent, { type: 'scored' }> => event.type === 'scored' && event.wordKey === wordKey).at(-1);
}

test('saying تَعْمَلُونَ where تَعْلَمُونَ is expected (62:8/9) is red, as a different word, with what was said', () => {
  const said = ['ب i م aa', 'ك u ں ت u م', 'ت a ع م a ل uu ن'];
  const { events } = runScoredScript([{ say: said }, { pauseMs: 1200 }, { say: ['ء i ں', 'ك u ں ت u م', 'ت a ع م a ل uu ن'] }], { ayahs: twoEndings() });
  const swapped = lastScored(events, '963:9:3');
  assert.equal(swapped?.verdict, 'red');
  assert.deepEqual(swapped?.heardInstead, ids('ت a ع م a ل uu ن'));
  assert.equal(lastScored(events, '963:8:3')?.verdict, 'clean', 'the same word said where it belongs is clean');
});

test('both ayahs said as written: no look-alike mark', () => {
  const { events } = runScoredScript([{ say: ['ب i م aa', 'ك u ں ت u م', 'ت a ع م a ل uu ن'] }, { pauseMs: 1200 }, { say: ['ء i ں', 'ك u ں ت u م', 'ت a ع ل a م uu ن'] }], { ayahs: twoEndings() });
  assert.equal(lastScored(events, '963:9:3')?.verdict, 'clean');
  assert.equal(lastScored(events, '963:8:3')?.verdict, 'clean');
});
