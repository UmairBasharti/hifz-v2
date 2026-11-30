import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readV1QuranData } from '../src/v1-source.ts';

// A v1-shaped data set with every surah present; ayahsPerSurah lets a test make the total right or wrong
function v1Data(ayahsPerSurah: (surah: number) => number): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (let surah = 1; surah <= 114; surah++) {
    const count = ayahsPerSurah(surah);
    const ayahs = Array.from({ length: count }, (_, index) => ({
      ayahNumber: index + 1,
      words: [{ text: 'ٱلْحَمْدُ', codeV1: 'x', page: 1, line: 2 }, { text: 'لِلَّهِ', codeV1: 'y', page: 1, line: 2 }],
    }));
    data[String(surah)] = { nameSimple: `S${surah}`, nameArabic: 'س', totalAyahs: count, ayahs };
  }
  return data;
}

// 6,236 ayahs spread over 114 surahs: 54 each, plus the remainder on surah 2
function kufanCount(surah: number): number {
  return surah === 2 ? 54 + (6236 - 54 * 114) : 54;
}

test('reads 114 surahs and 6,236 ayahs, keys every word s:a:w and marks the ayah end', () => {
  const text = readV1QuranData(v1Data(kufanCount));
  assert.equal(text.surahs.length, 114);
  const firstAyah = text.surahs[0]?.ayahs[0];
  assert.equal(firstAyah?.key, '1:1');
  assert.deepEqual(firstAyah?.words.map((word) => word.key), ['1:1:1', '1:1:2']);
  assert.equal(firstAyah?.words[1]?.isAyahEnd, true);
  assert.equal(firstAyah?.words[0]?.textMatch, 'الحمد');
  assert.equal(firstAyah?.words[0]?.startsWithHamzatWasl, true);
  assert.equal(firstAyah?.words[1]?.startsWithHamzatWasl, false);
});

test('the Bismillah prefix flag is off for surahs 1 and 9 only', () => {
  const text = readV1QuranData(v1Data(kufanCount));
  assert.equal(text.surahs[0]?.bismillahPrefix, false);
  assert.equal(text.surahs[8]?.bismillahPrefix, false);
  assert.equal(text.surahs[111]?.bismillahPrefix, true);
});

test('a wrong ayah total fails the build instead of shifting word keys', () => {
  assert.throws(() => readV1QuranData(v1Data(() => 50)), /expected 6236/);
});
