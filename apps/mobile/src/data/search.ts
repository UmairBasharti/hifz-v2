// Search (UI_UX_SPEC §3): one box that understands a surah name (English or Arabic, forgiving about spelling: "yaseen"
// finds Ya-Sin), an ayah ("2:255", "2 255"), a page or juz ("page 50", "juz 3", or just a number), and Arabic words
// inside the ayahs (typed with or without diacritics). An Urdu or Persian keyboard's letters (ی ک ہ ۃ ے ھ) count as the
// Arabic ones, and Eastern digits (٢٥٥, ۲۵۵) as digits (#32). Every page in a result is a page of the Mushaf in use
// (#31). The ayah text comes from our own build (search-index.json, AGENTS.md rule 4). Pure: the app passes its index,
// the search rows and its Mushaf's pages (search-data.ts), the tests the built files
import type { JuzInfo, SurahInfo } from './quran';

// One search result, with its pages in the Mushaf in use
export type SearchResult =
  | { kind: 'surah'; surah: SurahInfo; page: number }
  // page: in the Mushaf in use; madaniPage: in the Madani Mushaf, whose page fonts draw the ayah (#72)
  | { kind: 'ayah'; surah: number; ayah: number; page: number; madaniPage: number; text: string }
  | { kind: 'page'; page: number }
  | { kind: 'juz'; juz: JuzInfo; firstPage: number; lastPage: number };

// [surah, ayah, page, Uthmani text, letters only]
export type IndexRow = [number, number, number, string, string];

// Where things are in the Mushaf in use: the page a surah starts on, a juz's pages, and an ayah's page (given its
// Madani page from the index row)
export type MushafPages = {
  surahStart: (surah: SurahInfo) => number;
  juzPages: (juz: JuzInfo) => { firstPage: number; lastPage: number };
  ayahPage: (surah: number, ayah: number, madaniPage: number) => number;
};

// What search looks in: every surah and juz, the ayah rows (read only when an ayah search needs them), how many pages
// the Mushaf in use has, and where things are in it
export type SearchData = { surahs: SurahInfo[]; juzs: JuzInfo[]; rows: () => IndexRow[]; pageCount: number; pages: MushafPages };

const MAX_AYAH_RESULTS = 50;
const ARABIC_LETTER = /[ء-يٱ]/;
// Diacritics, Quranic marks and the tatweel, which people do not type
const ARABIC_MARKS = /[ؐ-ؚـً-ٰٟۖ-ۭ]/g;

// The letters an Urdu or Persian keyboard types where Arabic has another: farsi yeh, yeh barree (with hamza too) → ي,
// keheh → ك, heh goal and heh doachashmee → ه, teh marbuta goal → ة
const KEYBOARD_LETTERS: Record<string, string> = { 'ی': 'ي', 'ے': 'ي', 'ۓ': 'ي', 'ک': 'ك', 'ہ': 'ه', 'ھ': 'ه', 'ۃ': 'ة' };
const KEYBOARD_LETTER = /[یےۓکہھۃ]/g;
// Arabic-Indic (٠–٩) and Eastern Arabic-Indic, as on Urdu and Persian keyboards (۰–۹)
const EASTERN_DIGIT = /[٠-٩۰-۹]/g;

type NormalizedRow = { row: IndexRow; letters: string };
const normalizedCache = new WeakMap<IndexRow[], NormalizedRow[]>();

// Everything that matches the query, best first: places (ayah, surah, juz, page), then ayahs containing the words
export function search(data: SearchData, query: string): SearchResult[] {
  const trimmed = withArabicLetters(withWesternDigits(query)).trim();
  if (trimmed === '') return [];
  const reference = ayahReference(data, trimmed);
  if (reference !== null) return reference;
  const numbered = numberedPlace(data, trimmed);
  if (numbered !== null) return numbered;
  if (ARABIC_LETTER.test(trimmed)) return [...arabicSurahNames(data, trimmed), ...ayahsContaining(data, trimmed)];
  return latinSurahNames(data, trimmed);
}

// "2:255", "2 255" or "2.255": that ayah, when it exists
function ayahReference(data: SearchData, query: string): SearchResult[] | null {
  const match = /^(\d{1,3})\s*[:.\s]\s*(\d{1,3})$/.exec(query);
  if (match === null) return null;
  const surah = data.surahs[Number(match[1]) - 1];
  const ayah = Number(match[2]);
  if (surah === undefined || ayah < 1 || ayah > surah.ayahCount) return [];
  const row = data.rows().find((candidate) => candidate[0] === surah.number && candidate[1] === ayah);
  return row === undefined ? [] : [ayahResult(data, row)];
}

// "page 50", "juz 3", "para 3", or a bare number (a surah, a juz and a page with that number, where they exist)
function numberedPlace(data: SearchData, query: string): SearchResult[] | null {
  const lower = query.toLowerCase();
  const page = /^(?:page|p|pg|صفحة|صفحه)\s*(\d{1,3})$/.exec(lower);
  if (page !== null) return pageResults(data, Number(page[1]));
  const juz = /^(?:juz|juzz|para|parah|sipara|جزء|پاره|پارة|سپاره)\s*(\d{1,2})$/.exec(lower);
  if (juz !== null) return juzResults(data, Number(juz[1]));
  if (!/^\d{1,3}$/.test(lower)) return null;
  const number = Number(lower);
  const surah = data.surahs[number - 1];
  return [...(surah === undefined ? [] : [surahResult(data, surah)]), ...juzResults(data, number), ...pageResults(data, number)];
}

// A page result, when the page exists
function pageResults(data: SearchData, page: number): SearchResult[] {
  return page >= 1 && page <= data.pageCount ? [{ kind: 'page', page }] : [];
}

// A juz result with its pages, when the juz exists
function juzResults(data: SearchData, juz: number): SearchResult[] {
  const info = data.juzs[juz - 1];
  return info === undefined ? [] : [{ kind: 'juz', juz: info, ...data.pages.juzPages(info) }];
}

// A surah result with the page it starts on
function surahResult(data: SearchData, surah: SurahInfo): SearchResult {
  return { kind: 'surah', surah, page: data.pages.surahStart(surah) };
}

// Surahs whose English name matches: whole-name matches first, then names containing the query, then names whose
// consonants contain the query's (so "yaseen" finds Ya-Sin and "baqara" finds Al-Baqarah)
function latinSurahNames(data: SearchData, query: string): SearchResult[] {
  const wanted = latinKey(query);
  const wantedConsonants = consonantsOf(wanted);
  if (wanted === '') return [];
  const scored = data.surahs.map((surah) => {
    const name = latinKey(surah.nameSimple);
    const bare = name.replace(/^(al|an|ar|as|at|ad|adh|ash|az|ath)/, '');
    if (name === wanted || bare === wanted) return { surah, score: 3 };
    if (name.includes(wanted)) return { surah, score: 2 };
    if (wantedConsonants.length >= 2 && consonantsOf(name).includes(wantedConsonants)) return { surah, score: 1 };
    return { surah, score: 0 };
  });
  return scored
    .filter((entry) => entry.score > 0)
    .sort((first, second) => second.score - first.score || first.surah.number - second.surah.number)
    .map((entry) => surahResult(data, entry.surah));
}

// A Latin name or query as lowercase letters and digits only ("Al-Baqarah" → "albaqarah")
function latinKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// The consonants of a Latin key, with doubled letters once ("yaseen" → "ysn")
function consonantsOf(key: string): string {
  return key.replace(/[aeiouy]/g, (letter, offset: number) => (offset === 0 && letter === 'y' ? letter : '')).replace(/(.)\1+/g, '$1');
}

// Surahs whose Arabic name contains the query
function arabicSurahNames(data: SearchData, query: string): SearchResult[] {
  const wanted = normalizeArabic(query);
  return data.surahs
    .filter((surah) => normalizeArabic(surah.nameArabic).includes(wanted))
    .map((surah) => surahResult(data, surah));
}

// Ayahs whose letters contain the query's letters, in Mushaf order, at most 50. The letter alef is left out on both
// sides: the Mushaf writes many alefs small or not at all (ذَٰلِكَ, ٱلْكِتَـٰبُ), and people type them either way
function ayahsContaining(data: SearchData, query: string): SearchResult[] {
  const wanted = withoutAlef(normalizeArabic(query));
  if (wanted.replace(/\s/g, '').length < 2) return [];
  const results: SearchResult[] = [];
  for (const entry of searchableRows(data)) {
    if (!entry.letters.includes(wanted)) continue;
    results.push(ayahResult(data, entry.row));
    if (results.length >= MAX_AYAH_RESULTS) break;
  }
  return results;
}

// An ayah result from an index row, on its page in the Mushaf in use
function ayahResult(data: SearchData, row: IndexRow): SearchResult {
  return { kind: 'ayah', surah: row[0], ayah: row[1], page: data.pages.ayahPage(row[0], row[1], row[2]), madaniPage: row[2], text: row[3] };
}

// Eastern digits as 0–9 ("٢:٢٥٥" → "2:255")
function withWesternDigits(text: string): string {
  return text.replace(EASTERN_DIGIT, (digit) => String((digit.codePointAt(0) ?? 0) - (digit >= '۰' ? 0x06f0 : 0x0660)));
}

// An Urdu or Persian keyboard's letters as the Arabic ones the Quran text uses ("کتاب" → "كتاب")
function withArabicLetters(text: string): string {
  return text.replace(KEYBOARD_LETTER, (letter) => KEYBOARD_LETTERS[letter] ?? letter);
}

// Arabic as people type it: no diacritics or marks, one alef, ى as ي, ة as ه, hamza seats as their letters, one space
export function normalizeArabic(text: string): string {
  return withArabicLetters(text)
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

// Text with the letter alef taken out
function withoutAlef(text: string): string {
  return text.replace(/ا/g, '');
}

// The rows with their letters normalized, once per set of rows
function searchableRows(data: SearchData): NormalizedRow[] {
  const rows = data.rows();
  const cached = normalizedCache.get(rows);
  if (cached !== undefined) return cached;
  const normalized = rows.map((row) => ({ row, letters: withoutAlef(normalizeArabic(row[4])) }));
  normalizedCache.set(rows, normalized);
  return normalized;
}
