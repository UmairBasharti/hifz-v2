// The single-unit edits a word is tested against, exactly as the calibration's `word.readout` lists them:
// a consonant → each of the 28 consonants + the ikhfāʾ nasal; a vowel → each other vowel; delete a token; insert a
// vowel after a consonant with no vowel after it. An edit that empties the word is dropped.
import type { SiteClass } from './types.ts';
import { isConsonantLike, isShortVowel, isVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// One edit of the expected sequence. Positions are label indexes in the whole sequence being scored;
// an insertion goes before label `position`
export interface UnitEdit {
  kind: 'substitute' | 'delete' | 'insert';
  position: number;
  token: number;
  siteClass: SiteClass;
  // The unit of the word the edit is about (for an insertion, the consonant it follows)
  unitIndex: number;
}

// Every edit inside the word that occupies labels [wordStart, wordEnd) of the sequence
export function wordEdits(vocabulary: Vocabulary, sequence: readonly number[], wordStart: number, wordEnd: number): UnitEdit[] {
  const edits: UnitEdit[] = [];
  const wordLength = wordEnd - wordStart;
  for (let position = wordStart; position < wordEnd; position++) {
    const unitIndex = position - wordStart;
    const unit = sequence[position] ?? -1;
    edits.push(...substitutionsOf(vocabulary, unit, position, unitIndex));
    if (wordLength > 1) {
      edits.push({ kind: 'delete', position, token: -1, siteClass: isVowel(vocabulary, unit) ? 'vowel_del' : 'cons_del', unitIndex });
    }
    if (isConsonantLike(vocabulary, unit) && !isVowel(vocabulary, sequence[position + 1] ?? -1)) {
      edits.push(...vowelInsertionsAfter(vocabulary, position, unitIndex));
    }
  }
  return edits;
}

// The substitutions of one unit: consonants for a consonant, the other vowels for a vowel
function substitutionsOf(vocabulary: Vocabulary, unit: number, position: number, unitIndex: number): UnitEdit[] {
  if (isConsonantLike(vocabulary, unit)) {
    return vocabulary.consonantTargets
      .filter((token) => token !== unit)
      .map((token): UnitEdit => ({ kind: 'substitute', position, token, siteClass: 'cons_sub', unitIndex }));
  }
  if (isVowel(vocabulary, unit)) {
    return vocabulary.vowels
      .filter((token) => token !== unit)
      .map((token): UnitEdit => ({ kind: 'substitute', position, token, siteClass: vowelSubstitutionClass(vocabulary, unit, token), unitIndex }));
  }
  return [];
}

// A vowel swapped for the same vowel at the other length is a length class; any other swap is vowel_sub
function vowelSubstitutionClass(vocabulary: Vocabulary, expected: number, heard: number): SiteClass {
  if (vocabulary.lengthPartner[expected] !== heard) {
    return 'vowel_sub';
  }
  return isShortVowel(vocabulary, expected) ? 'short_to_long' : 'long_to_short';
}

// Each vowel inserted right after the consonant at `position`
function vowelInsertionsAfter(vocabulary: Vocabulary, position: number, unitIndex: number): UnitEdit[] {
  return vocabulary.vowels.map((token): UnitEdit => ({ kind: 'insert', position: position + 1, token, siteClass: 'vowel_ins', unitIndex }));
}
