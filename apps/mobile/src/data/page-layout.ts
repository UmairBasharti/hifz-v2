// The Madani page layout from the bundled text: which words, ayah-end markers, surah frames and Bismillah lines sit on
// each of a page's 15 lines. Pure functions over the surahs passed in (no fonts, no React), so node can test them
// (apps/mobile/test/page-layout.test.ts)

export type AppWord = {
  key: string;
  word: number;
  textUthmani: string;
  textMatch: string;
  glyph: string | null;
  page: number | null;
  line: number | null;
  startsWithHamzatWasl: boolean;
};

export type AppAyah = {
  key: string;
  ayah: number;
  end: { glyph: string; page: number; line: number } | null;
  words: AppWord[];
};

export type AppSurah = {
  number: number;
  nameArabic: string;
  nameSimple: string;
  bismillahPrefix: boolean;
  ayahs: AppAyah[];
};

// One juz's words as built (MUSHAF_DATA §8.2): the part of each surah in it, and its pages' line widths in em at font
// size 1, measured from the page fonts at build time so a page is laid out without measuring it on the phone
export type JuzText = {
  juz: number;
  surahs: { number: number; ayahs: AppAyah[] }[];
  lineWidths: Record<string, number[]>;
};

// One token on a Mushaf line: a word (with its surah) or an ayah-end marker
export type PageToken =
  | { kind: 'word'; key: string; word: AppWord; surah: number }
  | { kind: 'end'; key: string; glyph: string; page: number; ayahKey: string; lastWordKey: string };

// One of the 15 lines of a Madani page: words, a surah-name frame, the Bismillah, or nothing (filler)
export type PageLine =
  | { kind: 'words'; line: number; tokens: PageToken[] }
  | { kind: 'header'; line: number; surah: AppSurah }
  | { kind: 'bismillah'; line: number; surah: AppSurah }
  | { kind: 'blank'; line: number };

export const LINES_PER_PAGE = 15;

// The shape of a Mushaf's pages: how many lines, and how wide a full line is in em (it sets the text size, and with it
// the height of every line)
export type PageShape = { linesPerPage: number; lineEm: number };
// The Madani print: 15 lines, a full line about 15.75 em in its page font (MushafPage); the Indo-Pak 15-line pages take
// the same shape, so the two look alike (the owner's wish, 2026-11-21)
export const MADANI_SHAPE: PageShape = { linesPerPage: LINES_PER_PAGE, lineEm: 15.75 };

// The 15 lines of one Madani page (13 on an Indo-Pak 13-line page), from every surah given that is on it (a surah may
// be given in part: the ayahs of the juz that are loaded). quran.com's data places words and ayah-end glyphs on page
// lines; the lines with no words before a surah's first ayah hold its name frame and its Bismillah
export function pageLinesOf(surahs: AppSurah[], page: number, linesPerPage = LINES_PER_PAGE): PageLine[] {
  const tokensByLine = new Map<number, PageToken[]>();
  const surahStartLine = new Map<number, AppSurah>();
  for (const surah of surahs) collectSurahTokens(surah, page, tokensByLine, surahStartLine);
  const lines: PageLine[] = [];
  for (let line = 1; line <= linesPerPage; line++) {
    const tokens = tokensByLine.get(line);
    lines.push(tokens !== undefined ? { kind: 'words', line, tokens } : { kind: 'blank', line });
  }
  for (const [startLine, surah] of surahStartLine) placeSurahOpening(lines, startLine, surah);
  placeOpeningOnNextPage(surahs, lines, page);
  return lines;
}

// Adds one surah's words and ayah-end glyphs on the page to their lines, and notes where an ayah 1 begins
function collectSurahTokens(surah: AppSurah, page: number, tokensByLine: Map<number, PageToken[]>, surahStartLine: Map<number, AppSurah>): void {
  const add = (line: number | null, token: PageToken) => {
    if (line === null) return;
    const list = tokensByLine.get(line) ?? [];
    list.push(token);
    tokensByLine.set(line, list);
  };
  for (const ayah of surah.ayahs) {
    for (const word of ayah.words) {
      if (word.page !== page) continue;
      if (ayah.ayah === 1 && word.word === 1 && word.line !== null) surahStartLine.set(word.line, surah);
      add(word.line, { kind: 'word', key: word.key, word, surah: surah.number });
    }
    const lastWordKey = ayah.words[ayah.words.length - 1]?.key ?? ayah.key;
    if (ayah.end !== null && ayah.end.page === page) add(ayah.end.line, { kind: 'end', key: `end-${ayah.key}`, glyph: ayah.end.glyph, page, ayahKey: ayah.key, lastWordKey });
  }
}

// Marks the empty lines just above a surah's first ayah as its name frame and (when it takes one) its Bismillah
function placeSurahOpening(lines: PageLine[], startLine: number, surah: AppSurah): void {
  const bismillahLine = surah.bismillahPrefix ? startLine - 1 : 0;
  const headerLine = surah.bismillahPrefix ? startLine - 2 : startLine - 1;
  if (bismillahLine >= 1 && lines[bismillahLine - 1]?.kind === 'blank') lines[bismillahLine - 1] = { kind: 'bismillah', line: bismillahLine, surah };
  if (headerLine >= 1 && lines[headerLine - 1]?.kind === 'blank') lines[headerLine - 1] = { kind: 'header', line: headerLine, surah };
}

// A surah that starts near the top of the next page puts the part of its opening that does not fit there at the
// bottom of this page: the name frame on this page's last line and the Bismillah on the next page's line 1, or both
// here when the surah starts on the next page's line 1
function placeOpeningOnNextPage(surahs: AppSurah[], lines: PageLine[], page: number): void {
  const nextSurah = surahs.find((surah) => surah.ayahs[0]?.ayah === 1 && surah.ayahs[0].words[0]?.page === page + 1);
  const startLine = nextSurah?.ayahs[0]?.words[0]?.line ?? null;
  if (nextSurah === undefined || startLine === null) return;
  const opening: ('header' | 'bismillah')[] = nextSurah.bismillahPrefix ? ['header', 'bismillah'] : ['header'];
  const missing = opening.slice(0, Math.max(0, opening.length - (startLine - 1)));
  if (missing.length === 0) return;
  const trailing = lines.filter((line) => line.kind === 'blank' && lines.slice(line.line).every((later) => later.kind === 'blank'));
  const slots = trailing.slice(-missing.length);
  slots.forEach((slot, index) => {
    lines[slot.line - 1] = missing[index] === 'bismillah' ? { kind: 'bismillah', line: slot.line, surah: nextSurah } : { kind: 'header', line: slot.line, surah: nextSurah };
  });
}

// The Madani pages a surah's words are on, in order
export function pagesOfSurah(surah: AppSurah): number[] {
  const pages = new Set<number>();
  for (const ayah of surah.ayahs) for (const word of ayah.words) if (word.page !== null) pages.add(word.page);
  return [...pages].sort((first, second) => first - second);
}

// The keys of every word drawn on a page (for re-drawing only the pages whose words changed)
export function pageWordKeys(lines: PageLine[]): string[] {
  const keys: string[] = [];
  for (const line of lines) {
    if (line.kind !== 'words') continue;
    for (const token of line.tokens) if (token.kind === 'word') keys.push(token.key);
  }
  return keys;
}
