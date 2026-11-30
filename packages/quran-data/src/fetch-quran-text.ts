// Downloads, once, the Quran text the data build starts from, into packages/quran-data/cache/quran-text/quran_data.json
// (git-ignored): each surah's names and ayah count, and each ayah's words (Uthmani text with its QCF v1 glyph, page and
// line) and ayah-end glyph, from the quran.com API v4. These are the requests HifzAI v1 made, and the file has the shape
// v1 cached (v1-source.ts reads either), so building from source no longer needs v1's checkout or its Python backend.
// The file is kept once it is there. Run: pnpm --filter @hifzai/quran-data fetch-quran-text
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SURAH_COUNT } from './keys.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const QURAN_TEXT_FILE = path.join(PACKAGE_DIR, 'cache', 'quran-text', 'quran_data.json');

const API_BASE = 'https://api.quran.com/api/v4';
// The API allows 100 requests a minute
const PAUSE_BETWEEN_REQUESTS_MS = 700;

// One surah as the chapters request returns it
interface ApiChapter {
  id: number;
  name_simple: string;
  name_arabic: string;
  verses_count: number;
}

// The fields of one word (or ayah-end glyph) the verses request returns
interface ApiWord {
  char_type_name: string;
  text_uthmani: string;
  code_v1: string | null;
  v1_page: number | null;
  line_number: number | null;
}

// One ayah as the verses request returns it
interface ApiVerse {
  verse_number: number;
  words: ApiWord[];
}

// A glyph's place in the QCF v1 print
interface CachedGlyph {
  codeV1: string | null;
  page: number | null;
  line: number | null;
}

// One word as v1 cached it (the fields the build reads)
interface CachedWord extends CachedGlyph {
  text: string;
}

// One ayah as v1 cached it: its words without the ayah-end glyph, which is kept apart
interface CachedAyah {
  ayahNumber: number;
  words: CachedWord[];
  end: CachedGlyph | null;
}

// One surah as v1 cached it
interface CachedSurah {
  nameSimple: string;
  nameArabic: string;
  totalAyahs: number;
  ayahs: CachedAyah[];
}

// Fetches the 114 surahs one request each, then writes them in one file
async function main(): Promise<void> {
  if (fs.existsSync(QURAN_TEXT_FILE)) {
    console.log(`Already downloaded: ${path.relative(process.cwd(), QURAN_TEXT_FILE)} (delete it to download again)`);
    return;
  }
  const chapters = await fetchChapters();
  const surahs: Record<string, CachedSurah> = {};
  for (const chapter of chapters) {
    await pause(PAUSE_BETWEEN_REQUESTS_MS);
    surahs[String(chapter.id)] = toCachedSurah(chapter, await fetchVerses(chapter));
    console.log(`Surah ${chapter.id} of ${SURAH_COUNT}`);
  }
  fs.mkdirSync(path.dirname(QURAN_TEXT_FILE), { recursive: true });
  fs.writeFileSync(QURAN_TEXT_FILE, JSON.stringify(surahs));
  console.log(`Quran text: ${SURAH_COUNT} surahs → ${path.relative(process.cwd(), QURAN_TEXT_FILE)}`);
}

// Every surah's names and ayah count, in order (one request)
async function fetchChapters(): Promise<ApiChapter[]> {
  const body = await fetchJson<{ chapters: ApiChapter[] }>(`${API_BASE}/chapters?language=en`);
  const chapters = [...body.chapters].sort((first, second) => first.id - second.id);
  if (chapters.length !== SURAH_COUNT) throw new Error(`The chapters request returned ${chapters.length} surahs, not ${SURAH_COUNT}`);
  return chapters;
}

// One surah's ayahs with their words (one request: 300 a page covers Al-Baqarah's 286)
async function fetchVerses(chapter: ApiChapter): Promise<ApiVerse[]> {
  const url = `${API_BASE}/verses/by_chapter/${chapter.id}?words=true&word_fields=text_uthmani,code_v1,v1_page,line_number&per_page=300`;
  const body = await fetchJson<{ verses: ApiVerse[] }>(url);
  if (body.verses.length !== chapter.verses_count) {
    throw new Error(`Surah ${chapter.id}: the API returned ${body.verses.length} of ${chapter.verses_count} ayahs (${url})`);
  }
  return body.verses;
}

// One surah in v1's shape
function toCachedSurah(chapter: ApiChapter, verses: ApiVerse[]): CachedSurah {
  return { nameSimple: chapter.name_simple, nameArabic: chapter.name_arabic, totalAyahs: chapter.verses_count, ayahs: verses.map(toCachedAyah) };
}

// One ayah in v1's shape: the recited words, and the ayah-end glyph apart (other glyph types are left out, as v1 did)
function toCachedAyah(verse: ApiVerse): CachedAyah {
  const words = verse.words.filter((word) => word.char_type_name === 'word').map((word) => ({ text: word.text_uthmani, ...glyphOf(word) }));
  const end = verse.words.find((word) => word.char_type_name === 'end');
  return { ayahNumber: verse.verse_number, words, end: end === undefined ? null : glyphOf(end) };
}

// A word's QCF v1 glyph, page and line
function glyphOf(word: ApiWord): CachedGlyph {
  return { codeV1: word.code_v1, page: word.v1_page, line: word.line_number };
}

// One API answer as JSON, or an error naming the request that failed
async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The request failed: HTTP ${response.status} from ${url}`);
  return (await response.json()) as T;
}

// Waits a while, to stay inside the API's rate limit
async function pause(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// Runs only as a script, so build-data and the harness can import the file's path
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
