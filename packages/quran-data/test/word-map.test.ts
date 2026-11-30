import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeForMatch } from '../src/normalization.ts';
import type { QuranAyah, QuranWord } from '../src/types.ts';
import { linkAyahToReference } from '../src/word-map.ts';

// A minimal word with the fields the linker reads
function word(surah: number, ayah: number, index: number, text: string): QuranWord {
  return {
    key: `${surah}:${ayah}:${index}`,
    surah,
    ayah,
    word: index,
    textUthmani: text,
    textMatch: normalizeForMatch(text),
    textMatchAlef: normalizeForMatch(text),
    textTashkeel: text,
    codeV1: null,
    page: null,
    line: null,
    isAyahEnd: false,
    startsWithHamzatWasl: text.startsWith('ٱ'),
  };
}

// An ayah from its word texts
function ayah(surah: number, ayahNumber: number, texts: string[]): QuranAyah {
  return { key: `${surah}:${ayahNumber}`, surah, ayah: ayahNumber, words: texts.map((text, index) => word(surah, ayahNumber, index + 1, text)), end: null };
}

// Fake reference words: a distinct unit list per word, so the test can see which went where
function referenceWords(count: number): number[][] {
  return Array.from({ length: count }, (_, index) => [index + 2]);
}

test('equal word counts map 1:1 with no word_map rows', () => {
  const result = linkAyahToReference(ayah(112, 1, ['قُلْ', 'هُوَ', 'ٱللَّهُ', 'أَحَدٌ']), referenceWords(4));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.ayah.words.map((linked) => linked.wordKey), ['112:1:1', '112:1:2', '112:1:3', '112:1:4']);
  assert.deepEqual(result.wordMap, []);
});

test('a disjoint-letter opening becomes one reference word per letter under one word key', () => {
  const result = linkAyahToReference(ayah(2, 1, ['الٓمٓ']), referenceWords(3));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.ayah.words.map((linked) => [linked.wordKey, linked.part, linked.partCount]), [
    ['2:1:1', 1, 3],
    ['2:1:1', 2, 3],
    ['2:1:1', 3, 3],
  ]);
  assert.deepEqual(result.wordMap, [{ ayahKey: '2:1', rule: 'disjoint-letters', ourWordKey: '2:1:1', referenceWordCount: 3 }]);
});

test('a disjoint-letter opening followed by more words (الٓر ۚ تِلْكَ …) keeps the later words in order', () => {
  const result = linkAyahToReference(ayah(10, 1, ['الٓر ۚ', 'تِلْكَ', 'ءَايَـٰتُ', 'ٱلْكِتَـٰبِ', 'ٱلْحَكِيمِ']), referenceWords(7));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.ayah.words.map((linked) => linked.wordKey), ['10:1:1', '10:1:1', '10:1:1', '10:1:2', '10:1:3', '10:1:4', '10:1:5']);
  assert.deepEqual(result.ayah.words[3]?.units, [5]);
});

test('a written word with a space (بَعْدَ مَا) becomes two reference words', () => {
  const result = linkAyahToReference(ayah(8, 6, ['يُجَـٰدِلُونَكَ', 'فِى', 'بَعْدَ مَا', 'تَبَيَّنَ']), referenceWords(5));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.ayah.words.map((linked) => [linked.wordKey, linked.part]), [
    ['8:6:1', 1],
    ['8:6:2', 1],
    ['8:6:3', 1],
    ['8:6:3', 2],
    ['8:6:4', 1],
  ]);
  assert.equal(result.wordMap[0]?.rule, 'written-space');
});

test('a count difference no rule explains is reported, never guessed', () => {
  const result = linkAyahToReference(ayah(112, 1, ['قُلْ', 'هُوَ', 'ٱللَّهُ', 'أَحَدٌ']), referenceWords(5));
  assert.equal(result.ok, false, 'قُلْ uses letters that open surahs, but it has vowel marks, so it is an ordinary word');
  if (result.ok) return;
  assert.match(result.reason, /no rule explains/);
});

test('طه (no marks at all) still counts as disjoint letters', () => {
  const result = linkAyahToReference(ayah(20, 1, ['طه']), referenceWords(2));
  assert.equal(result.ok, true);
});

test('the disjoint-letter rule applies only when the counts need it, and only to letters that open surahs', () => {
  const equalCounts = linkAyahToReference(ayah(2, 2, ['لَا', 'رَيْبَ']), referenceWords(2));
  assert.equal(equalCounts.ok, true);
  if (equalCounts.ok) assert.deepEqual(equalCounts.wordMap, []);
  const notDisjointLetters = linkAyahToReference(ayah(2, 2, ['ذَٰلِكَ', 'رَيْبَ']), referenceWords(3));
  assert.equal(notDisjointLetters.ok, false);
});
