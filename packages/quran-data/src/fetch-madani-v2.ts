// Downloads, once, what the app needs to draw the Madani Mushaf as the KFGQPC 1421 AH print (QCF v2), into
// packages/quran-data/cache/madani-v2/ (git-ignored), so build-app-data runs offline afterwards:
//   layout/sN.json             each word's and ayah-end's v2 glyph, page and line (quran.com API v4, mushaf=1)
//   fonts/pN.ttf               the QCF v2 page fonts of those pages (KFGQPC, from QUL's CDN)
//   fonts/quran-common.ttf     the surah frame and the Bismillah as printed (QUL font 459)
//   fonts/header-surah-name.ttf  the surah names that sit inside the frame (QUL, CC BY 4.0)
//   fonts/UthmanicHafs1Ver18.ttf the KFGQPC Uthmanic Script HAFS font (from QUL's CDN), for text shown before its page
//                              fonts are ready (byte for byte the copy HifzAI v1 shipped)
//   juzs.json                  the ayahs of each of the 30 juz (quran.com API v4), for the juz packs
//   sajdahs.json               quran.com's sajdah number of each ayah our text marks with ۩ (MASTER_PLAN §4, #37):
//                              14 have one (the Hanafi list); the one without, 22:77, is the Shafi'i-only sajdah
//   hizbs.json                 the first ayah of each of the 60 hizb (quran.com API v4), for Search's Hizb list
//   manifest.json             every file with its URL and SHA-256
// Files already in the cache are kept. Run: pnpm --filter @hifzai/quran-data fetch-madani-v2 [--surahs 1-114]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { QuranText } from './types.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MADANI_V2_CACHE = path.join(PACKAGE_DIR, 'cache', 'madani-v2');
const LAYOUT_URL = 'https://api.quran.com/api/v4/verses/by_chapter';
const JUZS_URL = 'https://api.quran.com/api/v4/juzs';
const VERSE_URL = 'https://api.quran.com/api/v4/verses/by_key';
const HIZB_URL = 'https://api.quran.com/api/v4/verses/by_hizb';
const HIZB_COUNT = 60;
const BUILT_TEXT = path.join(PACKAGE_DIR, 'generated', 'quran-text.json');
const SAJDAH_SIGN = '۩';
const PAGE_FONT_URL = 'https://static-cdn.tarteel.ai/qul/fonts/quran_fonts/v2/ttf';
const SHARED_FONTS = [
  { file: 'quran-common.ttf', url: 'https://static-cdn.tarteel.ai/qul/fonts/common/quran-common.ttf' },
  { file: 'header-surah-name.ttf', url: 'https://static-cdn.tarteel.ai/qul/fonts/header/surah-name/header-surah-name.ttf' },
  { file: 'UthmanicHafs1Ver18.ttf', url: 'https://static-cdn.tarteel.ai/qul/fonts/UthmanicHafs1Ver18.ttf' },
];

// One word or ayah-end glyph of the v2 layout
export interface LayoutGlyph {
  position: number;
  type: 'word' | 'end';
  code: string;
  page: number;
  line: number;
}

// One ayah of the v2 layout
export interface LayoutAyah {
  key: string;
  glyphs: LayoutGlyph[];
}

// What one layout/sN.json holds
export interface SurahLayout {
  surah: number;
  url: string;
  ayahs: LayoutAyah[];
}

// One juz: its ayahs per surah, as "first-last" ayah numbers ({ "2": "142-252" })
export interface JuzRange {
  juz: number;
  ayahs: Record<string, string>;
}

// One ayah our text marks with the sajdah sign, and quran.com's sajdah number for it (null when it has none)
export interface SajdahEntry {
  key: string;
  sajdahNumber: number | null;
}

// The fields of one word the API returns that the layout keeps
interface ApiWord {
  position: number;
  char_type_name: string;
  code_v2: string;
  v2_page: number;
  line_number: number;
}

// One ayah as the API returns it
interface ApiVerse {
  verse_key: string;
  words: ApiWord[];
}

// One file in the manifest
interface ManifestEntry {
  file: string;
  url: string;
  sha256: string;
}

// Fetches the layout of each surah in the range, then every page font it uses, then the frame and name fonts
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { surahs: { type: 'string' } } });
  const [firstSurah, lastSurah] = parseSurahs(values.surahs ?? '1-114');
  fs.mkdirSync(path.join(MADANI_V2_CACHE, 'layout'), { recursive: true });
  fs.mkdirSync(path.join(MADANI_V2_CACHE, 'fonts'), { recursive: true });
  const manifest = readManifest();

  const pages = new Set<number>();
  for (let surah = firstSurah; surah <= lastSurah; surah++) {
    const layout = await fetchSurahLayout(surah, manifest);
    layout.ayahs.forEach((ayah) => ayah.glyphs.forEach((glyph) => pages.add(glyph.page)));
  }
  for (const page of [...pages].sort((first, second) => first - second)) {
    await fetchFile(`fonts/p${page}.ttf`, `${PAGE_FONT_URL}/p${page}.ttf`, manifest);
  }
  for (const font of SHARED_FONTS) await fetchFile(`fonts/${font.file}`, font.url, manifest);
  await fetchJuzs(manifest);
  await fetchSajdahs(manifest);
  await fetchHizbs(manifest);

  fs.writeFileSync(path.join(MADANI_V2_CACHE, 'manifest.json'), JSON.stringify(sortedManifest(manifest), null, 2));
  console.log(`Madani v2: surahs ${firstSurah}–${lastSurah}, ${pages.size} page fonts → ${path.relative(process.cwd(), MADANI_V2_CACHE)}`);
}

// "78-114" or "112" as a first and last surah
function parseSurahs(range: string): [number, number] {
  const match = /^(\d+)(?:-(\d+))?$/.exec(range);
  if (match === null) throw new Error(`--surahs must look like 112 or 78-114 (got "${range}")`);
  return [Number(match[1]), Number(match[2] ?? match[1])];
}

// The manifest already in the cache, by file
function readManifest(): Map<string, ManifestEntry> {
  const manifestPath = path.join(MADANI_V2_CACHE, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return new Map();
  const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ManifestEntry[];
  return new Map(entries.map((entry) => [entry.file, entry]));
}

// The manifest entries in file order, so the file is stable between runs
function sortedManifest(manifest: Map<string, ManifestEntry>): ManifestEntry[] {
  return [...manifest.values()].sort((first, second) => first.file.localeCompare(second.file));
}

// One surah's v2 layout: from the cache when present, otherwise from the API (one request, all its ayahs)
async function fetchSurahLayout(surah: number, manifest: Map<string, ManifestEntry>): Promise<SurahLayout> {
  const file = `layout/s${surah}.json`;
  const filePath = path.join(MADANI_V2_CACHE, file);
  if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8')) as SurahLayout;
  const url = `${LAYOUT_URL}/${surah}?words=true&word_fields=code_v2,v2_page,line_number&mushaf=1&per_page=300`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The layout request for surah ${surah} failed: HTTP ${response.status} from ${url}`);
  const body = (await response.json()) as { verses: ApiVerse[]; pagination: { total_records: number } };
  if (body.verses.length !== body.pagination.total_records) {
    throw new Error(`Surah ${surah}: the API returned ${body.verses.length} of ${body.pagination.total_records} ayahs`);
  }
  const layout: SurahLayout = { surah, url, ayahs: body.verses.map(toLayoutAyah) };
  const content = JSON.stringify(layout);
  fs.writeFileSync(filePath, content);
  manifest.set(file, { file, url, sha256: sha256Of(Buffer.from(content)) });
  return layout;
}

// The ayahs of each juz (the API lists every juz twice, under two ids): from the cache when present
async function fetchJuzs(manifest: Map<string, ManifestEntry>): Promise<void> {
  const file = 'juzs.json';
  if (fs.existsSync(path.join(MADANI_V2_CACHE, file))) return;
  const response = await fetch(JUZS_URL);
  if (!response.ok) throw new Error(`The juz request failed: HTTP ${response.status} from ${JUZS_URL}`);
  const body = (await response.json()) as { juzs: { juz_number: number; verse_mapping: Record<string, string> }[] };
  const byNumber = new Map<number, JuzRange>();
  for (const entry of body.juzs) byNumber.set(entry.juz_number, { juz: entry.juz_number, ayahs: entry.verse_mapping });
  const juzs = [...byNumber.values()].sort((first, second) => first.juz - second.juz);
  if (juzs.length !== 30) throw new Error(`The juz request returned ${juzs.length} juz, not 30`);
  const content = JSON.stringify(juzs, null, 2);
  fs.writeFileSync(path.join(MADANI_V2_CACHE, file), content);
  manifest.set(file, { file, url: JUZS_URL, sha256: sha256Of(Buffer.from(content)) });
}

// quran.com's sajdah number of every ayah the built text marks with ۩ (15 requests, once): from the cache when present
async function fetchSajdahs(manifest: Map<string, ManifestEntry>): Promise<void> {
  const file = 'sajdahs.json';
  if (fs.existsSync(path.join(MADANI_V2_CACHE, file))) return;
  if (!fs.existsSync(BUILT_TEXT)) throw new Error(`Missing ${BUILT_TEXT}. Run: pnpm --filter @hifzai/quran-data build-data`);
  const text = JSON.parse(fs.readFileSync(BUILT_TEXT, 'utf8')) as QuranText;
  const keys = text.surahs.flatMap((surah) => surah.ayahs.filter((ayah) => ayah.words.some((word) => word.textUthmani.includes(SAJDAH_SIGN))).map((ayah) => ayah.key));
  const sajdahs: SajdahEntry[] = [];
  for (const key of keys) sajdahs.push({ key, sajdahNumber: await fetchSajdahNumber(key) });
  const content = JSON.stringify(sajdahs, null, 2);
  fs.writeFileSync(path.join(MADANI_V2_CACHE, file), content);
  manifest.set(file, { file, url: `${VERSE_URL}/<key>?fields=sajdah_number`, sha256: sha256Of(Buffer.from(content)) });
}

// One ayah's sajdah number on quran.com (null when the verse has none)
async function fetchSajdahNumber(key: string): Promise<number | null> {
  const url = `${VERSE_URL}/${key}?fields=sajdah_number`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The verse request for ${key} failed: HTTP ${response.status} from ${url}`);
  const body = (await response.json()) as { verse: { verse_key: string; sajdah_number: number | null } };
  if (body.verse.verse_key !== key) throw new Error(`The verse request for ${key} returned ${body.verse.verse_key}`);
  return body.verse.sajdah_number;
}

// The first ayah of every hizb (60 requests, once): from the cache when present
async function fetchHizbs(manifest: Map<string, ManifestEntry>): Promise<void> {
  const file = 'hizbs.json';
  if (fs.existsSync(path.join(MADANI_V2_CACHE, file))) return;
  const starts: string[] = [];
  for (let hizb = 1; hizb <= HIZB_COUNT; hizb++) starts.push(await fetchHizbStart(hizb));
  const content = JSON.stringify(starts, null, 2);
  fs.writeFileSync(path.join(MADANI_V2_CACHE, file), content);
  manifest.set(file, { file, url: `${HIZB_URL}/<hizb>?per_page=1&fields=hizb_number`, sha256: sha256Of(Buffer.from(content)) });
}

// The key of one hizb's first ayah on quran.com ("2:75" for hizb 2)
async function fetchHizbStart(hizb: number): Promise<string> {
  const url = `${HIZB_URL}/${hizb}?per_page=1&fields=hizb_number`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The hizb request for hizb ${hizb} failed: HTTP ${response.status} from ${url}`);
  const body = (await response.json()) as { verses: { verse_key: string; hizb_number: number }[] };
  const first = body.verses[0];
  if (first === undefined || first.hizb_number !== hizb) throw new Error(`The hizb request for hizb ${hizb} returned no ayah of that hizb (${url})`);
  return first.verse_key;
}

// The glyphs of one ayah as the layout keeps them
function toLayoutAyah(verse: ApiVerse): LayoutAyah {
  const glyphs = verse.words.map((word): LayoutGlyph => {
    const type = word.char_type_name;
    if (type !== 'word' && type !== 'end') throw new Error(`${verse.verse_key}:${word.position} has an unexpected type "${type}"`);
    return { position: word.position, type, code: word.code_v2, page: word.v2_page, line: word.line_number };
  });
  return { key: verse.verse_key, glyphs };
}

// Downloads one file into the cache unless it is already there
async function fetchFile(file: string, url: string, manifest: Map<string, ManifestEntry>): Promise<void> {
  const filePath = path.join(MADANI_V2_CACHE, file);
  if (fs.existsSync(filePath) && manifest.has(file)) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Downloading ${file} failed: HTTP ${response.status} from ${url}`);
  const content = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(filePath, content);
  manifest.set(file, { file, url, sha256: sha256Of(content) });
}

// The SHA-256 of some bytes, as hex
function sha256Of(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

// Runs only as a script, so build-app-data can import the cache path and types
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
