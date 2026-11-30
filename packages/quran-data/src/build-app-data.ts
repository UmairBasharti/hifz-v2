// Builds the app's Quran data (MUSHAF_DATA §8.1, §8.2) from the built text and the Madani v2 cache.
// Into the app, apps/mobile/assets/generated/ (git-ignored):
//   quran-index.json   every surah and juz: names, pages, the juz each surah needs, and each juz pack's files with
//                      their sizes and SHA-256 (the app refuses a downloaded file whose fingerprint differs); the 15
//                      sajdah ayahs, each with quran.com's number, or none for the Shafi'i-only one (22:77); each juz's
//                      traditional name in the Madani text (#35); the first ayah of each of the 60 hizb
//   juz-30.json        Juz ʿAmma's words (built in, so the app works before any download)
//   search-index.json  every ayah's page, Uthmani text and letters-only text, for search
//   lookalikes.json    the Quran-wide look-alike word stems (build-lookalikes, ALIGNMENT_ENGINE §5.4, #52) with the
//                      model's token names, so the app uses them only with a model whose units mean the same
//   indopak15.json     the Indo-Pak 15-line Mushaf (build-indopak.ts) and fonts/indopak-nastaleeq.ttf (QUL's Indo-Pak
//                      font with the no-break space added to its character map, indopak-font.ts)
//   indopak13-qudratullah.json, indopak13-taj.json  the Indo-Pak 13-line Mushafs of the Qudratullah and the Taj
//                      Company: the same words and signs on each edition's QUL 13-line pages (import-indopak13, then
//                      build-indopak.ts); the same font
//   fonts/qcf2-pN.ttf  Juz ʿAmma's QCF v2 page fonts (the KFGQPC 1421 AH print), unmodified
//   fonts/quran-common.ttf, fonts/header-surah-name.ttf, fonts/UthmanicHafs1Ver18.ttf  frame, names, fallback
//   fonts.ts           a static require() map, which is how Metro bundles assets
//   sources.json       every input with its licence (MUSHAF_DATA §1.3)
// And the other 29 juz packs, packages/quran-data/packs/<version>/juz-NN/ (git-ignored; served for testing by
// serve-packs, uploaded to our server): text.json (the juz's words) and its page fonts, byte for byte as downloaded.
// Each juz's text also carries its pages' line widths in em, so the app lays a page out without measuring it.
// Each juz has its own version (#23): pack-versions.json (in git) records the version each juz was published under and
// its files' fingerprint. A juz whose files are unchanged keeps its version, so an app update never makes a learner
// download it again; a changed juz gets a new version, and the build names the folder to upload.
// Run after build-data and fetch-madani-v2: pnpm --filter @hifzai/quran-data build-app-data
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildIndoPak, buildIndoPak13, JUZ_NAME_WORDS, juzStartKeys } from './build-indopak.ts';
import { INDOPAK15_CACHE } from './fetch-indopak.ts';
import { writeIndoPakFont } from './indopak-font.ts';
import { INDOPAK13_EDITIONS } from './import-indopak13.ts';
import { MADANI_V2_CACHE } from './fetch-madani-v2.ts';
import type { JuzRange, LayoutGlyph, SajdahEntry, SurahLayout } from './fetch-madani-v2.ts';
import { readFontMetrics } from './font-metrics.ts';
import type { FontMetrics } from './font-metrics.ts';
import { declareAppSources, recordSources } from './sources.ts';
import type { LookalikeTable } from './lookalikes.ts';
import { referenceFileName } from './reference.ts';
import type { QuranAyah, QuranSurah, QuranText, QuranWord, ReferenceTableData } from './types.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_TEXT = path.join(PACKAGE_DIR, 'generated', 'quran-text.json');
const DEFAULT_OUT = path.resolve(PACKAGE_DIR, '../../apps/mobile/assets/generated');
export const PACKS_DIR = path.join(PACKAGE_DIR, 'packs');
const PACK_LEDGER = path.join(PACKAGE_DIR, 'pack-versions.json');
const FALLBACK_FONT = 'UthmanicHafs1Ver18.ttf';
// The frame, the surah names and the fallback font, copied from the Madani v2 cache as they are
const SHARED_FONTS = ['quran-common.ttf', 'header-surah-name.ttf', FALLBACK_FONT];
const BUILT_IN_JUZ = 30;
const LINES_PER_PAGE = 15;
const JUZ_COUNT = 30;
const SAJDAH_SIGN = '۩';

// One word as the app needs it
interface AppWord {
  key: string;
  word: number;
  textUthmani: string;
  textMatch: string;
  glyph: string | null;
  page: number | null;
  line: number | null;
  startsWithHamzatWasl: boolean;
}

// One ayah as the app needs it
interface AppAyah {
  key: string;
  ayah: number;
  end: { glyph: string; page: number; line: number };
  words: AppWord[];
}

// One surah's words, with its number
interface AppSurah {
  number: number;
  ayahs: AppAyah[];
}

// One juz's words (the part of each surah in it) and its pages' line widths in em at font size 1
interface JuzText {
  juz: number;
  surahs: AppSurah[];
  lineWidths: Record<string, number[]>;
}

// One file of a juz pack, as the app checks it
interface PackFile {
  name: string;
  bytes: number;
  sha256: string;
}

// One juz in the index; version names the server folder its pack's files are in (empty for the built-in juz)
interface JuzEntry {
  juz: number;
  version: string;
  firstPage: number;
  lastPage: number;
  start: string;
  builtIn: boolean;
  bytes: number;
  files: PackFile[];
}

// One surah in the index
interface SurahEntry {
  number: number;
  nameArabic: string;
  nameSimple: string;
  bismillahPrefix: boolean;
  ayahCount: number;
  firstPage: number;
  lastPage: number;
  juzs: number[];
}

// One ayah's v2 glyphs: its words by position and its ayah-end marker
interface AyahGlyphs {
  words: Map<number, LayoutGlyph>;
  end: LayoutGlyph | null;
}

// A pack file's name and contents, before it is written
interface PendingFile {
  name: string;
  content: Buffer;
}

// A sajdah ayah in the index: quran.com's sajdah number (the Hanafi list of 14), and whether it is the sajdah only the
// Shafi'i school counts (22:77, which has no number; the page notes it "عند الشافعي", as quran.com does)
interface SajdahIndexEntry {
  ayah: string;
  number: number | null;
  shafiiOnly: boolean;
}

// pack-versions.json: for each juz pack, the version it was published under and the fingerprint of its files then
interface PackLedger {
  note: string;
  juzs: Record<string, { version: string; fingerprint: string }>;
}

// Reads the built text, the v2 layout and the juz ranges; writes the app's built-in data and the juz packs
function main(): void {
  const { values } = parseArgs({ options: { out: { type: 'string' }, text: { type: 'string' }, lookalikes: { type: 'string' } } });
  const textPath = values.text ?? DEFAULT_TEXT;
  const outDir = values.out ?? DEFAULT_OUT;
  if (!fs.existsSync(textPath)) throw new Error(`Missing ${textPath}. Run: pnpm --filter @hifzai/quran-data build-data`);
  const text = JSON.parse(fs.readFileSync(textPath, 'utf8')) as QuranText;
  const opening = text.surahs[0]?.ayahs[0];
  if (opening === undefined) throw new Error('The built text has no 1:1 (the Bismillah words)');

  const glyphs = readLayout(text.surahs);
  const appSurahs = text.surahs.map((surah) => ({ number: surah.number, ayahs: surah.ayahs.map((ayah) => toAppAyah(ayah, glyphs.get(ayah.key))) }));
  const juzOfAyah = readJuzRanges();
  const lineWidths = measureLines(appSurahs);
  const juzTexts = Array.from({ length: JUZ_COUNT }, (_unused, index) => juzText(index + 1, appSurahs, juzOfAyah, lineWidths));
  checkEveryAyahInOneJuz(appSurahs, juzTexts);

  const packFiles = juzTexts.map((juz) => (juz.juz === BUILT_IN_JUZ ? [] : packFilesOf(juz)));
  const ledger = readLedger();
  const juzEntries = juzTexts.map((juz, index) => juzEntry(juz, packFiles[index] ?? [], ledger));
  writePacks(juzEntries, packFiles);
  const changed = updateLedger(ledger, juzEntries);

  const builtIn = juzTexts[BUILT_IN_JUZ - 1] as JuzText;
  const builtInPages = pagesOf(builtIn);
  writeAppFonts(outDir, builtInPages);
  const indoPakFont = path.join(outDir, 'fonts', 'indopak-nastaleeq.ttf');
  writeIndoPakFont(path.join(INDOPAK15_CACHE, 'font.ttf'), indoPakFont);
  const indoPak15 = buildIndoPak(text.surahs, indoPakFont);
  const juzNames = madaniJuzNames(text.surahs, juzStartKeys(indoPak15));
  const index = {
    dataVersion: text.dataVersion,
    surahs: text.surahs.map((surah) => surahEntry(surah, appSurahs, juzOfAyah)),
    juzs: juzEntries.map((entry) => ({ ...entry, name: juzNames[entry.juz - 1] ?? '' })),
    sajdahs: readSajdahs(text.surahs),
    hizbs: readHizbs(text.surahs, juzEntries),
    bismillah: opening.words.map((word) => toAppWord(word, null)),
  };
  fs.writeFileSync(path.join(outDir, 'quran-index.json'), JSON.stringify(index));
  fs.writeFileSync(path.join(outDir, `juz-${BUILT_IN_JUZ}.json`), JSON.stringify(builtIn));
  fs.writeFileSync(path.join(outDir, 'search-index.json'), JSON.stringify(searchIndex(text.surahs, appSurahs)));
  fs.writeFileSync(path.join(outDir, 'lookalikes.json'), JSON.stringify(appLookalikes(values.lookalikes)));
  fs.writeFileSync(path.join(outDir, 'indopak15.json'), JSON.stringify(indoPak15));
  for (const edition of INDOPAK13_EDITIONS) {
    fs.writeFileSync(path.join(outDir, `indopak13-${edition}.json`), JSON.stringify(buildIndoPak13(text.surahs, indoPakFont, edition)));
  }
  fs.rmSync(path.join(outDir, 'indopak13.json'), { force: true });
  fs.rmSync(path.join(outDir, 'quran-text.json'), { force: true });
  fs.writeFileSync(path.join(outDir, 'fonts.ts'), fontMapSource(builtInPages));
  fs.writeFileSync(path.join(outDir, 'sources.json'), JSON.stringify(recordSources(declareAppSources(textPath, MADANI_V2_CACHE)), null, 2));

  const packBytes = juzEntries.reduce((total, entry) => total + entry.bytes, 0);
  console.log(`App data: ${text.surahs.length} surahs, juz ${BUILT_IN_JUZ} built in (${builtInPages.length} page fonts) → ${path.relative(process.cwd(), outDir)}`);
  console.log(`Juz packs: ${JUZ_COUNT - 1} packs, ${(packBytes / 1e6).toFixed(1)} MB → ${path.relative(process.cwd(), PACKS_DIR)}`);
  if (changed.length === 0) console.log('Every juz pack is unchanged: nothing to upload.');
  for (const entry of changed) {
    console.log(`Juz ${entry.juz} is new or changed: upload ${path.relative(process.cwd(), path.join(PACKS_DIR, entry.version, juzFolder(entry.juz)))} to the server`);
  }
}

// The v2 glyphs of every ayah, by ayah key, from the cached layout files
function readLayout(surahs: QuranSurah[]): Map<string, AyahGlyphs> {
  const glyphs = new Map<string, AyahGlyphs>();
  for (const surah of surahs) {
    const layoutPath = path.join(MADANI_V2_CACHE, 'layout', `s${surah.number}.json`);
    if (!fs.existsSync(layoutPath)) throw new Error(`Missing ${layoutPath}. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2`);
    const layout = JSON.parse(fs.readFileSync(layoutPath, 'utf8')) as SurahLayout;
    for (const ayah of layout.ayahs) glyphs.set(ayah.key, groupGlyphs(ayah.glyphs));
  }
  return glyphs;
}

// Splits one ayah's glyphs into its words (by position) and its ayah-end marker
function groupGlyphs(layoutGlyphs: LayoutGlyph[]): AyahGlyphs {
  const words = new Map<number, LayoutGlyph>();
  let end: LayoutGlyph | null = null;
  for (const glyph of layoutGlyphs) {
    if (glyph.type === 'end') end = glyph;
    else words.set(glyph.position, glyph);
  }
  return { words, end };
}

// One ayah with its v2 glyphs, refusing an ayah whose words and layout disagree
function toAppAyah(ayah: QuranAyah, ayahGlyphs: AyahGlyphs | undefined): AppAyah {
  if (ayahGlyphs === undefined || ayahGlyphs.end === null) throw new Error(`${ayah.key} has no v2 layout or no ayah-end glyph`);
  if (ayahGlyphs.words.size !== ayah.words.length) {
    throw new Error(`${ayah.key}: ${ayah.words.length} words in the text but ${ayahGlyphs.words.size} in the v2 layout`);
  }
  const words = ayah.words.map((word) => {
    const glyph = ayahGlyphs.words.get(word.word);
    if (glyph === undefined) throw new Error(`${word.key} has no v2 glyph`);
    return toAppWord(word, glyph);
  });
  const end = { glyph: ayahGlyphs.end.code, page: ayahGlyphs.end.page, line: ayahGlyphs.end.line };
  return { key: ayah.key, ayah: ayah.ayah, end, words };
}

// The fields of a word the app reads, with its v2 glyph (null for the Bismillah words, drawn as one glyph)
function toAppWord(word: QuranWord, glyph: LayoutGlyph | null): AppWord {
  return {
    key: word.key,
    word: word.word,
    textUthmani: word.textUthmani,
    textMatch: word.textMatch,
    glyph: glyph?.code ?? null,
    page: glyph?.page ?? null,
    line: glyph?.line ?? null,
    startsWithHamzatWasl: word.startsWithHamzatWasl,
  };
}

// The look-alike table for the app (--lookalikes, or the one lookalikes-*.json in generated/), with the token names of
// its reference table, so the app can tell whether the model it runs gives the units the same meaning
function appLookalikes(chosen: string | undefined): LookalikeTable & { tokenNames: string[] } {
  const generated = path.join(PACKAGE_DIR, 'generated');
  const found = fs.existsSync(generated) ? fs.readdirSync(generated).filter((name) => name.startsWith('lookalikes-') && name.endsWith('.json')) : [];
  if (chosen === undefined && found.length !== 1) {
    throw new Error(`Expected one lookalikes-*.json in ${generated}, found ${found.length}. Run: pnpm --filter @hifzai/quran-data build-lookalikes, or pass --lookalikes <file>`);
  }
  const table = JSON.parse(fs.readFileSync(chosen ?? path.join(generated, found[0] ?? ''), 'utf8')) as LookalikeTable;
  const referencePath = path.join(generated, referenceFileName(table.model));
  if (!fs.existsSync(referencePath)) throw new Error(`Missing ${referencePath}, the reference table of the look-alike file. Run: pnpm --filter @hifzai/quran-data build-data`);
  const reference = JSON.parse(fs.readFileSync(referencePath, 'utf8')) as ReferenceTableData;
  return { ...table, tokenNames: reference.tokenNames };
}

// The first ayah of each of the 60 hizb, from the cached quran.com list, refused unless every key is an ayah of our
// text, they run in order, and every juz begins with a hizb (juz N with hizb 2N - 1)
function readHizbs(surahs: QuranSurah[], juzEntries: JuzEntry[]): string[] {
  const hizbsPath = path.join(MADANI_V2_CACHE, 'hizbs.json');
  if (!fs.existsSync(hizbsPath)) throw new Error(`Missing ${hizbsPath}. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2`);
  const hizbs = JSON.parse(fs.readFileSync(hizbsPath, 'utf8')) as string[];
  const order = new Map(surahs.flatMap((surah) => surah.ayahs.map((ayah) => ayah.key)).map((key, index) => [key, index]));
  const places = hizbs.map((key) => order.get(key) ?? -1);
  if (hizbs.length !== 60 || places.includes(-1)) throw new Error(`hizbs.json must list 60 ayahs of the text; it lists ${hizbs.length}: ${hizbs.join(' ')}`);
  if (places.some((place, index) => index > 0 && place <= (places[index - 1] ?? 0))) throw new Error(`hizbs.json is out of order: ${hizbs.join(' ')}`);
  const misplaced = juzEntries.filter((entry) => hizbs[2 * entry.juz - 2] !== entry.start);
  if (misplaced.length > 0) throw new Error(`Juz ${misplaced.map((entry) => entry.juz).join(', ')} do not begin with a hizb in hizbs.json`);
  return hizbs;
}

// The sajdah ayahs from the cached quran.com numbers, refused unless they are exactly the ayahs our text marks with ۩
// and exactly one has no number (the Shafi'i-only sajdah)
function readSajdahs(surahs: QuranSurah[]): SajdahIndexEntry[] {
  const sajdahsPath = path.join(MADANI_V2_CACHE, 'sajdahs.json');
  if (!fs.existsSync(sajdahsPath)) throw new Error(`Missing ${sajdahsPath}. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2`);
  const cached = JSON.parse(fs.readFileSync(sajdahsPath, 'utf8')) as SajdahEntry[];
  const marked = surahs.flatMap((surah) => surah.ayahs.filter((ayah) => ayah.words.some((word) => word.textUthmani.includes(SAJDAH_SIGN))).map((ayah) => ayah.key));
  const fetched = cached.map((entry) => entry.key);
  if (fetched.join(' ') !== marked.join(' ')) throw new Error(`sajdahs.json lists ${fetched.join(' ')} but the text marks ${marked.join(' ')}. Delete it and run fetch-madani-v2`);
  const unnumbered = cached.filter((entry) => entry.sajdahNumber === null);
  if (unnumbered.length !== 1) throw new Error(`Expected one sajdah without a number (the Shafi'i-only one), found ${unnumbered.length}`);
  return cached.map((entry) => ({ ayah: entry.key, number: entry.sajdahNumber, shafiiOnly: entry.sajdahNumber === null }));
}

// The juz of every ayah key, from the cached juz ranges ({ "2": "142-252" } per juz)
function readJuzRanges(): Map<string, number> {
  const rangesPath = path.join(MADANI_V2_CACHE, 'juzs.json');
  if (!fs.existsSync(rangesPath)) throw new Error(`Missing ${rangesPath}. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2`);
  const ranges = JSON.parse(fs.readFileSync(rangesPath, 'utf8')) as JuzRange[];
  const juzOfAyah = new Map<string, number>();
  for (const range of ranges) {
    for (const [surah, ayahs] of Object.entries(range.ayahs)) {
      const [first, last] = ayahs.split('-').map(Number);
      for (let ayah = first ?? 1; ayah <= (last ?? first ?? 0); ayah++) juzOfAyah.set(`${surah}:${ayah}`, range.juz);
    }
  }
  return juzOfAyah;
}

// Every page's line widths in em at font size 1: the sum of the advance widths of the word and ayah-end glyphs on
// each line, in that page's font (as the phone would measure the line unstretched)
function measureLines(surahs: AppSurah[]): Map<number, number[]> {
  const widths = new Map<number, number[]>();
  const fonts = new Map<number, FontMetrics>();
  const add = (page: number, line: number, glyph: string) => {
    const metrics = fonts.get(page) ?? readFontMetrics(readCached(`fonts/p${page}.ttf`), `p${page}.ttf`);
    fonts.set(page, metrics);
    const lines = widths.get(page) ?? new Array<number>(LINES_PER_PAGE).fill(0);
    lines[line - 1] = (lines[line - 1] ?? 0) + metrics.widthEm(glyph);
    widths.set(page, lines);
  };
  for (const surah of surahs) {
    for (const ayah of surah.ayahs) {
      for (const word of ayah.words) if (word.glyph !== null && word.page !== null && word.line !== null) add(word.page, word.line, word.glyph);
      add(ayah.end.page, ayah.end.line, ayah.end.glyph);
    }
  }
  return widths;
}

// One juz: the ayahs of each surah that belong to it, and the line widths of its pages
function juzText(juz: number, surahs: AppSurah[], juzOfAyah: Map<string, number>, lineWidths: Map<number, number[]>): JuzText {
  const parts = surahs
    .map((surah) => ({ number: surah.number, ayahs: surah.ayahs.filter((ayah) => juzOfAyah.get(ayah.key) === juz) }))
    .filter((part) => part.ayahs.length > 0);
  if (parts.length === 0) throw new Error(`Juz ${juz} has no ayahs`);
  const pages: Record<string, number[]> = {};
  for (const page of pagesOf({ juz, surahs: parts, lineWidths: {} })) pages[String(page)] = (lineWidths.get(page) ?? []).map(round4);
  return { juz, surahs: parts, lineWidths: pages };
}

// Every one of the 6,236 ayahs is in exactly one juz
function checkEveryAyahInOneJuz(surahs: AppSurah[], juzTexts: JuzText[]): void {
  const total = surahs.reduce((count, surah) => count + surah.ayahs.length, 0);
  const placed = juzTexts.reduce((count, juz) => count + juz.surahs.reduce((sum, part) => sum + part.ayahs.length, 0), 0);
  if (placed !== total) throw new Error(`The juz ranges place ${placed} of ${total} ayahs`);
}

// Every Madani page a juz's words or ayah ends are on, in order
function pagesOf(juz: JuzText): number[] {
  const pages = new Set<number>();
  for (const surah of juz.surahs) {
    for (const ayah of surah.ayahs) {
      for (const word of ayah.words) if (word.page !== null) pages.add(word.page);
      pages.add(ayah.end.page);
    }
  }
  return [...pages].sort((first, second) => first - second);
}

// Each juz's traditional name spelled in the Madani text (#35): the first words of the ayah where the juz traditionally
// begins (the Indo-Pak division, which the names come from: لَن تَنَالُوا at 3:92 although the Madani juz 4 begins at
// 3:93), as many words as the Indo-Pak names use, without the small Quranic annotation signs a label does not need
function madaniJuzNames(surahs: QuranSurah[], startKeys: string[]): string[] {
  const ayahs = new Map(surahs.flatMap((surah) => surah.ayahs.map((ayah) => [ayah.key, ayah] as const)));
  return startKeys.map((key, index) => {
    const words = ayahs.get(index === 0 ? '2:1' : key)?.words ?? [];
    if (words.length === 0) throw new Error(`Juz ${index + 1} traditionally begins at ${key}, which the text does not have`);
    return words.slice(0, JUZ_NAME_WORDS[index] ?? 1).map((word) => word.textUthmani.replace(/[ۖ-ۭ]/g, '').trim()).join(' ');
  });
}

// A juz pack's files: its text, then its page fonts byte for byte from the cache
function packFilesOf(juz: JuzText): PendingFile[] {
  const files: PendingFile[] = [{ name: 'text.json', content: Buffer.from(JSON.stringify(juz)) }];
  for (const page of pagesOf(juz)) files.push({ name: `qcf2-p${page}.ttf`, content: readCached(`fonts/p${page}.ttf`) });
  return files;
}

// A juz in the index: its pages, its first ayah and, for a pack, its version and every file with its size and
// fingerprint
function juzEntry(juz: JuzText, files: PendingFile[], ledger: PackLedger): JuzEntry {
  const pages = pagesOf(juz);
  const packFiles = files.map((file) => ({ name: file.name, bytes: file.content.length, sha256: sha256Of(file.content) }));
  return {
    juz: juz.juz,
    version: packVersionOf(juz.juz, packFiles, ledger),
    firstPage: pages[0] ?? 0,
    lastPage: pages[pages.length - 1] ?? 0,
    start: juz.surahs[0]?.ayahs[0]?.key ?? '',
    builtIn: juz.juz === BUILT_IN_JUZ,
    bytes: packFiles.reduce((total, file) => total + file.bytes, 0),
    files: packFiles,
  };
}

// A surah in the index: its names, ayah count, pages and the juz it needs
function surahEntry(surah: QuranSurah, appSurahs: AppSurah[], juzOfAyah: Map<string, number>): SurahEntry {
  const ayahs = appSurahs[surah.number - 1]?.ayahs ?? [];
  const pages = ayahs.flatMap((ayah) => [...ayah.words.map((word) => word.page ?? ayah.end.page), ayah.end.page]);
  const juzs = new Set(ayahs.map((ayah) => juzOfAyah.get(ayah.key) ?? 0));
  return {
    number: surah.number,
    nameArabic: surah.nameArabic,
    nameSimple: surah.nameSimple,
    bismillahPrefix: surah.bismillahPrefix,
    ayahCount: surah.ayahs.length,
    firstPage: Math.min(...pages),
    lastPage: Math.max(...pages),
    juzs: [...juzs].sort((first, second) => first - second),
  };
}

// One row per ayah for search: [surah, ayah, page, Uthmani text, letters only (the words' textMatch forms)]
function searchIndex(surahs: QuranSurah[], appSurahs: AppSurah[]): { ayahs: [number, number, number, string, string][] } {
  const ayahs: [number, number, number, string, string][] = [];
  for (const surah of surahs) {
    surah.ayahs.forEach((ayah, index) => {
      const page = appSurahs[surah.number - 1]?.ayahs[index]?.words[0]?.page ?? 0;
      const join = (field: 'textUthmani' | 'textMatch') => ayah.words.map((word) => word[field]).join(' ');
      ayahs.push([surah.number, ayah.ayah, page, join('textUthmani'), join('textMatch')]);
    });
  }
  return { ayahs };
}

// A juz pack's version: the published one while its files are unchanged, otherwise the first 12 hex digits of its
// files' fingerprint (empty for the built-in juz, which has no pack)
function packVersionOf(juz: number, files: PackFile[], ledger: PackLedger): string {
  if (files.length === 0) return '';
  const fingerprint = packFingerprint(files);
  const published = ledger.juzs[String(juz)];
  return published !== undefined && published.fingerprint === fingerprint ? published.version : fingerprint.slice(0, 12);
}

// The fingerprint of a pack's files: the SHA-256 of their names, sizes and SHA-256s, in order
export function packFingerprint(files: PackFile[]): string {
  return sha256Of(Buffer.from(JSON.stringify(files.map((file) => [file.name, file.bytes, file.sha256]))));
}

// The ledger of published pack versions (empty before the first build)
function readLedger(): PackLedger {
  if (!fs.existsSync(PACK_LEDGER)) return { note: '', juzs: {} };
  return JSON.parse(fs.readFileSync(PACK_LEDGER, 'utf8')) as PackLedger;
}

// Records every pack's version and fingerprint in the ledger, and returns the juz whose version is new
function updateLedger(ledger: PackLedger, entries: JuzEntry[]): JuzEntry[] {
  const changed: JuzEntry[] = [];
  const juzs: PackLedger['juzs'] = {};
  for (const entry of entries) {
    if (entry.builtIn) continue;
    if (ledger.juzs[String(entry.juz)]?.version !== entry.version) changed.push(entry);
    juzs[String(entry.juz)] = { version: entry.version, fingerprint: packFingerprint(entry.files) };
  }
  const note = 'Written by build-app-data: the version each juz pack is published under (its folder on the server) and the fingerprint of its files. A juz keeps its version while its files are unchanged (MUSHAF_DATA §8.2).';
  fs.writeFileSync(PACK_LEDGER, `${JSON.stringify({ note, juzs }, null, 2)}\n`);
  return changed;
}

// Writes the packs under packs/<version>/juz-NN/, replacing any earlier build
function writePacks(entries: JuzEntry[], packFiles: PendingFile[][]): void {
  fs.rmSync(PACKS_DIR, { recursive: true, force: true });
  entries.forEach((entry, index) => {
    const files = packFiles[index] ?? [];
    if (files.length === 0) return;
    const dir = path.join(PACKS_DIR, entry.version, juzFolder(entry.juz));
    fs.mkdirSync(dir, { recursive: true });
    for (const file of files) fs.writeFileSync(path.join(dir, file.name), file.content);
  });
}

// "juz-01" … "juz-30"
export function juzFolder(juz: number): string {
  return `juz-${String(juz).padStart(2, '0')}`;
}

// Copies the built-in juz's page fonts, the shared fonts and the fallback font into the app
function writeAppFonts(outDir: string, pages: number[]): void {
  const fontsOut = path.join(outDir, 'fonts');
  fs.rmSync(fontsOut, { recursive: true, force: true });
  fs.mkdirSync(fontsOut, { recursive: true });
  for (const page of pages) fs.writeFileSync(path.join(fontsOut, `qcf2-p${page}.ttf`), readCached(`fonts/p${page}.ttf`));
  for (const font of SHARED_FONTS) fs.writeFileSync(path.join(fontsOut, font), readCached(`fonts/${font}`));
}

// One file from the Madani v2 cache
function readCached(file: string): Buffer {
  const source = path.join(MADANI_V2_CACHE, file);
  if (!fs.existsSync(source)) throw new Error(`Missing ${source}. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2`);
  return fs.readFileSync(source);
}

// The SHA-256 of some bytes, as hex
function sha256Of(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

// A width kept to 4 decimals (a ten-thousandth of an em is far below a pixel)
function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// fonts.ts: Metro bundles an asset only through a static require()
function fontMapSource(pages: number[]): string {
  const entries = pages.map((page) => `  ${page}: require('./fonts/qcf2-p${page}.ttf'),`).join('\n');
  return [
    '// Generated by packages/quran-data build-app-data. Do not edit.',
    '// QCF v2 page fonts (KFGQPC 1421 AH print, via QUL) of the built-in juz, the surah frame and Bismillah',
    '// (QUL quran-common), the surah names in the frame (QUL header-surah-name, CC BY 4.0) and the fallback font.',
    'export const QCF_PAGE_FONTS: Record<number, number> = {',
    entries,
    '};',
    '',
    `export const QURAN_COMMON_FONT: number = require('./fonts/quran-common.ttf');`,
    `export const SURAH_NAME_FONT: number = require('./fonts/header-surah-name.ttf');`,
    `export const UTHMANIC_FONT: number = require('./fonts/${FALLBACK_FONT}');`,
    `export const INDOPAK_FONT: number = require('./fonts/indopak-nastaleeq.ttf');`,
    '',
  ].join('\n');
}

// Runs only as a script, so serve-packs can import the packs folder
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
