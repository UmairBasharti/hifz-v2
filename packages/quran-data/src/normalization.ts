// Ported from v1 backend/quran/normalization.py. Used for search and display matching, never for scoring
// (MUSHAF_DATA §4.2): the engine judges recitation from the model's units, not from text.

// Every Arabic diacritic, Quranic small high sign, combining mark and the tatweel
const DIACRITICS_PATTERN = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۤۧۨ-ۭـ]/g;

// Variant letter forms folded to their base letter. ٱ (alef wasla) must fold to ا, or most ال words fail to match
const LETTER_FOLDS: ReadonlyMap<string, string> = new Map([
  ['أ', 'ا'], // أ → ا
  ['إ', 'ا'], // إ → ا
  ['آ', 'ا'], // آ → ا
  ['ٱ', 'ا'], // ٱ → ا
  ['ة', 'ه'], // ة → ه
  ['ى', 'ي'], // ى → ي
]);

const LETTER_FOLD_PATTERN = /[أإآٱةى]/g;
const LEADING_BYTE_ORDER_MARKS = /^﻿+/;
const SUPERSCRIPT_ALEF = 'ٰ';

// Strips every diacritic and folds letter variants, for comparing words regardless of tashkeel
export function normalizeForMatch(arabicText: string): string {
  const withoutMarks = arabicText.replace(LEADING_BYTE_ORDER_MARKS, '').replace(DIACRITICS_PATTERN, '');
  return collapseWhitespace(foldLetters(withoutMarks));
}

// Like normalizeForMatch, but writes the dagger alef (ٰ, a written long vowel) as a full ا. A word matches if
// either form matches; keeping both avoids conflating distinct words such as قُل and قَالَ
export function normalizeForMatchAlef(arabicText: string): string {
  return normalizeForMatch(arabicText.replaceAll(SUPERSCRIPT_ALEF, 'ا'));
}

// Keeps the diacritics but folds letter variants and composes the encoding (NFC), for comparing tashkeel
export function normalizeForTashkeel(arabicText: string): string {
  const composed = arabicText.replace(LEADING_BYTE_ORDER_MARKS, '').normalize('NFC');
  return collapseWhitespace(foldLetters(composed));
}

// Replaces each variant letter form with its base letter
function foldLetters(text: string): string {
  return text.replace(LETTER_FOLD_PATTERN, (letter) => LETTER_FOLDS.get(letter) ?? letter);
}

// Trims and turns every run of whitespace into one space, like Python's " ".join(text.split())
function collapseWhitespace(text: string): string {
  return text.split(/\s+/).filter((part) => part.length > 0).join(' ');
}
