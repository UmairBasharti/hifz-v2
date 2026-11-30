// Prefixes and session boundaries (ALIGNMENT_ENGINE §7): the optional isti'ādha, and the Bismillah before a surah
import type { ExpectedWordInput, SessionAyahInput } from './types.ts';
import { idsFromNames } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيْطَٰنِ ٱلرَّجِيمِ in the model's units, written the way the reference writes ayahs:
// ibtidāʾ start, waṣl inside (hamzat al-waṣl dropped, a doubled letter once), pausal end. Not Quran text, so it is a
// constant here; it is consumed silently and never scored
const ISTIADHA_WORDS = ['ء a ع uu ذ u', 'ب i ل aa ه i', 'م i ن a', 'ش a ي ط aa ن i', 'ر a ج ii م'];

// One ayah of the model's reference, linked to our word keys (from packages/quran-data's reference table)
export interface ReferenceAyahInput {
  key: string;
  words: { wordKey: string; part: number; partCount: number; units: number[] }[];
}

// Where the engine finds reference ayahs and whether a word starts with hamzat al-waṣl
export interface ReferenceLookup {
  ayah(key: string): ReferenceAyahInput | undefined;
  startsWithHamzatWasl(wordKey: string): boolean;
  // The word's Uthmani text, for its stopping forms (§6.3); optional, the engine falls back to unit rules without it
  wordText?(wordKey: string): string | undefined;
  // Stems of Quran words a word with these units may be swapped with (§5.4, packages/quran-data build-lookalikes)
  lookalikeStems?(units: readonly number[]): readonly number[][] | undefined;
}

// One stretch of a surah to recite
export interface RecitationRange {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

// The session's ayahs in reading order, with their prefixes: an optional isti'ādha at the start; before a surah's
// ayah 1, the Bismillah (optional and scored; not for surah 1, where it is ayah 1; consumed silently before surah 9);
// before a custom range, an optional Bismillah consumed silently
export function buildSessionAyahs(vocabulary: Vocabulary, ranges: readonly RecitationRange[], lookup: ReferenceLookup, includeIstiadha = true): SessionAyahInput[] {
  const ayahs: SessionAyahInput[] = [];
  if (includeIstiadha) ayahs.push(istiadhaPrefix(vocabulary));
  for (const range of ranges) {
    const bismillah = bismillahPrefix(range, lookup);
    if (bismillah !== null) ayahs.push(bismillah);
    for (let ayah = range.fromAyah; ayah <= range.toAyah; ayah++) {
      ayahs.push({ key: `${range.surah}:${ayah}`, kind: 'ayah', optional: false, scored: true, words: linkedWords(requireAyah(lookup, `${range.surah}:${ayah}`), lookup) });
    }
  }
  return ayahs;
}

// The isti'ādha as an optional, unscored prefix
function istiadhaPrefix(vocabulary: Vocabulary): SessionAyahInput {
  const words = ISTIADHA_WORDS.map((names, index) => ({ wordKey: `0:0:${index + 1}`, part: 1, partCount: 1, units: idsFromNames(vocabulary, names) }));
  return { key: '0:0', kind: 'istiadha', optional: true, scored: false, words };
}

// The Bismillah said before this range, if any, with the pseudo-keys s:0:1…4 and the units of 1:1
function bismillahPrefix(range: RecitationRange, lookup: ReferenceLookup): SessionAyahInput | null {
  if (range.surah === 1 && range.fromAyah === 1) return null;
  const opening = requireAyah(lookup, '1:1');
  const words = opening.words.map((word, index) => ({ wordKey: `${range.surah}:0:${index + 1}`, part: 1, partCount: 1, units: word.units, ...textOf(lookup, word.wordKey, word.partCount) }));
  const scored = range.fromAyah === 1 && range.surah !== 9;
  return { key: `${range.surah}:0`, kind: 'bismillah', optional: true, scored, words };
}

// The reference words of an ayah with the hamzat al-waṣl flag from the text
function linkedWords(ayah: ReferenceAyahInput, lookup: ReferenceLookup): ExpectedWordInput[] {
  return ayah.words.map((word) => ({ ...word, startsWithHamzatWasl: word.part === 1 && lookup.startsWithHamzatWasl(word.wordKey), ...textOf(lookup, word.wordKey, word.partCount), ...lookalikesOf(lookup, word.units) }));
}

// The look-alike stems of a word, when the lookup has any
function lookalikesOf(lookup: ReferenceLookup, units: readonly number[]): { lookalikes?: number[][] } {
  const stems = lookup.lookalikeStems?.(units);
  return stems === undefined || stems.length === 0 ? {} : { lookalikes: stems.map((stem) => [...stem]) };
}

// The written text of a whole word, when the lookup has it; a word the model says in parts (a disjoint-letter opening,
// a written space) gets none, since its ending is not one of its parts' endings
function textOf(lookup: ReferenceLookup, wordKey: string, partCount: number): { text?: string } {
  const text = partCount === 1 ? lookup.wordText?.(wordKey) : undefined;
  return text === undefined ? {} : { text };
}

// A reference ayah that must exist
function requireAyah(lookup: ReferenceLookup, key: string): ReferenceAyahInput {
  const ayah = lookup.ayah(key);
  if (ayah === undefined) throw new Error(`No reference units for ayah ${key}; rebuild packages/quran-data for this model`);
  return ayah;
}
