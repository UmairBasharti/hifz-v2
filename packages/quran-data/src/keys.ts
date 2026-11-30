// Word and ayah identity (MUSHAF_DATA §2). The word key `s:a:w` is the one ID used everywhere.

export const SURAH_COUNT = 114;
export const AYAH_COUNT = 6236;

// The Bismillah prefix of a surah is not one of its words: it uses the pseudo-ayah 0 (`s:0:1…4`)
export const BISMILLAH_PSEUDO_AYAH = 0;

// The three parts of a word key
export interface WordKeyParts {
  surah: number;
  ayah: number;
  word: number;
}

// "2:255:3" from its parts
export function formatWordKey(surah: number, ayah: number, word: number): string {
  return `${surah}:${ayah}:${word}`;
}

// "2:255" from its parts
export function formatAyahKey(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

// The pseudo-key of word `word` (1–4) of the Bismillah said before surah `surah`
export function bismillahWordKey(surah: number, word: number): string {
  return formatWordKey(surah, BISMILLAH_PSEUDO_AYAH, word);
}

// Splits "s:a:w" into numbers, throwing on anything else
export function parseWordKey(key: string): WordKeyParts {
  const parts = key.split(':').map(Number);
  const [surah, ayah, word] = parts;
  if (parts.length !== 3 || surah === undefined || ayah === undefined || word === undefined || parts.some((part) => !Number.isInteger(part))) {
    throw new Error(`Not a word key (s:a:w): "${key}"`);
  }
  return { surah, ayah, word };
}

// True for surahs recited with the Bismillah as an optional prefix: every surah except 1 (where it is ayah 1) and 9
export function surahHasBismillahPrefix(surah: number): boolean {
  return surah !== 1 && surah !== 9;
}
