// Checks the Madani page layout of the whole Quran against the built data (run build-app-data first): the built-in juz
// and the 29 juz packs. Every word has its glyph, page and line; every page has its line widths; every surah opening
// (frame, and Bismillah when it takes one) lands on its page or the page before
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LINES_PER_PAGE, pageLinesOf, pagesOfSurah, pageWordKeys } from '../src/data/page-layout.ts';
import type { AppAyah, AppSurah, JuzText, PageLine } from '../src/data/page-layout.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GENERATED = path.resolve(HERE, '../assets/generated');
const PACKS = path.resolve(HERE, '../../../packages/quran-data/packs');

type IndexSurah = { number: number; nameArabic: string; nameSimple: string; bismillahPrefix: boolean; ayahCount: number; juzs: number[] };

// Every juz's text: the built-in one and each pack in its own version's folder, or a clear message when they are not
// built
function allJuzTexts(): JuzText[] {
  const index = readJson<{ juzs: { juz: number; version: string; builtIn: boolean }[] }>(path.join(GENERATED, 'quran-index.json'));
  const builtIn = readJson<JuzText>(path.join(GENERATED, 'juz-30.json'));
  const packs = index.juzs
    .filter((juz) => !juz.builtIn)
    .map((juz) => readJson<JuzText>(path.join(PACKS, juz.version, `juz-${String(juz.juz).padStart(2, '0')}`, 'text.json')));
  return [...packs, builtIn].sort((first, second) => first.juz - second.juz);
}

// The 114 surahs, assembled from the juz texts in juz order with their names from the index
function allSurahs(juzTexts: JuzText[]): AppSurah[] {
  const index = readJson<{ surahs: IndexSurah[] }>(path.join(GENERATED, 'quran-index.json'));
  return index.surahs.map((info) => {
    const ayahs: AppAyah[] = juzTexts.flatMap((juz) => juz.surahs.find((part) => part.number === info.number)?.ayahs ?? []);
    return { number: info.number, nameArabic: info.nameArabic, nameSimple: info.nameSimple, bismillahPrefix: info.bismillahPrefix, ayahs };
  });
}

// A JSON file, or a clear message naming the build to run
function readJson<T>(filePath: string): T {
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const juzTexts = allJuzTexts();
const surahs = allSurahs(juzTexts);
const allPages = [...new Set(surahs.flatMap(pagesOfSurah))].sort((first, second) => first - second);
const linesByPage = new Map<number, PageLine[]>(allPages.map((page) => [page, pageLinesOf(surahs, page)]));

test('every word and ayah end has a glyph, a page and a line within the page', () => {
  for (const surah of surahs) {
    for (const ayah of surah.ayahs) {
      assert.ok(ayah.end !== null, `${ayah.key} has no ayah-end glyph`);
      for (const word of ayah.words) {
        assert.ok(word.glyph !== null && word.page !== null && word.line !== null, `${word.key} has no glyph, page or line`);
        assert.ok(word.line >= 1 && word.line <= LINES_PER_PAGE, `${word.key} is on line ${word.line}`);
      }
    }
  }
});

test('the 30 juz hold all 114 surahs and their 6,236 ayahs, each in order', () => {
  assert.equal(juzTexts.length, 30);
  assert.equal(surahs.length, 114);
  assert.equal(surahs.reduce((count, surah) => count + surah.ayahs.length, 0), 6236);
  for (const surah of surahs) surah.ayahs.forEach((ayah, position) => assert.equal(ayah.ayah, position + 1, `${surah.number}: ayah order`));
});

test('all 604 pages have 15 line widths, and every full line is about 15.75 em', () => {
  const widths = new Map<number, number[]>();
  for (const juz of juzTexts) for (const [page, lines] of Object.entries(juz.lineWidths)) widths.set(Number(page), lines);
  assert.equal(widths.size, 604);
  for (const [page, lines] of widths) {
    assert.equal(lines.length, LINES_PER_PAGE, `page ${page}`);
    const widest = Math.max(...lines);
    if (page > 2) assert.ok(widest > 15 && widest < 19, `page ${page}: widest line ${widest} em`);
  }
});

test('every page has 15 lines and draws each of its words exactly once', () => {
  for (const [page, lines] of linesByPage) {
    assert.equal(lines.length, LINES_PER_PAGE, `page ${page}`);
    const keys = pageWordKeys(lines);
    assert.equal(new Set(keys).size, keys.length, `page ${page} draws a word twice`);
  }
  const drawn = [...linesByPage.values()].flatMap(pageWordKeys).length;
  const words = surahs.reduce((sum, surah) => sum + surah.ayahs.reduce((count, ayah) => count + ayah.words.length, 0), 0);
  assert.equal(drawn, words);
});

test('every surah gets one frame, and one Bismillah when it takes one, before its first word', () => {
  for (const surah of surahs) {
    const first = surah.ayahs[0]?.words[0];
    assert.ok(first?.page != null, `surah ${surah.number} has no first word`);
    const opening = openingLines(surah.number, first.page);
    assert.equal(opening.filter((line) => line.kind === 'header').length, 1, `surah ${surah.number}: frame`);
    assert.equal(opening.filter((line) => line.kind === 'bismillah').length, surah.bismillahPrefix ? 1 : 0, `surah ${surah.number}: Bismillah`);
  }
});

test('Al-Kawthar is on page 602 and ʿAbasa carries its frame to the foot of page 584', () => {
  const kawthar = surahs.find((surah) => surah.number === 108);
  assert.deepEqual(kawthar === undefined ? [] : pagesOfSurah(kawthar), [602]);
  const page584 = linesByPage.get(584) ?? [];
  assert.deepEqual(page584[LINES_PER_PAGE - 1], { kind: 'header', line: LINES_PER_PAGE, surah: surahs.find((surah) => surah.number === 80) });
});

// The frame and Bismillah lines that belong to a surah, on its first page and the page before
function openingLines(surahNumber: number, firstPage: number): PageLine[] {
  const candidates = [...(linesByPage.get(firstPage - 1) ?? []), ...(linesByPage.get(firstPage) ?? [])];
  return candidates.filter((line) => (line.kind === 'header' || line.kind === 'bismillah') && line.surah.number === surahNumber);
}
