// The built Quran data: one canonical text (Hafs ʿan ʿAsim, Madani Uthmani) keyed by `s:a:w` (MUSHAF_DATA §2, §4.2)

// One written word of the Mushaf
export interface QuranWord {
  key: string;
  surah: number;
  ayah: number;
  word: number;
  textUthmani: string;
  textMatch: string;
  textMatchAlef: string;
  textTashkeel: string;
  // QCF v1 glyph and its place on the Madani page, for display
  codeV1: string | null;
  page: number | null;
  line: number | null;
  isAyahEnd: boolean;
  // Starts with ٱ: said with a glottal stop and a vowel only when recitation starts on this word (ibtidāʾ)
  startsWithHamzatWasl: boolean;
}

// One ayah and its words in reading order
export interface QuranAyah {
  key: string;
  surah: number;
  ayah: number;
  words: QuranWord[];
  // The decorative ayah-number glyph that ends the ayah on the Madani page (display only, never recited)
  end: AyahEndGlyph | null;
}

// Where and how the ayah-end marker is drawn (QCF v1)
export interface AyahEndGlyph {
  codeV1: string;
  page: number;
  line: number;
}

// One surah
export interface QuranSurah {
  number: number;
  nameArabic: string;
  nameSimple: string;
  ayahs: QuranAyah[];
  bismillahPrefix: boolean;
}

// The whole text
export interface QuranText {
  dataVersion: string;
  surahs: QuranSurah[];
}

// One of the model's reference words, linked to our word. Normally part 1 of 1; a disjoint-letter opening such as
// الٓمٓ is one of our words spoken as one reference word per letter (part 1…3 of 3), and a written word with a
// space (بَعْدَ مَا) is two reference words (MUSHAF_DATA §5.1)
export interface ReferenceWordData {
  wordKey: string;
  part: number;
  partCount: number;
  units: number[];
}

// The model's expected units for one ayah, grouped by reference word and linked to our words
export interface ReferenceAyahData {
  key: string;
  words: ReferenceWordData[];
}

// The model a reference table belongs to; the table is rebuilt when any of this changes (MUSHAF_DATA §7)
export interface ReferenceModelData {
  id: string;
  version: string;
  build: string;
  tokensSha256: string;
}

// The built reference table for one model
export interface ReferenceTableData {
  model: ReferenceModelData;
  tokenNames: string[];
  ayahs: Record<string, ReferenceAyahData>;
  // Only the ayahs that do not map 1:1, with the rule that maps them
  wordMap: WordMapEntry[];
}

// One ayah whose reference words do not map 1:1 to our words
export interface WordMapEntry {
  ayahKey: string;
  rule: WordMapRule;
  ourWordKey: string;
  referenceWordCount: number;
}

export type WordMapRule = 'disjoint-letters' | 'written-space';
