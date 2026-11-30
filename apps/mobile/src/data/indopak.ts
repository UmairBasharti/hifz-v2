// The Indo-Pak Mushafs (MUSHAF_DATA §6, §6.3), all built into the app: the 15-line Qudratullah layout quran.com uses
// (610 pages, indopak15.json) and the 13-line Qudratullah (849) and Taj Company (847) editions, each read the first time
// it is shown (Settings → Mushaf picks the edition; the data follows it). Its surahs come in the app's usual surah
// shape, with each word's glyph being its Indo-Pak text and its page and line the Indo-Pak ones, so the recitation, the
// marks and the page layout code work unchanged. The text is QUL's, drawn by QUL's Indo-Pak font: the font places every
// sign, label, ayah ring, number and ruku sign as print does, and the data gives each word the room its ink needs, so
// nothing touches the next word. Also each line's width (measured at build time, so a page draws at once) and the page
// details an Indo-Pak reader expects: the para and its name, the manzil
import * as Font from 'expo-font';
import { INDOPAK_FONT } from '../../assets/generated/fonts';
import { currentSettings } from '../recitation/settings';
import type { IndoPakEdition } from '../recitation/settings';
import { pageLinesOf } from './page-layout';
import type { AppSurah, PageLine } from './page-layout';
import { surahInfo } from './quran';

// [Indo-Pak text as the font draws it, Uthmani text, letters-only text, page, line, starts with hamzat al-waṣl (1) or not
// (0), room before and after it (em)]
type WordData = [string, string, string, number, number, number, number, number];
// [ayah number, words, ayah-end page, ayah-end line, ends a ruku (1) or not (0), manzil, para, the ayah end as the font
// draws it (ring, number, signs, ruku sign, labels), room before and after it (em)]
type AyahData = [number, WordData[], number, number, number, number, number, string, number, number];
type SurahData = { number: number; makki: boolean; rukus: number; ayahs: AyahData[] };
type IndoPakData = { pageCount: number; linesPerPage: number; nominalLineEm: number; juzNames: string[]; bismillah: string; surahs: SurahData[]; lineWidths: number[][] };

// The room the build gave a word or an ayah end before and after it (em), for the ink that reaches past it
export type IndoPakRoom = { before: number; after: number };

// What an Indo-Pak page shows besides its lines: the para (number and name) and manzil of its first ayah (the ruku
// sign is part of the text)
export type IndoPakPageDetails = { juz: number; juzName: string; manzil: number };

export const INDOPAK_FAMILY = 'IndoPakNastaleeq';

let data: IndoPakData | null = null;
let dataEdition: IndoPakEdition | null = null;
let fontLoaded = false;
const surahCache = new Map<number, AppSurah>();
const linesCache = new Map<number, PageLine[]>();
const detailsCache = new Map<number, IndoPakPageDetails>();

// The chosen edition's data, read once per edition; choosing another edition clears what was built from the last one
function indoPakData(): IndoPakData {
  const edition = currentSettings().indoPakEdition;
  if (data !== null && dataEdition === edition) return data;
  surahCache.clear();
  linesCache.clear();
  detailsCache.clear();
  data = editionData(edition);
  dataEdition = edition;
  return data;
}

// One edition's built-in file (each require is written out, so the bundler includes all three)
function editionData(edition: IndoPakEdition): IndoPakData {
  if (edition === '13-qudratullah') return require('../../assets/generated/indopak13-qudratullah.json') as IndoPakData;
  if (edition === '13-taj') return require('../../assets/generated/indopak13-taj.json') as IndoPakData;
  return require('../../assets/generated/indopak15.json') as IndoPakData;
}

// How many pages the chosen Indo-Pak Mushaf has (610, 849 or 847)
export function indoPakPageCount(): number {
  return indoPakData().pageCount;
}

// How many lines its pages have (15 or 13)
export function indoPakLinesPerPage(): number {
  return indoPakData().linesPerPage;
}

// One surah in the app's surah shape, with Indo-Pak text, pages and lines
export function indoPakSurah(number: number): AppSurah | undefined {
  const cached = surahCache.get(number);
  if (cached !== undefined) return cached;
  const source = indoPakData().surahs[number - 1];
  const info = surahInfo(number);
  if (source === undefined || info === undefined) return undefined;
  const surah: AppSurah = {
    number,
    nameArabic: info.nameArabic,
    nameSimple: info.nameSimple,
    bismillahPrefix: info.bismillahPrefix,
    ayahs: source.ayahs.map(([ayah, words, endPage, endLine, , , , endText]) => ({
      key: `${number}:${ayah}`,
      ayah,
      end: { glyph: endText, page: endPage, line: endLine },
      words: words.map(([indoPak, uthmani, letters, page, line, hamzatWasl], index) => ({
        key: `${number}:${ayah}:${index + 1}`,
        word: index + 1,
        textUthmani: uthmani,
        textMatch: letters,
        glyph: indoPak,
        page,
        line,
        startsWithHamzatWasl: hamzatWasl === 1,
      })),
    })),
  };
  surahCache.set(number, surah);
  return surah;
}

// The first and last Indo-Pak page a surah is on
function surahPages(source: SurahData): [number, number] {
  const first = source.ayahs[0]?.[1][0]?.[3] ?? 1;
  const last = source.ayahs[source.ayahs.length - 1]?.[2] ?? first;
  return [first, last];
}

// The 15 (or 13) lines of one Indo-Pak page, from every surah on it (and one starting on the next page, whose frame may sit at
// the foot of this one)
export function indoPakPageLines(page: number): PageLine[] {
  const cached = linesCache.get(page);
  if (cached !== undefined) return cached;
  const nearby = indoPakData().surahs.filter((source) => {
    const [first, last] = surahPages(source);
    return first <= page + 1 && page <= last;
  });
  const surahs = nearby.map((source) => indoPakSurah(source.number)).filter((surah) => surah !== undefined);
  const lines = pageLinesOf(surahs, page, indoPakData().linesPerPage);
  linesCache.set(page, lines);
  return lines;
}

// The para (number and name) and manzil of a page's first ayah
export function indoPakPageDetails(page: number): IndoPakPageDetails {
  const cached = detailsCache.get(page);
  if (cached !== undefined) return cached;
  const source = indoPakData();
  let first: AyahData | null = null;
  for (const surah of source.surahs) {
    const [firstPage, lastPage] = surahPages(surah);
    if (lastPage < page || firstPage > page) continue;
    for (const ayah of surah.ayahs) {
      const onPage = ayah[1].some((word) => word[3] === page) || ayah[2] === page;
      if (onPage && first === null) first = ayah;
    }
  }
  const juz = first?.[6] ?? 1;
  const details = { juz, juzName: source.juzNames[juz - 1] ?? '', manzil: first?.[5] ?? 1 };
  detailsCache.set(page, details);
  return details;
}

// The width in em of each of a page's 15 lines (its words and ayah markers side by side; 0 for a line without words)
export function indoPakLineWidths(page: number): number[] {
  return indoPakData().lineWidths[page - 1] ?? [];
}

// A word's room ("2:255:3")
export function indoPakWordRoom(wordKey: string): IndoPakRoom {
  const [surah, ayah, word] = wordKey.split(':').map(Number);
  const data = indoPakData().surahs[(surah ?? 0) - 1]?.ayahs[(ayah ?? 0) - 1]?.[1][(word ?? 0) - 1];
  return { before: data?.[6] ?? 0, after: data?.[7] ?? 0 };
}

// An ayah end's room ("2:255")
export function indoPakEndRoom(ayahKey: string): IndoPakRoom {
  const [surah, ayah] = ayahKey.split(':').map(Number);
  const data = indoPakData().surahs[(surah ?? 0) - 1]?.ayahs[(ayah ?? 0) - 1];
  return { before: data?.[8] ?? 0, after: data?.[9] ?? 0 };
}

// The width in em the page's text size is chosen for: a full line is about this wide (the build measured it)
export function indoPakNominalLineEm(): number {
  return indoPakData().nominalLineEm;
}

// True when a line holds the end of a surah's last ayah
export function endsSurah(line: PageLine): boolean {
  if (line.kind !== 'words') return false;
  return line.tokens.some((token) => token.kind === 'end' && isLastAyah(token.ayahKey));
}

// True for the key of a surah's last ayah ("112:4")
function isLastAyah(ayahKey: string): boolean {
  const [surah, ayah] = ayahKey.split(':').map(Number);
  return surahInfo(surah ?? 0)?.ayahCount === ayah;
}

// A para's traditional name in the Indo-Pak script (الٓمّٓ, سَيَقُوْلُ, …)
export function indoPakJuzName(juz: number): string {
  return indoPakData().juzNames[juz - 1] ?? '';
}

// The Bismillah written out in the Indo-Pak script
export function indoPakBismillah(): string {
  return indoPakData().bismillah;
}

// The Indo-Pak page an ayah begins on
export function indoPakPageOfAyah(surah: number, ayah: number): number {
  const found = indoPakData().surahs[surah - 1]?.ayahs.find((candidate) => candidate[0] === ayah);
  return found?.[1][0]?.[3] ?? 1;
}

// The first and last Indo-Pak page of a para
export function indoPakJuzPages(juz: number): { firstPage: number; lastPage: number } {
  let firstPage = Infinity;
  let lastPage = 0;
  for (const surah of indoPakData().surahs) {
    for (const ayah of surah.ayahs) {
      if (ayah[6] !== juz) continue;
      firstPage = Math.min(firstPage, ayah[1][0]?.[3] ?? ayah[2]);
      lastPage = Math.max(lastPage, ayah[2]);
    }
  }
  return { firstPage: Number.isFinite(firstPage) ? firstPage : 1, lastPage };
}

// The surahs with words on an Indo-Pak page
export function indoPakSurahsOnPage(page: number): number[] {
  return indoPakData().surahs.filter((source) => {
    const [first, last] = surahPages(source);
    return first <= page && page <= last;
  }).map((source) => source.number);
}

// True once the Indo-Pak font is loaded
export function isIndoPakFontLoaded(): boolean {
  return fontLoaded;
}

// Loads the Indo-Pak font, once
export async function loadIndoPakFont(): Promise<void> {
  if (fontLoaded) return;
  await Font.loadAsync({ [INDOPAK_FAMILY]: INDOPAK_FONT });
  fontLoaded = true;
}
