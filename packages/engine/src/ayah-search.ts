// "Which ayah is this?" (PRODUCT_PLAN #3): finds the ayahs a short recitation most likely comes from, by comparing the
// units the model heard with the reference units of every ayah. Runs of three units shared with the recitation pick a
// few candidates quickly; a local alignment then scores each one, so a recitation that starts in the middle of an ayah,
// or runs on through the next ones (short ayahs), is still found. Heard and reference units are the same unit ids, word bars left out

export interface AyahUnits {
  key: string;
  units: readonly number[];
}

export interface AyahMatch {
  key: string;
  // How much of the recitation the ayah explains, from 0 (nothing) to 1 (every unit matched)
  score: number;
}

export interface AyahIndex {
  ayahs: readonly AyahUnits[];
  byGram: Map<string, number[]>;
}

// Fewer units than this (about two short words) is too little to tell ayahs apart
export const MIN_HEARD_UNITS = 8;
const GRAM = 3;
// How many ayahs (by shared runs) get the full alignment
const CANDIDATES = 40;
// Local alignment: a matching unit earns, a different, missing or extra unit costs
const MATCH = 2;
const MISMATCH = -1;
const GAP = -1;

// Indexes every ayah by the runs of three units it contains
export function buildAyahIndex(ayahs: readonly AyahUnits[]): AyahIndex {
  const byGram = new Map<string, number[]>();
  ayahs.forEach((ayah, ayahIndex) => {
    for (const gram of gramsOf(ayah.units)) {
      const list = byGram.get(gram);
      if (list === undefined) byGram.set(gram, [ayahIndex]);
      else list.push(ayahIndex);
    }
  });
  return { ayahs, byGram };
}

// The ayahs the recitation most likely starts in, best first (none when too little was heard)
export function findAyahs(index: AyahIndex, heard: readonly number[], limit = 5): AyahMatch[] {
  if (heard.length < MIN_HEARD_UNITS) return [];
  const candidates = rankByShared(index, heard).slice(0, CANDIDATES);
  const matches = candidates.map((ayahIndex) => {
    const ayah = index.ayahs[ayahIndex] as AyahUnits;
    return { key: ayah.key, score: localScore(heard, ayah.units, followingUnits(index.ayahs, ayahIndex, heard.length)) };
  });
  return matches.sort((first, second) => second.score - first.score).slice(0, limit);
}

// The ayahs sharing the most runs of three units with the recitation. A run found in an ayah also counts for the ayah
// before it, since the recitation may start there and run on
function rankByShared(index: AyahIndex, heard: readonly number[]): number[] {
  const shared = new Map<number, number>();
  for (const gram of gramsOf(heard)) {
    for (const ayahIndex of index.byGram.get(gram) ?? []) {
      shared.set(ayahIndex, (shared.get(ayahIndex) ?? 0) + 1);
      if (ayahIndex > 0) shared.set(ayahIndex - 1, (shared.get(ayahIndex - 1) ?? 0) + 1);
    }
  }
  return [...shared.entries()].sort((first, second) => second[1] - first[1]).map(([ayahIndex]) => ayahIndex);
}

// The units of the ayahs after one in its surah, enough to cover a recitation that runs on (half as long again as it)
function followingUnits(ayahs: readonly AyahUnits[], ayahIndex: number, heardLength: number): number[] {
  const surah = ayahs[ayahIndex]?.key.split(':')[0];
  const units: number[] = [];
  for (let next = ayahIndex + 1; units.length < heardLength * 1.5; next++) {
    const ayah = ayahs[next];
    if (ayah === undefined || ayah.key.split(':')[0] !== surah) break;
    units.push(...ayah.units);
  }
  return units;
}

// The distinct runs of three units in a sequence
function gramsOf(units: readonly number[]): Set<string> {
  const grams = new Set<string>();
  for (let start = 0; start + GRAM <= units.length; start++) grams.add(units.slice(start, start + GRAM).join(','));
  return grams;
}

// The best local alignment of the recitation with the ayah followed by the next ones, counting only alignments that
// start inside the ayah, as a share of a perfect match of everything heard
function localScore(heard: readonly number[], own: readonly number[], next: readonly number[]): number {
  const reference = [...own, ...next];
  let previousScores = new Array<number>(reference.length + 1).fill(0);
  let previousStarts = new Array<number>(reference.length + 1).fill(0);
  let best = 0;
  for (let row = 1; row <= heard.length; row++) {
    const scores = new Array<number>(reference.length + 1).fill(0);
    const starts = new Array<number>(reference.length + 1).fill(0);
    for (let column = 1; column <= reference.length; column++) {
      const cell = bestCell(heard[row - 1], reference[column - 1], column, previousScores, previousStarts, scores, starts);
      scores[column] = cell.score;
      starts[column] = cell.start;
      if (cell.score > best && cell.start < own.length) best = cell.score;
    }
    previousScores = scores;
    previousStarts = starts;
  }
  return best / (MATCH * heard.length);
}

// One cell of the alignment: the best of a diagonal step (match or substitution), a gap either way, or a fresh start,
// with the reference position its alignment started at
function bestCell(heardUnit: number | undefined, referenceUnit: number | undefined, column: number, previousScores: number[], previousStarts: number[], scores: number[], starts: number[]): { score: number; start: number } {
  const diagonal = (previousScores[column - 1] ?? 0) + (heardUnit === referenceUnit ? MATCH : MISMATCH);
  const up = (previousScores[column] ?? 0) + GAP;
  const left = (scores[column - 1] ?? 0) + GAP;
  const score = Math.max(0, diagonal, up, left);
  if (score === 0) return { score: 0, start: column };
  if (score === diagonal) return { score, start: (previousScores[column - 1] ?? 0) === 0 ? column - 1 : (previousStarts[column - 1] ?? 0) };
  if (score === up) return { score, start: previousStarts[column] ?? 0 };
  return { score, start: starts[column - 1] ?? 0 };
}
