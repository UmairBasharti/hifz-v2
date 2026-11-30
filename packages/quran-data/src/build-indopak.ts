// The Indo-Pak 15-line Mushaf as the app draws it (MUSHAF_DATA §6): the Qudratullah layout quran.com uses (610 pages),
// from the fetch-indopak cache. Every word keeps our key, so recitation and marks work the same as on the Madani pages;
// each word carries its Indo-Pak text with its own page and line, plus what the recitation needs (Uthmani and
// letters-only text, hamzat al-waṣl), so the Indo-Pak pages work for all 114 surahs without a juz download. Also the
// details an Indo-Pak reader expects on the page: each surah's place of revelation and number of rukus, where each ruku
// ends, each ayah's manzil and juz, and the juz names.
// The words and ayah ends are drawn from QUL's Indo-Pak text by QUL's Indo-Pak font (indopak-qul-text.ts, MUSHAF_DATA
// §6.3), which places every sign, ring, number and ruku sign as print does; each word gets room for the signs that reach
// past it, so no sign touches the next word, and a line's first and last word room for ink that reaches past the line.
// Each line's width is measured here by shaping its words with the font (HarfBuzz, the shaper Android uses), so the app
// draws a page at once with every line filling the width, like the Madani pages; the build then lays every line out as the
// app does and stops if any sign touches another word or any line touches the next.
// The Indo-Pak 13-line Mushafs (buildIndoPak13: the Qudratullah and the Taj Company editions, from QUL's layouts through
// import-indopak13) are the same data with each word and ayah end on its 13-line page and line, so every Indo-Pak Mushaf
// reads the same
import fs from 'node:fs';
import path from 'node:path';
import * as harfbuzz from 'harfbuzzjs';
import { INDOPAK15_CACHE } from './fetch-indopak.ts';
import type { IndoPakAyah, IndoPakChapter, IndoPakGlyph, IndoPakSurahLayout } from './fetch-indopak.ts';
import { INDOPAK13_CACHE } from './import-indopak13.ts';
import type { Indopak13Edition, Indopak13Line, Indopak13Word } from './import-indopak13.ts';
import { bidiClass, qulTextOfAyahs, scriptPositions, splitWordIndex } from './indopak-qul-text.ts';
import type { QulAyahText } from './indopak-qul-text.ts';
import type { QuranAyah, QuranSurah } from './types.ts';

// [Indo-Pak text as QUL's font draws it, Uthmani text, letters-only text, page, line, starts with hamzat al-waṣl (1) or
// not (0), the room before it and after it in em (for signs that reach past the word, and at a line's start or end for
// ink that reaches past the line)]
type IndoPakWordData = [string, string, string, number, number, number, number, number];

// [ayah number, words, ayah-end page, ayah-end line, ends a ruku (1) or not (0), manzil, juz, the ayah end as QUL's font
// draws it (ring, number, signs, ruku sign, quarter marks and labels), the room before it and after it in em]
type IndoPakAyahData = [number, IndoPakWordData[], number, number, number, number, number, string, number, number];

// One surah: its place of revelation, how many rukus it has, and its ayahs
interface IndoPakSurahData {
  number: number;
  makki: boolean;
  rukus: number;
  ayahs: IndoPakAyahData[];
}

// What indopak15.json (and the 13-line files) hold. lineWidths[page - 1][line - 1] is the width in em of a line's words
// and ayah ends with their room, side by side (0 for a line without words); the app adds the space between them.
// nominalLineEm is the width the app's text size is chosen for: a full line is about that wide
export interface IndoPakData {
  pageCount: number;
  linesPerPage: number;
  nominalLineEm: number;
  juzNames: string[];
  bismillah: string;
  surahs: IndoPakSurahData[];
  lineWidths: number[][];
}

// The app's line fit (apps/mobile/src/data/indopak-fit.ts), repeated here so the build can lay lines out as the app does
// and check them: the usual and the loosest space between words, the most a line is stretched or narrowed, the share of
// the width a stretched line fills, and when a line counts as short
const WORD_GAP_EM = 0.15;
const LOOSE_GAP_EM = 0.35;
const MAX_STRETCH = 1.12;
const MAX_NARROW = 0.86;
const FILL_SHARE = 0.99;
const SHORT_LINE_SHARE = 0.8;
// The text size is chosen so that a line this much wider than the median full line fills the width (16 em for the
// 15.4 em median of the quran.com text, owner-approved 2026-11-21)
const NOMINAL_OVER_MEDIAN = 1.04;
// The app's page (MushafPage): its line height is 1.85 times the text size of a Madani page, whose full line is 15.75 em,
// for 15 lines; a 13-line page keeps the page's height, so its lines are 15/13 as tall
const MADANI_LINE_EM = 15.75;
const LINE_HEIGHT_RATIO = 1.85;
const MADANI_LINES = 15;
// The clear space kept between a sign and the next word, and between ink and the edge of the text area
const SIGN_MARGIN_EM = 0.06;
// Two glyph boxes overlapping by more than this, both ways, touch
const TOUCH_EM = 0.02;

// The quran.com text writes the jazm as U+06E1, Unicode's Indo-Pak jazm, but the Indo-Pak font draws U+06E1 as the
// round Arab sukun and U+0652 as the Indo-Pak jazm (the open hook, unlike the closed loop of the damma). 238 words also
// mix both. So every jazm is written U+0652, which the font draws as Indo-Pak readers expect (owner, 2026-11-21)
const SOURCE_JAZM = new RegExp(String.fromCharCode(0x06e1), 'g');
const INDOPAK_JAZM = String.fromCharCode(0x0652);

// The sajdah sign (۩) after a sajdah ayah's last word in the quran.com text, never part of a para's name
const SAJDAH_SIGN = /[\s\u200F]*\u06E9/g;

// How many words of each juz's first ayah make its traditional name (الٓمّٓ, سَيَقُوْلُ, تِلْكَ الرُّسُلُ, …, عَمَّ)
export const JUZ_NAME_WORDS = [1, 1, 2, 2, 1, 3, 2, 2, 2, 1, 1, 3, 2, 1, 2, 2, 1, 2, 2, 2, 3, 2, 2, 2, 2, 1, 3, 3, 2, 1];

// Builds the Indo-Pak 15-line data from the built text, the Indo-Pak cache and QUL's Indo-Pak text
export function buildIndoPak(surahs: QuranSurah[], wordFontPath: string): IndoPakData {
  const surahData = indoPakSurahs(surahs);
  separateSurahOpenings(surahData, surahs, 15);
  centreFirstPages(surahData, surahs, 15);
  return finish(surahData, surahs, wordFontPath, 15);
}

// Builds the data of one Indo-Pak 13-line edition: the 15-line data with every word and ayah end on its page and line of
// that edition's QUL layout, which already leaves the lines for each surah's header and Bismillah
export function buildIndoPak13(surahs: QuranSurah[], wordFontPath: string, edition: Indopak13Edition): IndoPakData {
  const surahData = indoPakSurahs(surahs);
  placeOnThirteenLines(surahData, surahs, edition);
  centreFirstPages(surahData, surahs, 13);
  return finish(surahData, surahs, wordFontPath, 13);
}

// Every surah's Indo-Pak data from the built text and the Indo-Pak cache, on the 15-line pages
function indoPakSurahs(surahs: QuranSurah[]): IndoPakSurahData[] {
  const chapters = readJson<IndoPakChapter[]>(path.join(INDOPAK15_CACHE, 'chapters.json'));
  const layouts = surahs.map((surah) => readJson<IndoPakSurahLayout>(path.join(INDOPAK15_CACHE, 'layout', `s${surah.number}.json`)));
  return surahs.map((surah, index) => indoPakSurah(surah, layouts[index] as IndoPakSurahLayout, chapters));
}

// Once every word is on its page and line: the para names (from the quran.com text, drawn in either Mushaf's font),
// then QUL's text in place of it, the room for signs, the lines measured and laid out as the app will, and the check
function finish(surahData: IndoPakSurahData[], surahs: QuranSurah[], wordFontPath: string, linesPerPage: number): IndoPakData {
  const juzNames = JUZ_NAME_WORDS.map((_count, index) => juzName(index + 1, surahData));
  const qulText = qulTextOfAyahs(surahs);
  useQulText(surahData, surahs, qulText);
  const pageCount = Math.max(...surahData.flatMap((surah) => surah.ayahs.map((ayah) => ayah[2])));
  const shaper = makeShaper(wordFontPath);
  giveRoom(surahData, shaper);
  const lineWidths = measureLines(surahData, pageCount, linesPerPage, shaper);
  const nominalLineEm = nominalWidth(surahData, lineWidths);
  checkNoClash(surahData, shaper, lineWidths, nominalLineEm, linesPerPage);
  return {
    pageCount,
    linesPerPage,
    nominalLineEm,
    juzNames,
    bismillah: (qulText.get('1:1')?.words ?? []).join(' '),
    surahs: surahData,
    lineWidths,
  };
}

// Puts QUL's text on every word and ayah end
function useQulText(data: IndoPakSurahData[], surahs: QuranSurah[], qulText: Map<string, QulAyahText>): void {
  data.forEach((surah, surahIndex) => {
    surah.ayahs.forEach((ayah, ayahIndex) => {
      const key = surahs[surahIndex]?.ayahs[ayahIndex]?.key ?? '';
      const text = qulText.get(key);
      if (text === undefined) throw new Error(`${key} has no QUL text`);
      ayah[1].forEach((word, index) => {
        word[0] = text.words[index] ?? '';
      });
      ayah[7] = text.end;
    });
  });
}

// Moves every word and ayah end to its page and line in the 13-line layout (import-indopak13). The layout's script has
// each ayah's words and then its ayah-end marker; where it writes بَعْدَ مَا as two words (2:181, 8:6, 13:37) our one
// word takes the place of the first. Any other difference stops the build
function placeOnThirteenLines(data: IndoPakSurahData[], surahs: QuranSurah[], edition: Indopak13Edition): void {
  const lines = readJson<Indopak13Line[]>(path.join(INDOPAK13_CACHE, edition, 'lines.json'));
  const words = readJson<Indopak13Word[]>(path.join(INDOPAK13_CACHE, 'script.json'));
  const placeOfId = placesOfWordIds(lines);
  const idsByAyah = new Map<string, number[]>();
  for (const [id, location] of words) {
    const ayahKey = location.split(':').slice(0, 2).join(':');
    idsByAyah.set(ayahKey, [...(idsByAyah.get(ayahKey) ?? []), id]);
  }
  data.forEach((surah, surahIndex) => {
    surah.ayahs.forEach((ayah, ayahIndex) => placeAyahOnThirteenLines(ayah, surahs[surahIndex]?.ayahs[ayahIndex], idsByAyah, placeOfId));
  });
}

// The page and line of every word id on the 13-line layout's ayah lines
function placesOfWordIds(lines: Indopak13Line[]): Map<number, { page: number; line: number }> {
  const places = new Map<number, { page: number; line: number }>();
  for (const [page, line, type, , first, last] of lines) {
    if (type !== 'ayah' || first === null || last === null) continue;
    for (let id = first; id <= last; id++) places.set(id, { page, line });
  }
  return places;
}

// One ayah's words and end marker on their 13-line pages and lines
function placeAyahOnThirteenLines(ayah: IndoPakAyahData, source: QuranAyah | undefined, idsByAyah: Map<string, number[]>, placeOfId: Map<number, { page: number; line: number }>): void {
  if (source === undefined) throw new Error(`Surah data and text disagree at ayah ${ayah[0]}`);
  const ids = idsByAyah.get(source.key) ?? [];
  const positions = scriptPositions(source, ids.length);
  const placeOf = (position: number) => {
    const place = placeOfId.get(ids[position] ?? 0);
    if (place === undefined) throw new Error(`${source.key}: word ${position + 1} of the 13-line script is on no line`);
    return place;
  };
  ayah[1].forEach((word, index) => {
    const place = placeOf(positions[index] ?? 0);
    word[3] = place.page;
    word[4] = place.line;
  });
  reportSplitWordAcrossLines(source, ids.length, placeOf);
  const end = placeOf(ids.length - 1);
  ayah[2] = end.page;
  ayah[3] = end.line;
}

// A word the script writes in two parts (بَعْدَ مَا) is drawn as one word, on the line of its first part; where the layout
// breaks the line between the parts (13:37 in the Qudratullah edition), the build says so
function reportSplitWordAcrossLines(source: QuranAyah, scriptCount: number, placeOf: (position: number) => { page: number; line: number }): void {
  if (scriptCount !== source.words.length + 2) return;
  const split = splitWordIndex(source);
  const first = placeOf(split);
  const second = placeOf(split + 1);
  if (first.page === second.page && first.line === second.line) return;
  console.log(`Indo-Pak 13-line: ${source.key}: the layout breaks word ${split + 1} (${source.words[split]?.textUthmani}) between page ${first.page} line ${first.line} and page ${second.page} line ${second.line}; it is drawn whole on the first`);
}

// One word or ayah end on a page line: its text, and where its room is kept
interface LineToken {
  text: string;
  roomBefore: () => number;
  roomAfter: () => number;
  setRoom: (before: number, after: number) => void;
}

// Every page line's words and ayah ends in reading order, by "page:line"
function tokensByLine(data: IndoPakSurahData[]): Map<string, LineToken[]> {
  const lines = new Map<string, LineToken[]>();
  const add = (page: number, line: number, token: LineToken) => lines.set(`${page}:${line}`, [...(lines.get(`${page}:${line}`) ?? []), token]);
  data.flatMap((surah) => surah.ayahs).forEach((ayah) => {
    for (const word of ayah[1]) {
      add(word[3], word[4], { text: word[0], roomBefore: () => word[6], roomAfter: () => word[7], setRoom: (before, after) => { word[6] = before; word[7] = after; } });
    }
    add(ayah[2], ayah[3], { text: ayah[7], roomBefore: () => ayah[8], roomAfter: () => ayah[9], setRoom: (before, after) => { ayah[8] = before; ayah[9] = after; } });
  });
  return lines;
}

// Room before and after every word and ayah end for the ink that reaches past it (signs, labels, letter tails), plus a
// small margin, so nothing touches the next word or leaves the line
function giveRoom(data: IndoPakSurahData[], shaper: Shaper): void {
  for (const tokens of tokensByLine(data).values()) {
    for (const token of tokens) {
      const layout = shaper.layout(token.text);
      token.setRoom(round(withMargin(reachBefore(layout.boxes, layout.advance))), round(withMargin(reachAfter(layout.boxes))));
    }
  }
}

// How far glyph boxes reach past a token's start (its right edge: x beyond its width)
function reachBefore(boxes: GlyphBox[], advance: number): number {
  return Math.max(0, ...boxes.map((box) => box.x1 - advance));
}

// How far glyph boxes reach past a token's end (its left edge: x below 0)
function reachAfter(boxes: GlyphBox[]): number {
  return Math.max(0, ...boxes.map((box) => -box.x0));
}

// A reach with the clear margin added, or nothing when nothing reaches past
function withMargin(reach: number): number {
  return reach > 0.01 ? reach + SIGN_MARGIN_EM : 0;
}

// Every line's width in em: its words and ayah ends in the Indo-Pak font, each with its room, side by side
function measureLines(data: IndoPakSurahData[], pageCount: number, linesPerPage: number, shaper: Shaper): number[][] {
  const widths = Array.from({ length: pageCount }, () => new Array<number>(linesPerPage).fill(0));
  for (const [key, tokens] of tokensByLine(data)) {
    const [page = 0, line = 0] = key.split(':').map(Number);
    const row = widths[page - 1];
    if (row !== undefined) row[line - 1] = round(tokens.reduce((total, token) => total + token.roomBefore() + shaper.layout(token.text).advance + token.roomAfter(), 0));
  }
  return widths;
}

// The width the app's text size is chosen for: the median full line (lines shorter than SHORT_LINE_SHARE of the median
// left out) with the usual space between words, times NOMINAL_OVER_MEDIAN, to a tenth of an em
function nominalWidth(data: IndoPakSurahData[], lineWidths: number[][]): number {
  const naturals: number[] = [];
  for (const [key, tokens] of tokensByLine(data)) {
    const [page = 0, line = 0] = key.split(':').map(Number);
    if (page > 2) naturals.push((lineWidths[page - 1]?.[line - 1] ?? 0) + (tokens.length - 1) * WORD_GAP_EM);
  }
  const median = (values: number[]) => [...values].sort((first, second) => first - second)[Math.floor(values.length / 2)] ?? 0;
  const all = median(naturals);
  return Math.round(median(naturals.filter((width) => width >= all * SHORT_LINE_SHARE)) * NOMINAL_OVER_MEDIAN * 10) / 10;
}

// A glyph's outline box in em, x from its token's left edge, y up from the baseline
interface GlyphBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

// A glyph box placed on the page (em at the page's text size; x across the text area, y up from the line's baseline),
// with the token it belongs to
interface PlacedBox extends GlyphBox {
  token: number;
}

// How the app fits a line (indopak-fit.ts), in em at the page's text size with the text area nominalEm wide: the size of
// the line's text (1, or smaller for a line too long to narrow enough), the row's width before its stretch, and the stretch
function fitLine(widthEm: number, tokenCount: number, mayBeShort: boolean, nominalEm: number): { size: number; rowWidth: number; scale: number } {
  const gaps = Math.max(0, tokenCount - 1);
  const natural = widthEm + gaps * WORD_GAP_EM;
  if (mayBeShort && natural < nominalEm * SHORT_LINE_SHARE) return { size: 1, rowWidth: natural, scale: 1 };
  const loosest = natural + gaps * (LOOSE_GAP_EM - WORD_GAP_EM);
  let scale = 1;
  if (loosest < nominalEm) scale = Math.min(MAX_STRETCH, nominalEm / loosest);
  else if (natural > nominalEm * FILL_SHARE) scale = (nominalEm * FILL_SHARE) / natural;
  if (scale >= MAX_NARROW) return { size: 1, rowWidth: nominalEm / scale, scale };
  return { size: scale / MAX_NARROW, rowWidth: nominalEm / MAX_NARROW, scale: MAX_NARROW };
}

// Every glyph box of a line as the app lays it out: the row centred in the text area and stretched about its middle, its
// tokens from the right edge with the space between them spread evenly (or the usual space on a short, centred line)
function placeLine(tokens: LineToken[], widthEm: number, mayBeShort: boolean, nominalEm: number, shaper: Shaper): PlacedBox[] {
  const fit = fitLine(widthEm, tokens.length, mayBeShort, nominalEm);
  const gaps = Math.max(1, tokens.length - 1);
  const gap = tokens.length > 1 ? (fit.rowWidth - widthEm * fit.size) / gaps : 0;
  const toPage = (x: number) => nominalEm / 2 + (x - fit.rowWidth / 2) * fit.scale;
  const boxes: PlacedBox[] = [];
  let cursor = fit.rowWidth;
  tokens.forEach((token, index) => {
    const layout = shaper.layout(token.text);
    const textLeft = cursor - (token.roomBefore() + layout.advance) * fit.size;
    for (const box of layout.boxes) {
      boxes.push({ ...box, token: index, x0: toPage(textLeft + box.x0 * fit.size), x1: toPage(textLeft + box.x1 * fit.size), y0: box.y0 * fit.size, y1: box.y1 * fit.size });
    }
    cursor = textLeft - token.roomAfter() * fit.size - gap;
  });
  return boxes;
}

// Lays out every line as the app will and stops the build if any ink touches another word's or any line touches the line
// below; ink past the text area's edge is counted and reported
function checkNoClash(data: IndoPakSurahData[], shaper: Shaper, lineWidths: number[][], nominalEm: number, linesPerPage: number): void {
  const pitch = (LINE_HEIGHT_RATIO * nominalEm * MADANI_LINES) / (MADANI_LINE_EM * linesPerPage);
  const surahEnds = new Set(data.map((surah) => surah.ayahs[surah.ayahs.length - 1]).map((ayah) => `${ayah?.[2]}:${ayah?.[3]}`));
  const placed = new Map<string, PlacedBox[]>();
  for (const [key, tokens] of tokensByLine(data)) {
    const [page = 0, line = 0] = key.split(':').map(Number);
    placed.set(key, placeLine(tokens, lineWidths[page - 1]?.[line - 1] ?? 0, surahEnds.has(key) || page <= 2, nominalEm, shaper));
  }
  const wordTouches: string[] = [];
  const lineTouches: string[] = [];
  let pastEdge = 0;
  for (const [key, boxes] of placed) {
    const [page = 0, line = 0] = key.split(':').map(Number);
    if (wordsTouch(boxes)) wordTouches.push(key);
    if (boxes.some((box) => box.x0 < -TOUCH_EM || box.x1 > nominalEm + TOUCH_EM)) pastEdge++;
    const below = line < linesPerPage ? placed.get(`${page}:${line + 1}`) : undefined;
    if (below !== undefined && linesTouch(boxes, below, pitch)) lineTouches.push(key);
  }
  console.log(`Indo-Pak ${linesPerPage}-line: ${placed.size} lines laid out; ink touching another word: ${wordTouches.length}; a line touching the next: ${lineTouches.length}; ink past the edge: ${pastEdge}`);
  if (wordTouches.length > 0 || lineTouches.length > 0) {
    throw new Error(`Indo-Pak ${linesPerPage}-line: words touch on lines ${wordTouches.slice(0, 10).join(', ')}; lines touch the next at ${lineTouches.slice(0, 10).join(', ')}`);
  }
}

// True when any glyph of a token overlaps a glyph of the token beside it on the same line (letters, signs or labels)
function wordsTouch(boxes: PlacedBox[]): boolean {
  return boxes.some((box) => boxes.some((other) => other.token === box.token + 1 && boxesTouch(box, other, 0)));
}

// True when any glyph of a line overlaps any glyph of the line below it (one line height, pitch em, lower)
function linesTouch(above: PlacedBox[], below: PlacedBox[], pitch: number): boolean {
  const lowest = Math.min(...above.map((box) => box.y0));
  const reaching = below.filter((box) => box.y1 - pitch > lowest);
  return reaching.some((low) => above.some((high) => boxesTouch(high, low, -pitch)));
}

// True when two boxes overlap by more than TOUCH_EM both ways (the second moved down by dy)
function boxesTouch(first: GlyphBox, second: GlyphBox, dy: number): boolean {
  const across = Math.min(first.x1, second.x1) - Math.max(first.x0, second.x0);
  const up = Math.min(first.y1, second.y1 + dy) - Math.max(first.y0, second.y0 + dy);
  return across > TOUCH_EM && up > TOUCH_EM;
}

// A text shaped in the Indo-Pak font: its width in em, and the outline box of each of its glyphs
interface Shaper {
  layout: (text: string) => { advance: number; boxes: GlyphBox[] };
}

// One piece of a text that the phone shapes on its own: where it is in the text, its direction and its script ('' for
// spaces and other characters that take the script of the characters around them)
interface TextPiece {
  start: number;
  end: number;
  rightToLeft: boolean;
  script: string;
}

// HarfBuzz's directions
const LEFT_TO_RIGHT = 4;
const RIGHT_TO_LEFT = 5;

// Shapes texts with HarfBuzz, the shaper Android uses, piece by piece as Android does (piecesOf; each text shaped once)
function makeShaper(fontPath: string): Shaper {
  const face = new harfbuzz.Face(new harfbuzz.Blob(fs.readFileSync(fontPath)));
  const font = new harfbuzz.Font(face);
  const glyphBoxes = new Map<number, [number, number, number, number] | null>();
  const layouts = new Map<string, { advance: number; boxes: GlyphBox[] }>();
  // A glyph's outline box in font units, from the points of its outline (null for an empty glyph)
  const glyphBox = (glyphId: number): [number, number, number, number] | null => {
    if (glyphBoxes.has(glyphId)) return glyphBoxes.get(glyphId) ?? null;
    const numbers = (font.glyphToPath(glyphId).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    let box: [number, number, number, number] | null = null;
    for (let index = 0; index + 1 < numbers.length; index += 2) {
      const x = numbers[index] ?? 0;
      const y = numbers[index + 1] ?? 0;
      box = box === null ? [x, x, y, y] : [Math.min(box[0], x), Math.max(box[1], x), Math.min(box[2], y), Math.max(box[3], y)];
    }
    glyphBoxes.set(glyphId, box);
    return box;
  };
  // One piece shaped, its glyphs' boxes added from the pen position; returns the pen position after it
  const shapePiece = (text: string, piece: TextPiece, startPen: number, boxes: GlyphBox[]): number => {
    const buffer = new harfbuzz.Buffer();
    buffer.addText(text, piece.start, piece.end - piece.start);
    buffer.setDirection(piece.rightToLeft ? RIGHT_TO_LEFT : LEFT_TO_RIGHT);
    buffer.setScript(piece.script === '' ? 'Zyyy' : piece.script);
    harfbuzz.shape(font, buffer);
    const positions = buffer.getGlyphPositions();
    let pen = startPen;
    buffer.getGlyphInfos().forEach((info, index) => {
      const position = positions[index];
      const box = glyphBox(info.codepoint);
      if (position !== undefined && box !== null) {
        const x = pen + position.xOffset;
        boxes.push({ x0: (x + box[0]) / face.upem, x1: (x + box[1]) / face.upem, y0: (position.yOffset + box[2]) / face.upem, y1: (position.yOffset + box[3]) / face.upem });
      }
      pen += position?.xAdvance ?? 0;
    });
    return pen;
  };
  return {
    layout: (text) => {
      const known = layouts.get(text);
      if (known !== undefined) return known;
      const boxes: GlyphBox[] = [];
      let pen = 0;
      for (const piece of visualOrder(piecesOf(text))) pen = shapePiece(text, piece, pen, boxes);
      const layout = { advance: pen / face.upem, boxes };
      layouts.set(text, layout);
      return layout;
    },
  };
}

// The pieces of a word or ayah end as Android's text engine shapes them, in reading order. The text is a right-to-left
// paragraph in which QUL's private-use codes, left-to-right characters, make left-to-right runs (the Unicode bidi
// rules); each run is cut where the script changes (the private-use codes have none) and before and after each plain
// space, as the layout cache shapes text word by word (a no-break space does not cut). Shaped in one piece the font gives
// other results: it moves the labels under a ring beside it (checked against Chrome's canvas and the owner's phone,
// 2026-11-28). QUL's spaces before pause signs are no-break spaces (indopak-qul-text.ts), so a word and its signs are
// one piece, as QUL drew them
function piecesOf(text: string): TextPiece[] {
  const codes = [...text].map((character) => character.codePointAt(0) ?? 0);
  if (codes.length !== text.length) throw new Error(`A character outside the Basic Multilingual Plane in "${text}"`);
  const directions = resolvedDirections(codes);
  const pieces: TextPiece[] = [];
  codes.forEach((code, index) => {
    const piece = pieces[pieces.length - 1];
    const script = scriptOf(code);
    const rightToLeft = directions[index] === 'R';
    if (piece === undefined || startsPiece(piece, rightToLeft, script, code, codes[index - 1])) {
      pieces.push({ start: index, end: index + 1, rightToLeft, script });
      return;
    }
    piece.end = index + 1;
    if (piece.script === '') piece.script = script;
  });
  return pieces;
}

// True when a character starts a new piece: its direction differs, its script differs, or it is or follows a plain space
function startsPiece(piece: TextPiece, rightToLeft: boolean, script: string, code: number, previous: number | undefined): boolean {
  if (rightToLeft !== piece.rightToLeft || code === 0x20 || previous === 0x20) return true;
  return script !== '' && piece.script !== '' && script !== piece.script;
}

// A character's script for HarfBuzz: none ('') for spaces, the tatweel, joiners, the right-to-left mark and the vowels
// that take the script of the letter they sit on; unknown (Zzzz) for the private-use codes; Arabic for the rest
function scriptOf(code: number): string {
  if (code === 0x20 || code === 0xa0 || code === 0x0640 || (code >= 0x200c && code <= 0x200f)) return '';
  if ((code >= 0x064b && code <= 0x0655) || code === 0x0670) return '';
  return code >= 0xe000 && code <= 0xf8ff ? 'Zzzz' : 'Arab';
}

// Each character's direction in a right-to-left paragraph, by the Unicode bidi rules for the characters QUL's text uses: a
// mark goes with the character before it (right to left at the start), and a neutral takes the direction of the strong
// characters on both sides when they agree, otherwise the paragraph's (right to left, which is also what lies beyond
// the text's ends)
function resolvedDirections(codes: number[]): ('R' | 'L')[] {
  const types: ('R' | 'L' | 'M' | 'N')[] = codes.map(bidiClass);
  types.forEach((type, index) => {
    if (type === 'M') types[index] = index === 0 ? 'R' : (types[index - 1] ?? 'R');
  });
  return types.map((type, index) => (type === 'R' || type === 'L' ? type : neutralDirection(types, index)));
}

// A neutral's direction: that of the strong characters before and after it when they agree, otherwise right to left
function neutralDirection(types: ('R' | 'L' | 'M' | 'N')[], index: number): 'R' | 'L' {
  const before = types.slice(0, index).reverse().find((type) => type === 'R' || type === 'L') ?? 'R';
  const after = types.slice(index + 1).find((type) => type === 'R' || type === 'L') ?? 'R';
  return before === after ? before : 'R';
}

// The pieces in the order they are drawn, left to right: a right-to-left paragraph reverses the order of its runs and of
// the pieces of each right-to-left run, while the pieces of a left-to-right run keep their order (Unicode bidi rule L2)
function visualOrder(pieces: TextPiece[]): TextPiece[] {
  const groups: TextPiece[][] = [];
  for (const piece of pieces) {
    const group = groups[groups.length - 1];
    if (group !== undefined && !piece.rightToLeft && group[0]?.rightToLeft === false) group.push(piece);
    else groups.push([piece]);
  }
  return groups.reverse().flat();
}

// A number to the thousandth
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

// The source sometimes leaves too few lines before a surah for its header box and Bismillah: 15:1 sits on the very line
// where 14:52 ends (page 261), 30:1 on the line right after 29:69 (page 404), and 46:1 on line 1 of page 502 after a full
// page 501, each with the rest of the page too high. In print the header and Bismillah come first (at the foot of the
// previous page when they fit there), so the surah's lines on its first page are moved down by what is missing, when the
// page has room at the bottom. Each move is reported; one that does not fit stops the build
function separateSurahOpenings(data: IndoPakSurahData[], surahs: QuranSurah[], linesPerPage: number): void {
  for (let index = 1; index < data.length; index++) {
    const previous = data[index - 1]?.ayahs.at(-1);
    const firstWord = data[index]?.ayahs[0]?.[1][0];
    if (previous === undefined || firstWord === undefined) continue;
    const page = firstWord[3];
    const firstLine = firstWord[4];
    const needed = surahs[index]?.bismillahPrefix ? 2 : 1;
    const free = previous[2] === page ? firstLine - previous[3] - 1 : firstLine - 1 + (linesPerPage - lowestLine(data, page - 1));
    const missing = needed - free;
    if (missing <= 0) continue;
    const later = data.slice(index);
    const lowest = Math.max(...later.flatMap((surah) => surah.ayahs.flatMap((ayah) => [...ayah[1].filter((word) => word[3] === page).map((word) => word[4]), ayah[2] === page ? ayah[3] : 0])));
    if (lowest + missing > linesPerPage) throw new Error(`Surah ${index + 1} has no room for its header on page ${page} and its lines cannot be moved down`);
    for (const surah of later) moveLinesDown(surah, page, firstLine, missing);
    console.log(`Indo-Pak: surah ${index + 1}'s lines on page ${page} moved down ${missing} from line ${firstLine}, below its header`);
  }
}

// The decorated first pages (Al-Fatihah, the start of Al-Baqarah) hold only 8 lines: the 15-line source puts them on lines
// 8 to 15, leaving the top half empty, and the 13-line one on lines 1 to 8, leaving the foot empty. In print the block
// sits in the middle of the page, so its lines move by half the empty space, up or down
function centreFirstPages(data: IndoPakSurahData[], surahs: QuranSurah[], linesPerPage: number): void {
  for (const page of [1, 2]) {
    const opening = data.find((surah) => surah.ayahs[0]?.[1][0]?.[3] === page);
    const firstLine = opening?.ayahs[0]?.[1][0]?.[4];
    if (opening === undefined || firstLine === undefined) continue;
    const openingLines = surahs[opening.number - 1]?.bismillahPrefix ? 2 : 1;
    const top = firstLine - openingLines;
    const shift = Math.round((top - 1 - (linesPerPage - lowestLine(data, page))) / 2);
    if (shift === 0) continue;
    for (const surah of data) moveLinesDown(surah, page, 1, -shift);
    console.log(`Indo-Pak ${linesPerPage}-line: page ${page}'s lines moved ${shift > 0 ? 'up' : 'down'} ${Math.abs(shift)}, to the middle of the page`);
  }
}

// The lowest line used on a page by any surah (0 for an empty page)
function lowestLine(data: IndoPakSurahData[], page: number): number {
  let lowest = 0;
  for (const surah of data) {
    for (const ayah of surah.ayahs) {
      for (const word of ayah[1]) if (word[3] === page) lowest = Math.max(lowest, word[4]);
      if (ayah[2] === page) lowest = Math.max(lowest, ayah[3]);
    }
  }
  return lowest;
}

// Moves a surah's words and ayah ends on one page, from a line on, down by some lines
function moveLinesDown(surah: IndoPakSurahData, page: number, fromLine: number, by: number): void {
  for (const ayah of surah.ayahs) {
    for (const word of ayah[1]) if (word[3] === page && word[4] >= fromLine) word[4] += by;
    if (ayah[2] === page && ayah[3] >= fromLine) ayah[3] += by;
  }
}

// One surah's Indo-Pak data, refusing an ayah whose words do not match ours
function indoPakSurah(surah: QuranSurah, layout: IndoPakSurahLayout, chapters: IndoPakChapter[]): IndoPakSurahData {
  const ayahs = surah.ayahs.map((ayah, index) => {
    const indoPak = layout.ayahs.find((candidate) => candidate.key === ayah.key);
    if (indoPak === undefined) throw new Error(`${ayah.key} is missing from the Indo-Pak layout`);
    const next = surah.ayahs[index + 1];
    const nextRuku = next === undefined ? null : layout.ayahs.find((candidate) => candidate.key === next.key)?.ruku;
    return indoPakAyah(ayah, indoPak, nextRuku !== indoPak.ruku);
  });
  const rukus = new Set(layout.ayahs.map((ayah) => ayah.ruku)).size;
  const makki = chapters.find((chapter) => chapter.surah === surah.number)?.makki ?? true;
  return { number: surah.number, makki, rukus, ayahs };
}

// One ayah: our words with their Indo-Pak text, page and line, its end marker's place, and where it sits in the
// rukus, manzils and juz. 2:181's ayah number is listed as a word in the Indo-Pak data; it is taken as the ayah end
function indoPakAyah(ayah: QuranAyah, indoPak: IndoPakAyah, endsRuku: boolean): IndoPakAyahData {
  const words = indoPak.glyphs.filter((glyph) => glyph.type === 'word');
  let end: IndoPakGlyph | undefined = indoPak.glyphs.find((glyph) => glyph.type === 'end');
  if (end === undefined && words.length === ayah.words.length + 1) end = words.pop();
  if (end === undefined || words.length !== ayah.words.length) {
    throw new Error(`${ayah.key}: ${ayah.words.length} words in the text but ${words.length} in the Indo-Pak layout, or no ayah end`);
  }
  // The quran.com text here only names the paras (finish); QUL's text replaces it, with the room
  const wordData = ayah.words.map((word, position): IndoPakWordData => {
    const glyph = words[position] as IndoPakGlyph;
    const core = splitPauseSigns(indoPakText(glyph.text)).core;
    return [core, word.textUthmani, word.textMatch, glyph.page, glyph.line, word.startsWithHamzatWasl ? 1 : 0, 0, 0];
  });
  return [ayah.ayah, wordData, end.page, end.line, endsRuku ? 1 : 0, indoPak.manzil, indoPak.juz, '', 0, 0];
}

// A word's quran.com Indo-Pak text as a para name shows it: every jazm as the font's Indo-Pak jazm, no sajdah sign
function indoPakText(text: string): string {
  return text.replace(SOURCE_JAZM, INDOPAK_JAZM).replace(SAJDAH_SIGN, '');
}

// A word's text without the pause signs (and spaces) at its end, and those signs, so a para's name shows only its words.
// The source puts them in several ways: most after a space, some before the word's last vowel mark (الدِّمَآءَۚ), some
// followed by invisible characters, a few before the word's letters (returned apart, as `leading`)
function splitPauseSigns(text: string): { leading: string; core: string; signs: string } {
  const characters = [...text];
  const firstLetter = characters.findIndex((character) => !isGap(codeOf(character)) && !isPauseSign(codeOf(character)));
  const start = firstLetter < 0 ? characters.length : firstLetter;
  const leading = characters.slice(0, start).filter((character) => isPauseSign(codeOf(character))).join('');
  const rest = characters.slice(start);
  const signs = rest.filter((character) => isPauseSign(codeOf(character))).join('');
  const core = rest.filter((character) => !isPauseSign(codeOf(character)));
  while (core.length > 0 && isGap(codeOf(core[core.length - 1] ?? ''))) core.pop();
  return { leading, core: core.join(''), signs };
}

// A character's code point
function codeOf(character: string): number {
  return character.codePointAt(0) ?? 0;
}

// True for a space or an invisible format character (no-break, zero-width and direction marks, U+FEFF)
function isGap(code: number): boolean {
  return code === 0x20 || code === 0xa0 || code === 0xfeff || (code >= 0x2000 && code <= 0x200f);
}

// The pause signs of the Indo-Pak text: ط (U+0615), صلے م لا ج ∴ (U+06D6–06DB), and the font's own signs in the private
// use area (ز ص ق قف وقفہ, the circle of other counts, the ruku sign), but not U+E003 and U+E004, which mark letters
function isPauseSign(code: number): boolean {
  if (code === 0x0614 || code === 0x0615 || (code >= 0x06d6 && code <= 0x06db)) return true;
  return code >= 0xe000 && code <= 0xf8ff && code !== 0xe003 && code !== 0xe004;
}

// The key of each para's first ayah ("3:92" for para 4), in order, by the Indo-Pak paras the traditional names come from
export function juzStartKeys(data: IndoPakData): string[] {
  const starts: string[] = [];
  for (const surah of data.surahs) {
    for (const ayah of surah.ayahs) {
      if (starts[ayah[6] - 1] === undefined) starts[ayah[6] - 1] = `${surah.number}:${ayah[0]}`;
    }
  }
  return Array.from({ length: JUZ_NAME_WORDS.length }, (_unused, index) => starts[index] ?? '');
}

// A para's traditional name: the first words of its first ayah, by the Indo-Pak paras (which do not always start where
// the Madani juz do: para 4 begins at لَنْ تَنَالُوْا, 3:92). The first para opens with Al-Fātiḥah, so its name is 2:1's
function juzName(juz: number, surahs: IndoPakSurahData[]): string {
  const ayahs = surahs.flatMap((surah) => surah.ayahs.map((ayah) => ({ surah: surah.number, ayah })));
  const first = juz === 1 ? ayahs.find((entry) => entry.surah === 2) : ayahs.find((entry) => entry.ayah[6] === juz);
  return (first?.ayah[1] ?? []).slice(0, JUZ_NAME_WORDS[juz - 1] ?? 1).map((word) => nameText(word[0])).join(' ');
}

// A word as a name: without the invisible control characters, the pause marks and the rubʿ sign around it
function nameText(text: string): string {
  return text.replace(/[​‏﻿ۖ-ۜ۞]/g, '').trim();
}

// A JSON file from the cache, or a clear message naming the fetch to run
function readJson<T>(filePath: string): T {
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${filePath}. Run: pnpm --filter @hifzai/quran-data fetch-indopak`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}
