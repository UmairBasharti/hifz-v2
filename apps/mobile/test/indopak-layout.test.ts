// Checks the Indo-Pak 15-line layout as the app builds its pages (run build-app-data first): all 114 surahs and 6,236
// ayahs, 610 pages of 15 lines, every word drawn exactly once, every surah's header box (and Bismillah when it takes one)
// on its page or the page before, the 30 para names, pages that match the owner's printed 15-line Mushaf, every line
// filling the width of a phone, and QUL's signs kept in the text as its font draws them
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fitIndoPakLine } from '../src/data/indopak-fit.ts';
import { LINES_PER_PAGE, pageLinesOf, pageWordKeys } from '../src/data/page-layout.ts';
import type { AppSurah, PageLine } from '../src/data/page-layout.ts';

type WordData = [string, string, string, number, number, number];
type AyahData = [number, WordData[], number, number, number, number, number, string];
type IndoPakData = { pageCount: number; nominalLineEm: number; juzNames: string[]; bismillah: string; surahs: { number: number; makki: boolean; rukus: number; ayahs: AyahData[] }[]; lineWidths: number[][] };
type IndexSurah = { number: number; nameArabic: string; nameSimple: string; bismillahPrefix: boolean };

const GENERATED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated');

// A built file, or a clear message naming the build to run
function readJson<T>(name: string): T {
  const filePath = path.join(GENERATED, name);
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const data = readJson<IndoPakData>('indopak15.json');
const index = readJson<{ surahs: IndexSurah[] }>('quran-index.json');
// The surahs as the app builds them (data/indopak.ts): Indo-Pak text as the glyph, Indo-Pak pages and lines
const surahs: AppSurah[] = data.surahs.map((source) => {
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
const linesByPage = new Map<number, PageLine[]>(Array.from({ length: data.pageCount }, (_unused, index) => [index + 1, pageLinesOf(surahs, index + 1)]));

test('610 pages of 15 lines hold all 114 surahs and 6,236 ayahs, each word drawn once', () => {
  assert.equal(data.pageCount, 610);
  assert.equal(surahs.reduce((count, surah) => count + surah.ayahs.length, 0), 6236);
  const drawn = [...linesByPage.values()].flatMap(pageWordKeys);
  assert.equal(new Set(drawn).size, drawn.length);
  assert.equal(drawn.length, surahs.reduce((count, surah) => count + surah.ayahs.reduce((sum, ayah) => sum + ayah.words.length, 0), 0));
  for (const [page, lines] of linesByPage) assert.equal(lines.length, LINES_PER_PAGE, `page ${page}`);
});

test('every surah gets one header box, and one Bismillah when it takes one, before its first word', () => {
  for (const surah of surahs) {
    const firstPage = surah.ayahs[0]?.words[0]?.page ?? 0;
    const opening = [...(linesByPage.get(firstPage - 1) ?? []), ...(linesByPage.get(firstPage) ?? [])].filter((line) => (line.kind === 'header' || line.kind === 'bismillah') && line.surah.number === surah.number);
    assert.equal(opening.filter((line) => line.kind === 'header').length, 1, `surah ${surah.number}: header`);
    assert.equal(opening.filter((line) => line.kind === 'bismillah').length, surah.bismillahPrefix ? 1 : 0, `surah ${surah.number}: Bismillah`);
  }
});

test('the 30 para names follow the Indo-Pak paras (para 4 is لَنْ تَنَالُوا, 3:92)', () => {
  assert.equal(data.juzNames.length, 30);
  assert.ok(data.juzNames[3]?.startsWith(`لَن${String.fromCharCode(0x0652)}`), data.juzNames[3]);
  assert.equal(data.juzNames[29]?.normalize('NFC'), 'عَمَّ'.normalize('NFC'));
});

test('pages match the owner\'s printed 15-line Mushaf: 18:75 opens a page, At-Tin and Al-Alaq share a page', () => {
  const pageOf = (surah: number, ayah: number) => surahs[surah - 1]?.ayahs[ayah - 1]?.words[0]?.page;
  const lineOf = (surah: number, ayah: number) => surahs[surah - 1]?.ayahs[ayah - 1]?.words[0]?.line;
  assert.equal(lineOf(18, 75), 1);
  assert.equal(pageOf(95, 1), pageOf(96, 1));
});

// 3%: the room for ink that reaches past a word (signs, labels, letter tails) and the full space the phone draws before
// a pause sign (indopak-qul-text.ts) cost about half a point; a few lines of the source layout are much too long
test('every line of words has a width, and fills the width of a phone with less than 3% of lines drawn smaller', () => {
  const contentWidth = 376.7;
  let lineCount = 0;
  let smaller = 0;
  for (const [page, lines] of linesByPage) {
    assert.equal(data.lineWidths[page - 1]?.length, LINES_PER_PAGE, `page ${page}`);
    for (const line of lines) {
      if (line.kind !== 'words') continue;
      const inkEm = data.lineWidths[page - 1]?.[line.line - 1] ?? 0;
      assert.ok(inkEm > 0, `page ${page} line ${line.line} has no width`);
      const lastOfSurah = line.tokens.some((token) => token.kind === 'end' && surahs[Number(token.ayahKey.split(':')[0]) - 1]?.ayahs.at(-1)?.key === token.ayahKey);
      const fit = fitIndoPakLine(line.tokens.length, inkEm, lastOfSurah, contentWidth, data.nominalLineEm);
      lineCount++;
      if (fit.fontSize < contentWidth / data.nominalLineEm - 1e-9) smaller++;
    }
  }
  assert.ok(smaller / lineCount < 0.03, `${smaller} of ${lineCount} lines drawn smaller`);
});

test('every jazm is the Indo-Pak jazm (U+0652); U+06E1 is only QUL\'s mark over a silent alif or alif maqsura (26 words)', () => {
  const roundSukun = String.fromCharCode(0x06e1);
  const words = data.surahs.flatMap((surah) => surah.ayahs.flatMap((ayah) => ayah[1].map((word) => word[0])));
  const marked = words.filter((word) => word.includes(roundSukun));
  assert.equal(marked.length, 26);
  for (const word of marked) assert.match(word, new RegExp(`[${String.fromCharCode(0x0627, 0x0649)}]${roundSukun}`), word);
  assert.ok(!data.bismillah.includes(roundSukun));
});

test('the four saktas of Hafs carry QUL\'s سکتہ (36:52, 75:27, 83:14 on the word; 18:1 on its ayah end)', () => {
  const sakta = String.fromCharCode(0x065a);
  for (const [surah, ayah, word] of [[36, 52, 6], [75, 27, 2], [83, 14, 2]] as const) {
    assert.ok(data.surahs[surah - 1]?.ayahs[ayah - 1]?.[1][word - 1]?.[0].includes(sakta), `${surah}:${ayah}:${word}`);
  }
  assert.ok(data.surahs[17]?.ayahs[0]?.[7].includes(sakta), '18:1');
});

test('36:52 keeps QUL\'s group after مَّرْقَدِنَا: سکتہ over the waqf lāzim م, with وقف لازم under it', () => {
  const text = data.surahs[35]?.ayahs[51]?.[1][5]?.[0] ?? '';
  for (const code of [0x065a, 0x06d8, 0xf651]) assert.ok(text.includes(String.fromCharCode(code)), `U+${code.toString(16)}`);
});

test('every ayah end has its ring', () => {
  const ring = String.fromCharCode(0x06df);
  const ringless = data.surahs.flatMap((surah) => surah.ayahs.filter((ayah) => !ayah[7].includes(ring)).map((ayah) => `${surah.number}:${ayah[0]}`));
  assert.deepEqual(ringless, []);
});

test('the space before a word\'s pause signs is a no-break space (the phone shapes the word and its signs together); only بَعْدَ مَا has a plain one', () => {
  const words = data.surahs.flatMap((surah) => surah.ayahs.flatMap((ayah) => ayah[1].map((word) => word[0])));
  assert.ok(words.filter((word) => word.includes(String.fromCharCode(0x00a0))).length > 5000);
  assert.equal(words.filter((word) => word.includes(' ')).length, 3);
});

test('بَعْدَ مَا, which QUL writes as two words, gets both, and the words before it their own (13:37 has a pause sign earlier)', () => {
  const lettersOnly = new RegExp(`[^${String.fromCharCode(0x0621)}-${String.fromCharCode(0x064a)}${String.fromCharCode(0x06cc)} ]`, 'g');
  const lettersOf = (surah: number, ayah: number, word: number) => (data.surahs[surah - 1]?.ayahs[ayah - 1]?.[1][word - 1]?.[0] ?? '').replace(lettersOnly, '').trim();
  assert.equal(lettersOf(2, 181, 3), 'بعد ما');
  assert.equal(lettersOf(8, 6, 4), 'بعد ما');
  assert.equal(lettersOf(13, 37, 8), 'بعد ما');
  assert.equal(lettersOf(13, 37, 4), `عرب${String.fromCharCode(0x06cc)}ا`);
  assert.equal(lettersOf(13, 37, 5), 'ولىن');
});

