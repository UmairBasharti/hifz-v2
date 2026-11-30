// The sajdah data (#37, #46; run build-app-data first): the 15 places our text marks with ۩, quran.com's 14 numbers,
// 22:77 as the sajdah only the Shafi'i school counts, and no ۩ left in the Indo-Pak text (the page draws the label)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { SajdahInfo } from '../src/data/quran.ts';

const GENERATED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated');

// A built file, or a clear message naming the build to run
function readJson<T>(name: string): T {
  const filePath = path.join(GENERATED, name);
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const sajdahs = readJson<{ sajdahs: SajdahInfo[] }>('quran-index.json').sajdahs;

test('the index has the 15 sajdahs in Mushaf order, 14 with quran.com numbers 1 to 14', () => {
  assert.deepEqual(sajdahs.map((sajdah) => sajdah.ayah), ['7:206', '13:15', '16:50', '17:109', '19:58', '22:18', '22:77', '25:60', '27:26', '32:15', '38:24', '41:38', '53:62', '84:21', '96:19']);
  const numbers = sajdahs.map((sajdah) => sajdah.number).filter((number) => number !== null);
  assert.deepEqual(numbers, Array.from({ length: 14 }, (_unused, index) => index + 1));
});

test('22:77 is the one only the Shafi\'i school counts; 38:24 is in the numbered list', () => {
  assert.deepEqual(sajdahs.filter((sajdah) => sajdah.shafiiOnly).map((sajdah) => sajdah.ayah), ['22:77']);
  assert.equal(sajdahs.find((sajdah) => sajdah.ayah === '38:24')?.number, 10);
});

test('the Indo-Pak words carry no ۩: the page draws a readable label over the ayah marker instead', () => {
  type IndoPakData = { surahs: { ayahs: [number, [string, ...unknown[]][]][] }[] };
  const indoPak = readJson<IndoPakData>('indopak15.json');
  const marked = indoPak.surahs.flatMap((surah) => surah.ayahs.flatMap((ayah) => ayah[1].filter((word) => word[0].includes('۩'))));
  assert.equal(marked.length, 0);
});
