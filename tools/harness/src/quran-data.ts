import fs from 'node:fs';
import { asNumber, asRecord, asString } from './json.ts';

// One ayah of v1's cached data: its key and the Uthmani text of each word
export interface V1Ayah {
  surah: number;
  ayah: number;
  key: string;
  words: string[];
}

export const SURAH_COUNT = 114;
export const AYAH_COUNT = 6236;

// Loads v1's quran_data.json and returns every ayah in reading order (6,236 by the Kufan count)
export function loadV1Ayahs(filePath: string): V1Ayah[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Quran text not found at ${filePath}. Run: pnpm --filter @hifzai/quran-data fetch-quran-text (or pass --quran-data <path>).`);
  }
  const parsed = asRecord(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  if (parsed === null) {
    throw new Error(`v1 Quran data at ${filePath} is not a JSON object keyed by surah number`);
  }
  const ayahs: V1Ayah[] = [];
  for (let surah = 1; surah <= SURAH_COUNT; surah++) {
    ayahs.push(...readSurahAyahs(parsed, surah));
  }
  if (ayahs.length !== AYAH_COUNT) {
    throw new Error(`v1 Quran data has ${ayahs.length} ayahs; expected ${AYAH_COUNT}`);
  }
  return ayahs;
}

// Reads one surah's ayahs from the v1 structure { "<surah>": { ayahs: [{ ayahNumber, words: [{ text }] }] } }
function readSurahAyahs(data: Record<string, unknown>, surah: number): V1Ayah[] {
  const surahEntry = asRecord(data[String(surah)]);
  const ayahList = surahEntry?.['ayahs'];
  if (!Array.isArray(ayahList)) {
    throw new Error(`v1 Quran data has no ayah list for surah ${surah}`);
  }
  return ayahList.map((ayahEntry: unknown) => readAyah(ayahEntry, surah));
}

// Reads one ayah's number and word texts
function readAyah(ayahEntry: unknown, surah: number): V1Ayah {
  const ayahRecord = asRecord(ayahEntry);
  const ayah = asNumber(ayahRecord?.['ayahNumber']);
  const wordList = ayahRecord?.['words'];
  if (ayah === null || !Array.isArray(wordList)) {
    throw new Error(`v1 Quran data has a malformed ayah in surah ${surah}`);
  }
  const words = wordList.map((wordEntry: unknown) => asString(asRecord(wordEntry)?.['text']) ?? '');
  return { surah, ayah, key: `${surah}:${ayah}`, words };
}
