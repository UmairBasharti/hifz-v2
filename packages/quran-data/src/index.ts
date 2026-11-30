export { AYAH_COUNT, BISMILLAH_PSEUDO_AYAH, bismillahWordKey, formatAyahKey, formatWordKey, parseWordKey, SURAH_COUNT, surahHasBismillahPrefix } from './keys.ts';
export type { WordKeyParts } from './keys.ts';
export { normalizeForMatch, normalizeForMatchAlef, normalizeForTashkeel } from './normalization.ts';
export { buildLookalikeTable, LOOKALIKE_RULE, lookalikeFileName, wordStem } from './lookalikes.ts';
export type { LookalikeTable } from './lookalikes.ts';
export { buildReferenceTable, parseReferenceUnitsJsonl, referenceFileName } from './reference.ts';
export type { ReferenceUnitsLine } from './reference.ts';
export { DATA_VERSION, readV1QuranData } from './v1-source.ts';
export { linkAyahToReference } from './word-map.ts';
export type { AyahLinkResult } from './word-map.ts';
export type {
  AyahEndGlyph,
  QuranAyah,
  QuranSurah,
  QuranText,
  QuranWord,
  ReferenceAyahData,
  ReferenceModelData,
  ReferenceTableData,
  ReferenceWordData,
  WordMapEntry,
  WordMapRule,
} from './types.ts';
