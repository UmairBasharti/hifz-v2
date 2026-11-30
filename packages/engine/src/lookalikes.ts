// Look-alike words (ALIGNMENT_ENGINE §5.4): other Quran words a learner may say instead of the expected one. A swap
// such as تَعْمَلُونَ ↔ تَعْلَمُونَ changes two units, so no single-unit edit of the Scorer explains it; each scored word is
// also tested against its look-alikes by whole-word replacement.
import { isVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// Shorter stems are left out: two units away from a 3-unit stem is a different word altogether, which the Tracker and
// the single-unit edits already handle (و a ل ↔ ل a و). An engine constant
export const LOOKALIKE_MIN_STEM_UNITS = 4;
// Nearby words this many units away from the expected stem are look-alikes (similar ayahs side by side)
const NEARBY_STEM_DISTANCE = 2;

// A word's stem: its units without a final vowel, so its waṣl, waqf and joined forms share one stem
export function wordStem(vocabulary: Vocabulary, units: readonly number[]): number[] {
  const last = units[units.length - 1];
  return last !== undefined && isVowel(vocabulary, last) ? units.slice(0, -1) : [...units];
}

// True when two stems are exactly NEARBY_STEM_DISTANCE units apart (substitutions, insertions or deletions)
export function nearbyLookalike(first: readonly number[], second: readonly number[]): boolean {
  if (first.length < LOOKALIKE_MIN_STEM_UNITS || second.length < LOOKALIKE_MIN_STEM_UNITS) return false;
  if (Math.abs(first.length - second.length) > NEARBY_STEM_DISTANCE) return false;
  return editDistance(first, second) === NEARBY_STEM_DISTANCE;
}

// The Levenshtein distance between two unit sequences
function editDistance(first: readonly number[], second: readonly number[]): number {
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row++) {
    const current = [row];
    for (let column = 1; column <= second.length; column++) {
      const substitution = (previous[column - 1] ?? 0) + (first[row - 1] === second[column - 1] ? 0 : 1);
      current.push(Math.min((previous[column] ?? 0) + 1, (current[column - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return previous[second.length] ?? 0;
}

// A look-alike stem said with the scored form's own ending (its final vowel, if it has one)
export function withOwnEnding(vocabulary: Vocabulary, stem: readonly number[], form: readonly number[]): number[] {
  const last = form[form.length - 1];
  return last !== undefined && isVowel(vocabulary, last) ? [...stem, last] : [...stem];
}
