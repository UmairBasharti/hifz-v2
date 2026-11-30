import type { QuranAyah, QuranWord, ReferenceAyahData, ReferenceWordData, WordMapEntry, WordMapRule } from './types.ts';

// The letters that open surahs as ḥurūf muqaṭṭaʿāt, after normalizeForMatch (ٱ/أ folded to ا)
const DISJOINT_LETTERS = new Set(['ا', 'ل', 'م', 'ص', 'ر', 'ك', 'ه', 'ي', 'ع', 'ط', 'س', 'ح', 'ق', 'ن']);

// Fatḥa, kasra, ḍamma, the tanwīns, shadda and sukūn. Disjoint letters are written without any of them
// (الٓمٓ carries only the maddah, طه nothing), unlike ordinary words made of the same letters (قُلْ)
const VOWEL_MARKS = /[ً-ْ]/;

// How one of our words expands into the model's reference words
interface WordExpansion {
  wordKey: string;
  referenceWordCount: number;
  rule: WordMapRule | null;
}

// The outcome of linking one ayah: the linked words, or why it could not be linked
export type AyahLinkResult =
  | { ok: true; ayah: ReferenceAyahData; wordMap: WordMapEntry[] }
  | { ok: false; ayahKey: string; reason: string };

// Links the model's reference words of one ayah (unit ids grouped by reference word) to our words (MUSHAF_DATA §5.1).
// Equal counts map 1:1. Otherwise two rules apply: a written word with a space is one reference word per part,
// and a disjoint-letter opening (الٓمٓ) is one reference word per letter. Anything else is reported, never guessed
export function linkAyahToReference(ourAyah: QuranAyah, referenceWords: number[][]): AyahLinkResult {
  const expansions = planExpansions(ourAyah, referenceWords.length);
  if (expansions === null) {
    const reason = `the model has ${referenceWords.length} words and our text has ${ourAyah.words.length}, and no rule explains the difference`;
    return { ok: false, ayahKey: ourAyah.key, reason };
  }
  const words: ReferenceWordData[] = [];
  let referenceIndex = 0;
  for (const expansion of expansions) {
    for (let part = 1; part <= expansion.referenceWordCount; part++) {
      const units = referenceWords[referenceIndex] ?? [];
      words.push({ wordKey: expansion.wordKey, part, partCount: expansion.referenceWordCount, units });
      referenceIndex++;
    }
  }
  return { ok: true, ayah: { key: ourAyah.key, words }, wordMap: toWordMapEntries(ourAyah.key, expansions) };
}

// Decides how many reference words each of our words becomes, or null when no rule makes the counts agree
function planExpansions(ourAyah: QuranAyah, referenceWordCount: number): WordExpansion[] | null {
  const plain = ourAyah.words.map((word) => ({ wordKey: word.key, referenceWordCount: 1, rule: null }));
  if (referenceWordCount === plain.length) {
    return plain;
  }
  const withSpaces = ourAyah.words.map((word) => expandWrittenSpace(word.key, word.textMatch));
  if (totalReferenceWords(withSpaces) === referenceWordCount) {
    return withSpaces;
  }
  const firstWord = ourAyah.words[0];
  const disjoint = firstWord === undefined ? null : expandDisjointLetters(firstWord);
  if (disjoint === null) {
    return null;
  }
  const withDisjoint = [disjoint, ...withSpaces.slice(1)];
  return totalReferenceWords(withDisjoint) === referenceWordCount ? withDisjoint : null;
}

// One reference word per space-separated part of the written word (بَعْدَ مَا → 2)
function expandWrittenSpace(wordKey: string, textMatch: string): WordExpansion {
  const partCount = textMatch.split(' ').length;
  return { wordKey, referenceWordCount: partCount, rule: partCount > 1 ? 'written-space' : null };
}

// One reference word per letter when the word is written as disjoint letters (الٓمٓ → 3), otherwise null
function expandDisjointLetters(word: QuranWord): WordExpansion | null {
  const letters = [...word.textMatch];
  const allDisjoint = letters.length > 1 && letters.every((letter) => DISJOINT_LETTERS.has(letter));
  if (!allDisjoint || VOWEL_MARKS.test(word.textUthmani)) {
    return null;
  }
  return { wordKey: word.key, referenceWordCount: letters.length, rule: 'disjoint-letters' };
}

// The number of reference words a plan produces
function totalReferenceWords(expansions: WordExpansion[]): number {
  return expansions.reduce((total, expansion) => total + expansion.referenceWordCount, 0);
}

// The word_map rows for the words that did not map 1:1
function toWordMapEntries(ayahKey: string, expansions: WordExpansion[]): WordMapEntry[] {
  const entries: WordMapEntry[] = [];
  for (const expansion of expansions) {
    if (expansion.rule === null) {
      continue;
    }
    entries.push({ ayahKey, rule: expansion.rule, ourWordKey: expansion.wordKey, referenceWordCount: expansion.referenceWordCount });
  }
  return entries;
}
