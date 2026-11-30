// What differs between the Mushafs the app can show (Settings → Mushaf): the Madani print, downloaded juz by juz, and
// the Indo-Pak ones (15-line, or 13-line in two editions), built in. Each has its own pages, so a surah's words, its first page, a para's pages and
// an ayah's page depend on the style
import { currentSettings } from '../recitation/settings';
import type { MushafStyle } from '../recitation/settings';
import { indoPakJuzPages, indoPakLinesPerPage, indoPakNominalLineEm, indoPakPageCount, indoPakPageOfAyah, indoPakSurah } from './indopak';
import { isJuzOnPhone } from './packs';
import { MADANI_SHAPE } from './page-layout';
import type { PageShape } from './page-layout';
import { juzInfo, PAGE_COUNT, surahByNumber } from './quran';
import type { AppSurah, SurahInfo } from './quran';

// The shape of this style's pages: the Madani one for the Madani and Indo-Pak 15-line pages, 13 lines sized for their
// own full line (the build measured it) on an Indo-Pak 13-line page
// The number an ayah carries in the Mushaf in use (owner, 2026-11-30: "for Indo-Pak the Bismillah shouldn't hold ayah
// number 1, just like the Arabic verse doesn't"): the Indo-Pak print leaves Al-Fatihah's Bismillah unnumbered, counts
// from الحمد لله and splits the last ayah in two (6 and 7); the Madani print numbers the Bismillah 1. Inside, the app
// keeps the Madani keys; only the number shown changes. Null: the ayah shows no number
export function ayahNumberLabel(style: MushafStyle, surah: number, ayah: number): string | null {
  if (style !== 'indopak' || surah !== 1) return String(ayah);
  if (ayah === 1) return null;
  if (ayah === 7) return '6–7';
  return String(ayah - 1);
}

export function pageShapeFor(style: MushafStyle): PageShape {
  if (style === 'madani' || indoPakLinesPerPage() === MADANI_SHAPE.linesPerPage) return MADANI_SHAPE;
  return { linesPerPage: indoPakLinesPerPage(), lineEm: indoPakNominalLineEm() };
}

// A name for the Mushaf in use that tells its pages apart ("madani", "indopak-15", "indopak-13-taj"), for what is kept
// per Mushaf (the last page read)
export function mushafKey(style: MushafStyle): string {
  return style === 'madani' ? 'madani' : `indopak-${currentSettings().indoPakEdition}`;
}

// A surah's words with the pages and lines of this style, or undefined when its Madani juz are not loaded yet
export function surahForStyle(style: MushafStyle, number: number): AppSurah | undefined {
  return style === 'indopak' ? indoPakSurah(number) : surahByNumber(number);
}

// True when a surah's pages need a download first (only Madani juz outside Juz ʿAmma do)
export function needsDownload(style: MushafStyle, info: SurahInfo): boolean {
  return style === 'madani' && !info.juzs.every(isJuzOnPhone);
}

// How many pages this style's Mushaf has
export function pageCountFor(style: MushafStyle): number {
  return style === 'indopak' ? indoPakPageCount() : PAGE_COUNT;
}

// The page a surah starts on
export function firstPageOfSurah(style: MushafStyle, info: SurahInfo): number {
  return style === 'indopak' ? indoPakPageOfAyah(info.number, 1) : info.firstPage;
}

// The reader opened at a surah (owner, 2026-11-29, as quran.com: a surah opens Ayah by ayah | Reading, as a juz does):
// its first page, with the ayah view starting at its first ayah
export function surahLink(style: MushafStyle, info: SurahInfo): string {
  return `/read/${firstPageOfSurah(style, info)}?surah=${info.number}`;
}

// The reader opened at an ayah inside a surah (a surah's part of a juz on Home, owner 2026-11-29: the same screen as a
// surah opened from the Surah list): the page the ayah starts on, the ayah view starting at it
export function ayahLink(style: MushafStyle, surah: number, ayah: number, madaniPage: number): string {
  return `/read/${pageOfAyahFor(style, surah, ayah, madaniPage)}?surah=${surah}&ayah=${ayah}`;
}

// The page an ayah starts on (the Madani page is given by the caller, from the built-in index or search)
export function pageOfAyahFor(style: MushafStyle, surah: number, ayah: number, madaniPage: number): number {
  return style === 'indopak' ? indoPakPageOfAyah(surah, ayah) : madaniPage;
}

// A juz's (para's) first and last page
export function juzPagesFor(style: MushafStyle, juz: number): { firstPage: number; lastPage: number } {
  if (style === 'indopak') return indoPakJuzPages(juz);
  const info = juzInfo(juz);
  return { firstPage: info?.firstPage ?? 1, lastPage: info?.lastPage ?? 1 };
}
