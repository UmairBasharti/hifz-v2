// The Quran-wide look-alike words (ALIGNMENT_ENGINE §5.4, #52): stems of Quran words that are the same but for two
// consonants swapped (تَعْمَلُونَ ↔ تَعْلَمُونَ), built from the model's reference units by build-lookalikes and carried in
// the app (lookalikes.json, 16 KB). The engine tests each scored word against them as well as against nearby words.
// The stems are the model's unit ids, so they are used only when the model on the phone names its units the same way
// (a newer model with another vocabulary falls back to the nearby check until the app is rebuilt)
import { wordStem } from '@hifzai/engine';
import type { Vocabulary } from '@hifzai/engine';
import lookalikeData from '../../assets/generated/lookalikes.json';

type LookalikeData = { tokenNames: string[]; stems: Record<string, number[][]> };

const data = lookalikeData as LookalikeData;

// The look-alike stems of a word's units, for the engine's reference lookup; undefined when the model's units differ
// from the ones the list was built with
export function lookalikeStemsFor(vocabulary: Vocabulary): ((units: readonly number[]) => readonly number[][] | undefined) | undefined {
  if (!sameNames(data.tokenNames, vocabulary.names)) {
    console.warn('The model names its units differently from the look-alike list; only nearby look-alikes are checked');
    return undefined;
  }
  return (units) => data.stems[wordStem(vocabulary, units).join(',')];
}

// True when two lists of unit names are the same, in the same order
function sameNames(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((name, index) => name === second[index]);
}
