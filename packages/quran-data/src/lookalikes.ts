// Look-alike words (ALIGNMENT_ENGINE §5.4): Quran word stems that are the same but for two consonants swapped
// (تَعْمَلُونَ ↔ تَعْلَمُونَ). A learner who swaps them changes two units, which no single-unit edit of the Scorer explains,
// so the engine tests each scored word against its look-alikes. Generated from our own text's reference units, per model.
import type { ReferenceModelData, ReferenceTableData } from './types.ts';

// The look-alike stems of every stem that has one, keyed by the stem's unit ids joined with commas
export interface LookalikeTable {
  model: ReferenceModelData;
  rule: string;
  stems: Record<string, number[][]>;
}

const VOWEL_NAMES = ['a', 'i', 'u', 'aa', 'ii', 'uu'];
const NOT_CONSONANTS = ['<blk>', '|', '<foreign>', ...VOWEL_NAMES];
export const LOOKALIKE_RULE = 'same stem but for two consonants swapped';

// lookalikes-4.0.0-b6ae4d8b-66fe6eb8.json: one generated file per model build and vocabulary, like the reference table
export function lookalikeFileName(model: ReferenceModelData): string {
  return `lookalikes-${model.version}-${model.build.slice(0, 8)}-${model.tokensSha256.slice(0, 8)}.json`;
}

// A word's stem: its units without a final vowel, so a word's waṣl and pausal forms share one stem
export function wordStem(units: readonly number[], vowelIds: ReadonlySet<number>): number[] {
  const last = units[units.length - 1];
  return last !== undefined && vowelIds.has(last) ? units.slice(0, -1) : [...units];
}

// Every pair of distinct stems in the reference that differ only by two consonants trading places
export function buildLookalikeTable(reference: ReferenceTableData): LookalikeTable {
  const names = reference.tokenNames;
  const vowelIds = new Set(VOWEL_NAMES.map((name) => names.indexOf(name)).filter((id) => id >= 0));
  const consonant = (id: number): boolean => !NOT_CONSONANTS.includes(names[id] ?? '');
  const stems = new Map<string, number[]>();
  for (const ayah of Object.values(reference.ayahs)) {
    for (const word of ayah.words) {
      const stem = wordStem(word.units, vowelIds);
      stems.set(stem.join(','), stem);
    }
  }
  const table: Record<string, number[][]> = {};
  for (const [key, stem] of stems) {
    const swaps = consonantSwaps(stem, consonant).filter((swap) => stems.has(swap.join(',')));
    if (swaps.length > 0) table[key] = swaps;
  }
  return { model: reference.model, rule: LOOKALIKE_RULE, stems: table };
}

// The stem with each pair of different consonants swapped
function consonantSwaps(stem: readonly number[], consonant: (id: number) => boolean): number[][] {
  const swaps: number[][] = [];
  for (let first = 0; first < stem.length; first++) {
    for (let second = first + 1; second < stem.length; second++) {
      const a = stem[first] ?? -1;
      const b = stem[second] ?? -1;
      if (a === b || !consonant(a) || !consonant(b)) continue;
      swaps.push(stem.map((unit, index) => (index === first ? b : index === second ? a : unit)));
    }
  }
  return swaps;
}
