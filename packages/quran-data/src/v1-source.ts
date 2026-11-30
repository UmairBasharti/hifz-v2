import { asArray, asNumber, asRecord, asString } from './json.ts';
import { AYAH_COUNT, formatAyahKey, formatWordKey, SURAH_COUNT, surahHasBismillahPrefix } from './keys.ts';
import { normalizeForMatch, normalizeForMatchAlef, normalizeForTashkeel } from './normalization.ts';
import type { AyahEndGlyph, QuranAyah, QuranSurah, QuranText, QuranWord } from './types.ts';

// Bumped when the built text changes shape or content (MUSHAF_DATA §7)
export const DATA_VERSION = '1.0.0';

const ALEF_WASLA = 'ٱ';
const LEADING_BYTE_ORDER_MARKS = /^﻿+/;

// Turns v1's quran_data.json (parsed) into the canonical text: 114 surahs, 6,236 ayahs, every word keyed s:a:w.
// Throws when the counts are wrong, because a short or shifted text would corrupt every word key
export function readV1QuranData(parsed: unknown): QuranText {
  const data = asRecord(parsed);
  if (data === null) {
    throw new Error('v1 Quran data is not a JSON object keyed by surah number');
  }
  const surahs: QuranSurah[] = [];
  for (let surahNumber = 1; surahNumber <= SURAH_COUNT; surahNumber++) {
    surahs.push(readSurah(data, surahNumber));
  }
  const ayahCount = surahs.reduce((total, surah) => total + surah.ayahs.length, 0);
  if (ayahCount !== AYAH_COUNT) {
    throw new Error(`v1 Quran data has ${ayahCount} ayahs; expected ${AYAH_COUNT} (Kufan count)`);
  }
  return { dataVersion: DATA_VERSION, surahs };
}

// Reads one surah: names, ayahs and whether it takes the Bismillah prefix
function readSurah(data: Record<string, unknown>, surahNumber: number): QuranSurah {
  const entry = asRecord(data[String(surahNumber)]);
  if (entry === null) {
    throw new Error(`v1 Quran data has no entry for surah ${surahNumber}`);
  }
  const ayahs = asArray(entry['ayahs']).map((ayahEntry) => readAyah(ayahEntry, surahNumber));
  const declaredCount = asNumber(entry['totalAyahs']);
  if (declaredCount !== null && declaredCount !== ayahs.length) {
    throw new Error(`v1 Quran data: surah ${surahNumber} declares ${declaredCount} ayahs but lists ${ayahs.length}`);
  }
  return {
    number: surahNumber,
    nameArabic: asString(entry['nameArabic']) ?? '',
    nameSimple: asString(entry['nameSimple']) ?? '',
    ayahs,
    bismillahPrefix: surahHasBismillahPrefix(surahNumber),
  };
}

// Reads one ayah and its words; v1 already dropped the ayah-end glyph from the word list
function readAyah(ayahEntry: unknown, surahNumber: number): QuranAyah {
  const record = asRecord(ayahEntry);
  const ayahNumber = asNumber(record?.['ayahNumber']);
  if (record === null || ayahNumber === null) {
    throw new Error(`v1 Quran data has a malformed ayah in surah ${surahNumber}`);
  }
  const wordEntries = asArray(record['words']);
  if (wordEntries.length === 0) {
    throw new Error(`v1 Quran data: ${formatAyahKey(surahNumber, ayahNumber)} has no words`);
  }
  const words = wordEntries.map((wordEntry, index) => readWord(wordEntry, surahNumber, ayahNumber, index + 1, index === wordEntries.length - 1));
  return { key: formatAyahKey(surahNumber, ayahNumber), surah: surahNumber, ayah: ayahNumber, words, end: readEndGlyph(record['end']) };
}

// The ayah-end marker's QCF glyph and position, when v1 recorded one
function readEndGlyph(entry: unknown): AyahEndGlyph | null {
  const record = asRecord(entry);
  const codeV1 = asString(record?.['codeV1']);
  const page = asNumber(record?.['page']);
  const line = asNumber(record?.['line']);
  return codeV1 === null || page === null || line === null ? null : { codeV1, page, line };
}

// Reads one word and adds the normalized forms used for search and display matching
function readWord(wordEntry: unknown, surah: number, ayah: number, wordNumber: number, isAyahEnd: boolean): QuranWord {
  const record = asRecord(wordEntry);
  const textUthmani = asString(record?.['text']);
  const key = formatWordKey(surah, ayah, wordNumber);
  if (textUthmani === null || textUthmani.length === 0) {
    throw new Error(`v1 Quran data: word ${key} has no Uthmani text`);
  }
  return {
    key,
    surah,
    ayah,
    word: wordNumber,
    textUthmani,
    textMatch: normalizeForMatch(textUthmani),
    textMatchAlef: normalizeForMatchAlef(textUthmani),
    textTashkeel: normalizeForTashkeel(textUthmani),
    codeV1: asString(record?.['codeV1']),
    page: asNumber(record?.['page']),
    line: asNumber(record?.['line']),
    isAyahEnd,
    startsWithHamzatWasl: textUthmani.replace(LEADING_BYTE_ORDER_MARKS, '').startsWith(ALEF_WASLA),
  };
}
