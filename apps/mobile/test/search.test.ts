// Search on the built index (run build-app-data first): ayah references, numbers, forgiving English names, Arabic names
// and Arabic words with or without diacritics, typed on an Urdu keyboard or with Eastern digits too (#32), and pages of
// the Mushaf in use (#31)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeArabic, search } from '../src/data/search.ts';
import type { IndexRow, MushafPages, SearchData, SearchResult } from '../src/data/search.ts';

const GENERATED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated');

// A built file, or a clear message naming the build to run
function readJson<T>(name: string): T {
  const filePath = path.join(GENERATED, name);
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const index = readJson<Pick<SearchData, 'surahs' | 'juzs'>>('quran-index.json');
const rows = readJson<{ ayahs: IndexRow[] }>('search-index.json').ayahs;
// The Madani pages, as the index gives them
const madaniPages: MushafPages = {
  surahStart: (surah) => surah.firstPage,
  juzPages: (juz) => ({ firstPage: juz.firstPage, lastPage: juz.lastPage }),
  ayahPage: (_surah, _ayah, madaniPage) => madaniPage,
};
const data: SearchData = { surahs: index.surahs, juzs: index.juzs, rows: () => rows, pageCount: 604, pages: madaniPages };

// A short label per result, for comparing
function labels(results: SearchResult[]): string[] {
  return results.map((result) => {
    if (result.kind === 'surah') return `surah ${result.surah.number}`;
    if (result.kind === 'ayah') return `ayah ${result.surah}:${result.ayah} p${result.page}`;
    if (result.kind === 'page') return `page ${result.page}`;
    return `juz ${result.juz.juz}`;
  });
}

test('the index has every ayah once', () => {
  assert.equal(rows.length, 6236);
});

test('an ayah reference finds that ayah on its page, in any of the usual forms', () => {
  assert.deepEqual(labels(search(data, '2:255')), ['ayah 2:255 p42']);
  assert.deepEqual(labels(search(data, '2 255')), ['ayah 2:255 p42']);
  assert.deepEqual(labels(search(data, '112.1')), ['ayah 112:1 p604']);
  assert.deepEqual(search(data, '2:287'), []);
});

test('a number finds the surah, juz and page with it; words pick one', () => {
  assert.deepEqual(labels(search(data, '18')), ['surah 18', 'juz 18', 'page 18']);
  assert.deepEqual(labels(search(data, '300')), ['page 300']);
  assert.deepEqual(labels(search(data, 'page 50')), ['page 50']);
  assert.deepEqual(labels(search(data, 'juz 30')), ['juz 30']);
  assert.deepEqual(labels(search(data, 'para 3')), ['juz 3']);
});

test('English names are forgiving about spelling and al-', () => {
  assert.equal(labels(search(data, 'baqara'))[0], 'surah 2');
  assert.equal(labels(search(data, 'Al-Baqarah'))[0], 'surah 2');
  assert.equal(labels(search(data, 'yaseen'))[0], 'surah 36');
  assert.equal(labels(search(data, 'mulk'))[0], 'surah 67');
  assert.equal(labels(search(data, 'ikhlas'))[0], 'surah 112');
  assert.equal(labels(search(data, 'rahman'))[0], 'surah 55');
});

test('Arabic finds surah names and ayahs containing the words, with or without diacritics', () => {
  assert.equal(labels(search(data, 'البقرة'))[0], 'surah 2');
  const ayatAlKursi = labels(search(data, 'الحي القيوم'));
  assert.ok(ayatAlKursi.includes('ayah 2:255 p42'), ayatAlKursi.join(', '));
  assert.ok(labels(search(data, 'ٱلْحَيُّ ٱلْقَيُّومُ')).includes('ayah 2:255 p42'));
  assert.ok(labels(search(data, 'قل هو الله احد')).includes('ayah 112:1 p604'));
});

test('Eastern digits work like 0–9, from an Arabic or an Urdu keyboard', () => {
  assert.deepEqual(labels(search(data, '٢:٢٥٥')), ['ayah 2:255 p42']);
  assert.deepEqual(labels(search(data, '۲:۲۵۵')), ['ayah 2:255 p42']);
  assert.deepEqual(labels(search(data, 'پارہ ۳')), ['juz 3']);
  assert.deepEqual(labels(search(data, 'صفحہ ۵۰')), ['page 50']);
});

test('Urdu-keyboard letters (ی ک ہ ۃ ے) find the Arabic text', () => {
  assert.ok(labels(search(data, 'ذلک الکتاب')).includes('ayah 2:2 p2'));
  assert.ok(labels(search(data, 'الحی القیوم')).includes('ayah 2:255 p42'));
  assert.ok(labels(search(data, 'قل ھو اللہ احد')).includes('ayah 112:1 p604'));
  assert.equal(normalizeArabic('یکہۃےھ'), 'يكههيه');
});

test('every page in a result is a page of the Mushaf in use', () => {
  const shifted: MushafPages = {
    surahStart: (surah) => surah.firstPage + 1000,
    juzPages: (juz) => ({ firstPage: juz.firstPage + 1000, lastPage: juz.lastPage + 1000 }),
    ayahPage: (_surah, _ayah, madaniPage) => madaniPage + 1000,
  };
  const other: SearchData = { ...data, pages: shifted };
  const surah = search(other, 'Yaseen')[0];
  assert.ok(surah?.kind === 'surah' && surah.page === index.surahs[35]!.firstPage + 1000);
  const juz = search(other, 'juz 30')[0];
  assert.ok(juz?.kind === 'juz' && juz.firstPage === 582 + 1000);
  assert.deepEqual(labels(search(other, '2:255')), ['ayah 2:255 p1042']);
});

test('typing ذلك (no alef) and ذالك both find ذَٰلِكَ ٱلْكِتَٰبُ', () => {
  assert.ok(labels(search(data, 'ذلك الكتاب')).includes('ayah 2:2 p2'));
  assert.equal(normalizeArabic('أَإِآٱ ى ة'), 'اااا ي ه');
});
