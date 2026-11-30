// Checks both Indo-Pak 13-line editions as the app will build their pages (run import-indopak13 and build-app-data
// first): the Qudratullah Company's 849 pages and the Taj Company's 847, each of 13 lines, with all 114 surahs and 6,236
// ayahs, every word drawn exactly once, exactly the ayah lines of the edition's QUL layout, every surah's header box (and
// Bismillah when it takes one) before its first word, the same words and signs as the 15-line pages, and every line
// filling the width of a phone
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fitIndoPakLine } from '../src/data/indopak-fit.ts';
import { pageLinesOf, pageWordKeys } from '../src/data/page-layout.ts';
import type { AppSurah, PageLine } from '../src/data/page-layout.ts';

type WordData = [string, string, string, number, number, number];
type AyahData = [number, WordData[], number, number, number, number, number, string];
type IndoPakData = { pageCount: number; linesPerPage: number; nominalLineEm: number; juzNames: string[]; surahs: { number: number; ayahs: AyahData[] }[]; lineWidths: number[][] };
type IndexSurah = { number: number; nameArabic: string; nameSimple: string; bismillahPrefix: boolean };
type Edition = { name: string; file: string; pages: number; ayahLines: number };

const GENERATED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated');

// Each edition: its file, its page count, and how many lines of words its QUL layout has
const EDITIONS: Edition[] = [
  { name: 'Qudratullah', file: 'indopak13-qudratullah.json', pages: 849, ayahLines: 10796 },
  { name: 'Taj Company', file: 'indopak13-taj.json', pages: 847, ayahLines: 10769 },
];

// A built file, or a clear message naming the build to run
function readJson<T>(name: string): T {
  const filePath = path.join(GENERATED, name);
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const fifteen = readJson<IndoPakData>('indopak15.json');
const index = readJson<{ surahs: IndexSurah[] }>('quran-index.json');

// The surahs as the app builds them (data/indopak.ts): Indo-Pak text as the glyph, the edition's pages and lines
function surahsOf(data: IndoPakData): AppSurah[] {
  return data.surahs.map((source) => {
    const info = index.surahs[source.number - 1] as IndexSurah;
    return {
      number: source.number,
      nameArabic: info.nameArabic,
      nameSimple: info.nameSimple,
      bismillahPrefix: info.bismillahPrefix,
      ayahs: source.ayahs.map(([ayah, words, endPage, endLine]) => ({
        key: `${source.number}:${ayah}`,
        ayah,
        end: { glyph: String(ayah), page: endPage, line: endLine },
        words: words.map(([text, uthmani, letters, page, line, hamzat], position) => ({ key: `${source.number}:${ayah}:${position + 1}`, word: position + 1, textUthmani: uthmani, textMatch: letters, glyph: text, page, line, startsWithHamzatWasl: hamzat === 1 })),
      })),
    };
  });
}

for (const edition of EDITIONS) checkEdition(edition);

// Every check, for one edition
function checkEdition(edition: Edition): void {
  const data = readJson<IndoPakData>(edition.file);
  const surahs = surahsOf(data);
  const linesByPage = new Map<number, PageLine[]>(Array.from({ length: data.pageCount }, (_unused, page) => [page + 1, pageLinesOf(surahs, page + 1, data.linesPerPage)]));

  test(`${edition.name}: ${edition.pages} pages of 13 lines hold all 114 surahs and 6,236 ayahs, each word drawn once`, () => {
    assert.equal(data.pageCount, edition.pages);
    assert.equal(data.linesPerPage, 13);
    assert.equal(surahs.reduce((count, surah) => count + surah.ayahs.length, 0), 6236);
    const drawn = [...linesByPage.values()].flatMap(pageWordKeys);
    assert.equal(new Set(drawn).size, drawn.length);
    assert.equal(drawn.length, surahs.reduce((count, surah) => count + surah.ayahs.reduce((sum, ayah) => sum + ayah.words.length, 0), 0));
    for (const [page, lines] of linesByPage) assert.equal(lines.length, 13, `page ${page}`);
  });

  test(`${edition.name}: the lines of words are exactly the ${edition.ayahLines} ayah lines of its QUL layout`, () => {
    const linesOfWords = [...linesByPage.values()].flat().filter((line) => line.kind === 'words').length;
    assert.equal(linesOfWords, edition.ayahLines);
  });

  test(`${edition.name}: every surah gets one header box, and one Bismillah when it takes one, before its first word`, () => {
    for (const surah of surahs) {
      const firstPage = surah.ayahs[0]?.words[0]?.page ?? 0;
      const opening = [...(linesByPage.get(firstPage - 1) ?? []), ...(linesByPage.get(firstPage) ?? [])].filter((line) => (line.kind === 'header' || line.kind === 'bismillah') && line.surah.number === surah.number);
      assert.equal(opening.filter((line) => line.kind === 'header').length, 1, `surah ${surah.number}: header`);
      assert.equal(opening.filter((line) => line.kind === 'bismillah').length, surah.bismillahPrefix ? 1 : 0, `surah ${surah.number}: Bismillah`);
    }
  });

  test(`${edition.name}: the decorated first pages sit in the middle of the page, Al-Fatihah's frame on line 3`, () => {
    const page1 = linesByPage.get(1) ?? [];
    assert.equal(page1.find((line) => line.kind === 'header')?.line, 3);
    assert.equal(page1.filter((line) => line.kind === 'words').length, 7);
  });

  test(`${edition.name}: the words, their signs and the para names are the 15-line pages' own; only the pages and lines differ`, () => {
    data.surahs.forEach((surah, surahIndex) => {
      surah.ayahs.forEach((ayah, ayahIndex) => {
        const other = fifteen.surahs[surahIndex]?.ayahs[ayahIndex];
        assert.deepEqual(ayah[1].map((word) => word.slice(0, 3)), other?.[1].map((word) => word.slice(0, 3)), `${surah.number}:${ayah[0]}`);
        assert.equal(ayah[7], other?.[7], `${surah.number}:${ayah[0]} signs at its end`);
      });
    });
    assert.deepEqual(data.juzNames, fifteen.juzNames);
  });

  // The same allowance as the 15-line pages (3%)
  test(`${edition.name}: every line of words has a width, and fills the width of a phone with less than 3% of lines drawn smaller`, () => {
    const contentWidth = 376.7;
    let lineCount = 0;
    let smaller = 0;
    for (const [page, lines] of linesByPage) {
      assert.equal(data.lineWidths[page - 1]?.length, 13, `page ${page}`);
      for (const line of lines) {
        if (line.kind !== 'words') continue;
        const inkEm = data.lineWidths[page - 1]?.[line.line - 1] ?? 0;
        assert.ok(inkEm > 0, `page ${page} line ${line.line} has no width`);
        const lastOfSurah = line.tokens.some((token) => token.kind === 'end' && surahs[Number(token.ayahKey.split(':')[0]) - 1]?.ayahs.at(-1)?.key === token.ayahKey);
        const fit = fitIndoPakLine(line.tokens.length, inkEm, lastOfSurah || page <= 2, contentWidth, data.nominalLineEm);
        lineCount++;
        if (fit.fontSize < contentWidth / data.nominalLineEm - 1e-9) smaller++;
      }
    }
    assert.ok(smaller / lineCount < 0.03, `${smaller} of ${lineCount} lines drawn smaller`);
  });
}
