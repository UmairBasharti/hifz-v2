// The letter a possible slip is about, on the words that went red in the owner's Phase 0 take (units from the model's
// reference table), and the cases where it must give up rather than guess
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slipLetter } from '../src/recitation/slip-letter.ts';
import type { SlipWord } from '../src/recitation/slip-letter.ts';

// The highlighted part of the word, or null
function highlighted(word: SlipWord, siteClass: string, unitIndex: number, expected: string): string | null {
  const span = slipLetter(word, { siteClass, unitIndex, expected });
  return span === null ? null : word.text.slice(span.start, span.end);
}

const QUL: SlipWord = { text: 'قُلْ', units: ['ق', 'u', 'ل'], startsWithHamzatWasl: false, firstOfAyah: true };
const AUDHU: SlipWord = { text: 'أَعُوذُ', units: ['ء', 'a', 'ع', 'uu', 'ذ', 'u'], startsWithHamzatWasl: false, firstOfAyah: false };
const KAASF: SlipWord = { text: 'كَعَصْفٍۢ', units: ['ك', 'a', 'ع', 'a', 'ص', 'ف', 'i'], startsWithHamzatWasl: false, firstOfAyah: false };
const MALIK: SlipWord = { text: 'مَلِكِ', units: ['م', 'a', 'ل', 'i', 'ك', 'i'], startsWithHamzatWasl: false, firstOfAyah: true };
const SAMAD: SlipWord = { text: 'ٱلصَّمَدُ', units: ['ص', 'a', 'م', 'a', 'د'], startsWithHamzatWasl: true, firstOfAyah: false };

test('a letter slip points at that letter with its marks (ق of قُلْ, ع of أَعُوذُ, ص of كَعَصْفٍ, م of مَلِكِ)', () => {
  assert.equal(highlighted(QUL, 'cons_sub', 0, 'ق'), 'قُ');
  assert.equal(highlighted(AUDHU, 'cons_sub', 2, 'ع'), 'عُ');
  assert.equal(highlighted(KAASF, 'cons_sub', 4, 'ص'), 'صْ');
  assert.equal(highlighted(MALIK, 'cons_sub', 0, 'م'), 'مَ');
});

test('a sun letter after a silent al- is found, also when the word was scored with the ibtidāʾ start', () => {
  assert.equal(highlighted(SAMAD, 'cons_sub', 0, 'ص'), 'صَّ');
  assert.equal(highlighted(SAMAD, 'cons_sub', 2, 'ص'), 'صَّ');
});

test('a vowel slip points at the letter that carries the vowel', () => {
  assert.equal(highlighted(MALIK, 'vowel_sub', 3, 'i'), 'لِ');
  assert.equal(highlighted(QUL, 'long_to_short', 1, 'u'), 'قُ');
});

test('a doubled consonant (shadda) is one letter, and the second of two is told apart from the first', () => {
  const tabbat: SlipWord = { text: 'تَبَّتْ', units: ['ت', 'a', 'ب', 'ب', 'a', 'ت'], startsWithHamzatWasl: false, firstOfAyah: true };
  assert.equal(highlighted(tabbat, 'cons_sub', 3, 'ب'), 'بَّ');
  const span = slipLetter(tabbat, { siteClass: 'cons_del', unitIndex: 5, expected: 'ت' });
  assert.deepEqual(span, { start: 5, end: 7 });
});

test('gives up when sounds and letters do not line up, or for slips it cannot place', () => {
  const extraLetter: SlipWord = { text: 'تَة', units: ['ت', 'a'], startsWithHamzatWasl: false, firstOfAyah: true };
  assert.equal(highlighted(extraLetter, 'cons_sub', 0, 'ت'), null);
  assert.equal(highlighted(SAMAD, 'vowel_sub', 1, 'a'), null);
  assert.equal(highlighted(QUL, 'insertion', 1, 'u'), null);
});
