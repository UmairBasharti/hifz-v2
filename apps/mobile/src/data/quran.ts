// The Quran text the app shows (MUSHAF_DATA §8.1, §8.2): the built-in index of all 114 surahs and 30 juz, Juz ʿAmma's
// words built in, and the words of the other juz added from their downloaded packs (packs.ts). The Mushaf page, the
// recitation and the reader read words from here; a surah is ready once every juz it spans is loaded. Fonts: the QCF
// v2 page fonts of the KFGQPC 1421 AH print (bundled for Juz ʿAmma, from the packs otherwise), the surah frame and
// Bismillah (QUL quran-common) and the surah names
import * as Font from 'expo-font';
import { useSyncExternalStore } from 'react';
import { QCF_PAGE_FONTS, QURAN_COMMON_FONT, SURAH_NAME_FONT, UTHMANIC_FONT } from '../../assets/generated/fonts';
import builtInJuz from '../../assets/generated/juz-30.json';
import indexData from '../../assets/generated/quran-index.json';
import { pageLinesOf } from './page-layout';
import type { AppAyah, AppSurah, AppWord, JuzText, PageLine } from './page-layout';

export type { AppAyah, AppSurah, AppWord, JuzText, PageLine, PageToken } from './page-layout';

// A surah as the built-in index lists it: names, length, pages and the juz it spans
export type SurahInfo = {
  number: number;
  nameArabic: string;
  nameSimple: string;
  bismillahPrefix: boolean;
  ayahCount: number;
  firstPage: number;
  lastPage: number;
  juzs: number[];
};

// One file of a juz pack, with the size and SHA-256 the download is checked against
export type PackFile = { name: string; bytes: number; sha256: string };

// A juz as the built-in index lists it: its pages, its first ayah, and (for a pack) its version and files. Each pack
// has its own version, the folder its files are in on the server and on the phone (#23)
// name: the juz's traditional name in the Madani text (لَن تَنَالُوا for juz 4, #35)
export type JuzInfo = { juz: number; name: string; version: string; firstPage: number; lastPage: number; start: string; builtIn: boolean; bytes: number; files: PackFile[] };

// A sajdah ayah (#37): quran.com's sajdah number (the Hanafi list of 14), and whether only the Shafi'i school counts it
// (22:77, which has no number)
export type SajdahInfo = { ayah: string; number: number | null; shafiiOnly: boolean };

// hizbs: the first ayah of each of the 60 hizb ("2:75" for hizb 2), from quran.com at build time
type QuranIndex = { dataVersion: string; surahs: SurahInfo[]; juzs: JuzInfo[]; sajdahs: SajdahInfo[]; hizbs: string[]; bismillah: AppWord[] };

const index = indexData as QuranIndex;

export const PAGE_COUNT = 604;
export const UTHMANIC_FAMILY = 'UthmanicHafs';
export const QURAN_COMMON_FAMILY = 'QuranCommon';
export const SURAH_NAME_FAMILY = 'SurahNameHeader';
// quran-common draws the surah frame for the ligature "header" and the printed Bismillah for U+FDFD
export const FRAME_LIGATURE = 'header';
export const BISMILLAH_GLYPH = '﷽';

// The small fonts every screen uses (the list's surah names, the frame and Bismillah, the fallback), loaded at start
export const APP_FONTS: Record<string, number> = { [UTHMANIC_FAMILY]: UTHMANIC_FONT, [QURAN_COMMON_FAMILY]: QURAN_COMMON_FONT, [SURAH_NAME_FAMILY]: SURAH_NAME_FONT };

const loadedJuzs = new Map<number, JuzText>();
const surahCache = new Map<number, AppSurah>();
const pageLinesCache = new Map<number, PageLine[]>();
// Where each page's font comes from: a bundled asset (Juz ʿAmma) or a file of a downloaded pack
const pageFontSources = new Map<number, number | string>();
const loadedPageFonts = new Set<number>();
const textListeners = new Set<() => void>();
let textRevision = 0;

for (const [page, asset] of Object.entries(QCF_PAGE_FONTS)) pageFontSources.set(Number(page), asset);
addJuzText(builtInJuz as JuzText);

// Every surah of the Quran, in order (from the built-in index; their words may still need a download)
export function allSurahs(): SurahInfo[] {
  return index.surahs;
}

// One surah's index entry, or undefined for a number outside 1–114
export function surahInfo(number: number): SurahInfo | undefined {
  return index.surahs[number - 1];
}

// Every juz, in order
export function allJuzs(): JuzInfo[] {
  return index.juzs;
}

// One juz's index entry
export function juzInfo(juz: number): JuzInfo | undefined {
  return index.juzs[juz - 1];
}

// The first ayah of every hizb, in order ("1:1", "2:75", …)
export function hizbStarts(): string[] {
  return index.hizbs;
}

// The sajdah of an ayah ("22:77"), or undefined for an ayah without one
export function sajdahOf(ayahKey: string): SajdahInfo | undefined {
  return index.sajdahs.find((sajdah) => sajdah.ayah === ayahKey);
}

// The juz whose words are on a page (two where a juz starts part-way down a page)
export function juzsOfPage(page: number): number[] {
  return index.juzs.filter((juz) => juz.firstPage <= page && page <= juz.lastPage).map((juz) => juz.juz);
}

// The surahs with words on a page, in order
export function surahsOnPage(page: number): SurahInfo[] {
  return index.surahs.filter((surah) => surah.firstPage <= page && page <= surah.lastPage);
}

// Adds a juz's words (built in, or read from its pack, with its page fonts' files); what uses them draws again
export function addJuzText(text: JuzText, fontFiles: Record<number, string> = {}): void {
  loadedJuzs.set(text.juz, text);
  for (const [page, uri] of Object.entries(fontFiles)) {
    if (!pageFontSources.has(Number(page))) pageFontSources.set(Number(page), uri);
  }
  textChanged();
}

// Forgets a juz's words and its page fonts' files (its pack was deleted)
export function removeJuzText(juz: number): void {
  loadedJuzs.delete(juz);
  const info = juzInfo(juz);
  for (let page = info?.firstPage ?? 1; page <= (info?.lastPage ?? 0); page++) {
    const stillLoaded = juzsOfPage(page).some((other) => loadedJuzs.has(other));
    if (typeof pageFontSources.get(page) === 'string' && !stillLoaded) pageFontSources.delete(page);
  }
  textChanged();
}

// True when a juz's words are in memory
export function isJuzLoaded(juz: number): boolean {
  return loadedJuzs.has(juz);
}

// Clears what was assembled from the loaded juz and tells the screens
function textChanged(): void {
  surahCache.clear();
  pageLinesCache.clear();
  textRevision++;
  textListeners.forEach((listener) => listener());
}

// The current text revision, outside React
export function currentTextRevision(): number {
  return textRevision;
}

// A number that changes whenever juz are added or removed, so a screen re-reads pages and surahs
export function useTextRevision(): number {
  return useSyncExternalStore(
    (listener) => {
      textListeners.add(listener);
      return () => textListeners.delete(listener);
    },
    () => textRevision,
  );
}

// A whole surah, once every juz it spans is loaded; otherwise undefined
export function surahByNumber(number: number): AppSurah | undefined {
  const cached = surahCache.get(number);
  if (cached !== undefined) return cached;
  const info = surahInfo(number);
  if (info === undefined || !info.juzs.every((juz) => loadedJuzs.has(juz))) return undefined;
  const surah = loadedPartOf(info);
  if (surah !== undefined) surahCache.set(number, surah);
  return surah;
}

// One ayah's words from a loaded juz (Search draws it with its page's glyphs), or undefined while its juz is not loaded
export function loadedAyah(surah: number, ayah: number): AppAyah | undefined {
  for (const juz of surahInfo(surah)?.juzs ?? []) {
    const found = loadedJuzs.get(juz)?.surahs.find((part) => part.number === surah)?.ayahs.find((entry) => entry.ayah === ayah);
    if (found !== undefined) return found;
  }
  return undefined;
}

// The ayahs of a surah that the loaded juz hold, in order, or undefined when none are loaded
function loadedPartOf(info: SurahInfo): AppSurah | undefined {
  const ayahs: AppAyah[] = [];
  for (const juz of info.juzs) {
    const part = loadedJuzs.get(juz)?.surahs.find((surah) => surah.number === info.number);
    if (part !== undefined) ayahs.push(...part.ayahs);
  }
  if (ayahs.length === 0) return undefined;
  return { number: info.number, nameArabic: info.nameArabic, nameSimple: info.nameSimple, bismillahPrefix: info.bismillahPrefix, ayahs };
}

// True when every juz with words on a page is loaded, so the page can be drawn in full
export function isPageReady(page: number): boolean {
  return juzsOfPage(page).every((juz) => loadedJuzs.has(juz));
}

// The 15 lines of one Madani page, from the loaded words of every surah on it (and of a surah starting on the next
// page, whose frame may sit at the bottom of this one)
export function pageLines(page: number): PageLine[] {
  const cached = pageLinesCache.get(page);
  if (cached !== undefined) return cached;
  const nearby = index.surahs.filter((surah) => surah.firstPage <= page + 1 && page <= surah.lastPage);
  const parts = nearby.map(loadedPartOf).filter((surah) => surah !== undefined);
  const lines = pageLinesOf(parts, page);
  pageLinesCache.set(page, lines);
  return lines;
}

// A page's 15 line widths in em at font size 1 (0 for a line without words), or undefined before its juz is loaded
export function pageLineWidths(page: number): number[] | undefined {
  for (const juz of juzsOfPage(page)) {
    const widths = loadedJuzs.get(juz)?.lineWidths[String(page)];
    if (widths !== undefined) return widths;
  }
  return undefined;
}

// The four words of 1:1: the engine listens for them before a surah (the page draws the Bismillah as one glyph)
export function bismillahWords(): AppWord[] {
  return index.bismillah;
}

// The font family of one Madani page's QCF v2 glyphs
export function pageFontFamily(page: number): string {
  return `qcf2-p${page}`;
}

// The ligature that draws a surah's name in the surah-name font, e.g. "surah108"
export function surahNameLigature(surah: number): string {
  return `surah${String(surah).padStart(3, '0')}`;
}

// True once a page's font is loaded, so its glyphs can be drawn
export function isPageFontLoaded(page: number): boolean {
  return loadedPageFonts.has(page);
}

// Loads the fonts of some pages that are not loaded yet (each word is one glyph in its page's font)
export async function loadPageFonts(pages: number[]): Promise<void> {
  const fonts: Record<string, number | string> = {};
  const loading: number[] = [];
  for (const page of pages) {
    const source = pageFontSources.get(page);
    if (loadedPageFonts.has(page) || source === undefined) continue;
    fonts[pageFontFamily(page)] = source;
    loading.push(page);
  }
  if (loading.length === 0) return;
  await Font.loadAsync(fonts);
  loading.forEach((page) => loadedPageFonts.add(page));
}

// Loads the page fonts a surah needs
export async function loadSurahFonts(surah: AppSurah): Promise<void> {
  const pages = new Set<number>();
  for (const ayah of surah.ayahs) {
    for (const word of ayah.words) if (word.page !== null) pages.add(word.page);
    if (ayah.end !== null) pages.add(ayah.end.page);
  }
  await loadPageFonts([...pages]);
}

export { pagesOfSurah, pageWordKeys } from './page-layout';
