// Downloads, once, what the app needs to draw the Indo-Pak 15-line Mushaf (Qudratullah, Lahore; 610 pages), into
// packages/quran-data/cache/indopak15/ (git-ignored), so the build runs offline afterwards (MUSHAF_DATA §6):
//   layout/sN.json   each word's and ayah-end's Indo-Pak text, page and line, and each ayah's ruku, manzil and juz
//                    (quran.com API, mushaf 6)
//   chapters.json    each surah's place of revelation (Makkah or Madinah), for the surah's header box
//   font.ttf         the Indo-Pak Nastaleeq font (Hanafi, with waqf lāzim) from QUL's CDN
//   manifest.json    every file with its URL and SHA-256
// Files already in the cache are kept. Run: pnpm --filter @hifzai/quran-data fetch-indopak
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INDOPAK15_CACHE = path.join(PACKAGE_DIR, 'cache', 'indopak15');
// quran.com's own API (the one its website uses): mushaf 6 is the Indo-Pak 15-line Qudratullah layout
const LAYOUT_URL = 'https://api.qurancdn.com/api/qdc/verses/by_chapter';
const CHAPTERS_URL = 'https://api.qurancdn.com/api/qdc/chapters?language=en';
const INDOPAK15_MUSHAF = 6;
const FONT_URL = 'https://static-cdn.tarteel.ai/qul/fonts/nastaleeq/Hanafi/normal-v4.2.2/with-waqf-lazmi/font.ttf';
const SURAH_COUNT = 114;

// One word or ayah end of the Indo-Pak layout
export interface IndoPakGlyph {
  position: number;
  type: 'word' | 'end';
  text: string;
  page: number;
  line: number;
}

// One ayah of the Indo-Pak layout, with the ruku, manzil and juz it belongs to (ruku numbered through the Quran)
export interface IndoPakAyah {
  key: string;
  ruku: number;
  manzil: number;
  juz: number;
  glyphs: IndoPakGlyph[];
}

// One surah's place of revelation
export interface IndoPakChapter {
  surah: number;
  makki: boolean;
}

// What one layout/sN.json holds
export interface IndoPakSurahLayout {
  surah: number;
  url: string;
  ayahs: IndoPakAyah[];
}

// The fields of one word the API returns that the layout keeps
interface ApiWord {
  position: number;
  char_type_name: string;
  text_indopak: string;
  page_number: number;
  line_number: number;
}

// One file in the manifest
interface ManifestEntry {
  file: string;
  url: string;
  sha256: string;
}

// Fetches every surah's Indo-Pak layout, then the font
async function main(): Promise<void> {
  fs.mkdirSync(path.join(INDOPAK15_CACHE, 'layout'), { recursive: true });
  const manifest = readManifest();
  for (let surah = 1; surah <= SURAH_COUNT; surah++) await fetchSurahLayout(surah, manifest);
  await fetchChapters(manifest);
  await fetchFile('font.ttf', FONT_URL, manifest);
  const entries = [...manifest.values()].sort((first, second) => first.file.localeCompare(second.file));
  fs.writeFileSync(path.join(INDOPAK15_CACHE, 'manifest.json'), JSON.stringify(entries, null, 2));
  console.log(`Indo-Pak 15-line: ${SURAH_COUNT} surahs and the font → ${path.relative(process.cwd(), INDOPAK15_CACHE)}`);
}

// The manifest already in the cache, by file
function readManifest(): Map<string, ManifestEntry> {
  const manifestPath = path.join(INDOPAK15_CACHE, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return new Map();
  const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ManifestEntry[];
  return new Map(entries.map((entry) => [entry.file, entry]));
}

// One surah's Indo-Pak layout: from the cache when present, otherwise from the API (one request, all its ayahs)
async function fetchSurahLayout(surah: number, manifest: Map<string, ManifestEntry>): Promise<void> {
  const file = `layout/s${surah}.json`;
  if (fs.existsSync(path.join(INDOPAK15_CACHE, file))) return;
  const url = `${LAYOUT_URL}/${surah}?words=true&word_fields=text_indopak,page_number,line_number&mushaf=${INDOPAK15_MUSHAF}&per_page=all`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The Indo-Pak layout request for surah ${surah} failed: HTTP ${response.status} from ${url}`);
  const body = (await response.json()) as { verses: { verse_key: string; ruku_number: number; manzil_number: number; juz_number: number; words: ApiWord[] }[] };
  const ayahs = body.verses.map((verse) => ({
    key: verse.verse_key,
    ruku: verse.ruku_number,
    manzil: verse.manzil_number,
    juz: verse.juz_number,
    glyphs: verse.words.map((word) => toGlyph(verse.verse_key, word)),
  }));
  const layout: IndoPakSurahLayout = { surah, url, ayahs };
  const content = JSON.stringify(layout);
  fs.writeFileSync(path.join(INDOPAK15_CACHE, file), content);
  manifest.set(file, { file, url, sha256: sha256Of(Buffer.from(content)) });
}

// Every surah's place of revelation, from the cache when present
async function fetchChapters(manifest: Map<string, ManifestEntry>): Promise<void> {
  const file = 'chapters.json';
  if (fs.existsSync(path.join(INDOPAK15_CACHE, file))) return;
  const response = await fetch(CHAPTERS_URL);
  if (!response.ok) throw new Error(`The chapters request failed: HTTP ${response.status} from ${CHAPTERS_URL}`);
  const body = (await response.json()) as { chapters: { id: number; revelation_place: string }[] };
  const chapters: IndoPakChapter[] = body.chapters.map((chapter) => ({ surah: chapter.id, makki: chapter.revelation_place === 'makkah' }));
  if (chapters.length !== SURAH_COUNT) throw new Error(`The chapters request returned ${chapters.length} surahs`);
  const content = JSON.stringify(chapters);
  fs.writeFileSync(path.join(INDOPAK15_CACHE, file), content);
  manifest.set(file, { file, url: CHAPTERS_URL, sha256: sha256Of(Buffer.from(content)) });
}

// One word as the layout keeps it, refusing a type the build does not know
function toGlyph(ayahKey: string, word: ApiWord): IndoPakGlyph {
  const type = word.char_type_name;
  if (type !== 'word' && type !== 'end') throw new Error(`${ayahKey}:${word.position} has an unexpected type "${type}"`);
  return { position: word.position, type, text: word.text_indopak, page: word.page_number, line: word.line_number };
}

// Downloads one file into the cache unless it is already there
async function fetchFile(file: string, url: string, manifest: Map<string, ManifestEntry>): Promise<void> {
  const filePath = path.join(INDOPAK15_CACHE, file);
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

// Runs only as a script, so the build can import the cache path and types
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
