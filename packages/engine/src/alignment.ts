// Semi-global alignment of the heard units against the expected units of the Tracker's window (ALIGNMENT_ENGINE §3.2).
// The path may start at any expected unit (the caller prices each start: free behind the cursor, a penalty per
// skipped word ahead of it) and stop anywhere (the rest of the window is not heard yet). Every heard unit must be
// accounted for: matched, substituted or inserted.
import { idsFromNames } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// One expected unit and the window word it belongs to. An optional unit (the hamzat al-waṣl glottal stop and vowel,
// said only when starting on the word) has a low delete cost
export interface ExpectedUnit {
  token: number;
  wordSlot: number;
  deleteCost?: number;
}

// One heard unit and how sure the model was of it
export interface HeardUnit {
  token: number;
  confidence: number;
}

export type StepKind = 'match' | 'substitute' | 'delete' | 'insert';

// One step of the best path: which expected and heard unit it pairs (−1 for the side that has none)
export interface AlignmentStep {
  kind: StepKind;
  expectedIndex: number;
  heardIndex: number;
  cost: number;
}

// The best path and its total cost. The path covers expected units [startIndex, endIndex)
export interface Alignment {
  cost: number;
  steps: AlignmentStep[];
  startIndex: number;
  endIndex: number;
}

const DELETE_COST = 1;
const CONFUSABLE_COST = 0.5;
const MIN_CONFIDENCE_WEIGHT = 0.3;

// Consonant pairs learners and the model confuse; swapping them costs half (§3.2). By token name
const CONFUSABLE_CONSONANTS = 'ص س|ض د|ط ت|ظ ذ|ظ ز|ذ ز|ث س|ق ك|ح ه|ع ء|ض ظ|ن ں|م ں';

// Prices substitutions and insertions for the alignment
export interface AlignmentCosts {
  substitute(expected: number, heard: HeardUnit): number;
  insert(heard: HeardUnit): number;
  // The same prices as a table for the hot loop of alignToWindow, which calls nothing per cell (#63: the phone's
  // JavaScript has no JIT to inline small functions): substitute(e, h) = pairPrice[e × classes + h.token] × insert(h)
  pairPrice: Float64Array;
  classes: number;
}

// The cost model of §3.2: substitution 1 and insertion 1 weighted by confidence, 0.5 within a confusable pair
// (the same vowel at two lengths, or a listed consonant pair), deletion 1
export function buildAlignmentCosts(vocabulary: Vocabulary): AlignmentCosts {
  // The price of each expected → heard pair before the confidence weight, looked up by id (a cell of the alignment
  // reads it, so no string keys here)
  const classes = vocabulary.names.length;
  const pairPrice = new Float64Array(classes * classes).fill(1);
  const markConfusable = (first: number, second: number): void => {
    pairPrice[first * classes + second] = CONFUSABLE_COST;
  };
  for (const pair of CONFUSABLE_CONSONANTS.split('|')) {
    const [first, second] = idsFromNames(vocabulary, pair);
    if (first === undefined || second === undefined) continue;
    markConfusable(first, second);
    markConfusable(second, first);
  }
  vocabulary.lengthPartner.forEach((partner, id) => {
    if (partner >= 0) markConfusable(id, partner);
  });
  const weight = (heard: HeardUnit): number => Math.max(MIN_CONFIDENCE_WEIGHT, Math.min(1, heard.confidence));
  return {
    substitute: (expected, heard) => (pairPrice[expected * classes + heard.token] ?? 1) * weight(heard),
    insert: (heard) => weight(heard),
    pairPrice,
    classes,
  };
}

// The band (§3.2): the table stops this many units after the last row a path can still afford to start from (or the
// heard units' total insertion cost, if larger), since reaching further rows needs that many deletions
const BAND_UNITS = 12;

// The cheapest path aligning all heard units to a stretch of the expected units.
// startCost(i) is the price of letting the path begin at expected unit i (i = expected.length: begins after all of them)
export function alignToWindow(expected: readonly ExpectedUnit[], heard: readonly HeardUnit[], costs: AlignmentCosts, startCost: (expectedIndex: number) => number): Alignment {
  const columns = heard.length + 1;
  const starts = Float64Array.from({ length: expected.length + 1 }, (_, row) => startCost(row));
  const rows = bandRows(starts, heard, costs);
  const table = new Float64Array(rows * columns);
  for (let row = 0; row < rows; row++) table[row * columns] = starts[row] ?? Infinity;
  fillTable(table, rows, columns, expected, heard, costs);
  const endRow = cheapestEndRow(table, rows, columns);
  const { steps, startRow } = traceSteps(table, endRow, columns, expected, heard, costs);
  return { cost: table[endRow * columns + columns - 1] ?? Infinity, steps, startIndex: startRow, endIndex: endRow };
}

// How many rows of the table can hold the best path. Leaving every heard unit unmatched from the cheapest start costs
// `allInserted`, so no path starting at a row priced above that can win; past the last start that is affordable, the
// path can only go on through deletions, so the table ends BAND_UNITS (or allInserted) rows after the heard units
function bandRows(starts: Float64Array, heard: readonly HeardUnit[], costs: AlignmentCosts): number {
  let cheapestStart = Infinity;
  for (const price of starts) cheapestStart = Math.min(cheapestStart, price);
  const allInserted = heard.reduce((sum, unit) => sum + costs.insert(unit), 0);
  let lastAffordable = 0;
  starts.forEach((price, row) => {
    if (price <= cheapestStart + allInserted) lastAffordable = row;
  });
  const reach = lastAffordable + heard.length + Math.max(BAND_UNITS, Math.ceil(allInserted));
  return Math.min(starts.length, reach + 1);
}

// Fills every cell with the cheapest way to reach it: from the diagonal (match or substitute), from above (delete) or the
// left (insert). The prices are read once per row and column, not looked up per cell
function fillTable(table: Float64Array, rows: number, columns: number, expected: readonly ExpectedUnit[], heard: readonly HeardUnit[], costs: AlignmentCosts): void {
  const insertCost = new Float64Array(columns);
  const heardToken = new Int32Array(columns);
  for (let column = 1; column < columns; column++) {
    const unit = heard[column - 1] as HeardUnit;
    insertCost[column] = costs.insert(unit);
    heardToken[column] = unit.token;
  }
  for (let column = 1; column < columns; column++) table[column] = (table[column - 1] ?? Infinity) + (insertCost[column] ?? 0);
  for (let row = 1; row < rows; row++) {
    const unit = expected[row - 1];
    const expectedToken = unit?.token ?? -1;
    const deleteCost = deleteCostOf(unit);
    const pairRow = expectedToken * costs.classes;
    const here = row * columns;
    const above = here - columns;
    for (let column = 1; column < columns; column++) {
      const token = heardToken[column] ?? -1;
      const insert = insertCost[column] ?? 0;
      const pairCost = expectedToken === token ? 0 : expectedToken < 0 ? insert : (costs.pairPrice[pairRow + token] ?? 1) * insert;
      let best = (table[here + column - 1] ?? Infinity) + insert;
      const diagonal = (table[above + column - 1] ?? Infinity) + pairCost;
      if (diagonal < best) best = diagonal;
      const up = (table[above + column] ?? Infinity) + deleteCost;
      table[here + column] = up < best ? up : best;
    }
  }
}

// What leaving an expected unit unheard costs: 1, or less for an optional unit
export function deleteCostOf(unit: ExpectedUnit | undefined): number {
  return unit?.deleteCost ?? DELETE_COST;
}

// The row where the path ends after the last heard unit: the cheapest, and the earliest on a tie (claim nothing unheard)
function cheapestEndRow(table: Float64Array, rows: number, columns: number): number {
  let bestRow = 0;
  for (let row = 1; row < rows; row++) {
    if ((table[row * columns + columns - 1] ?? Infinity) < (table[bestRow * columns + columns - 1] ?? Infinity) - 1e-9) bestRow = row;
  }
  return bestRow;
}

// Walks back from the end cell to the first heard unit, preferring diagonal steps on ties so units pair up where they
// can. The row reached there is where the path began (its start price already covers the units before it)
function traceSteps(table: Float64Array, endRow: number, columns: number, expected: readonly ExpectedUnit[], heard: readonly HeardUnit[], costs: AlignmentCosts): { steps: AlignmentStep[]; startRow: number } {
  const steps: AlignmentStep[] = [];
  let row = endRow;
  let column = columns - 1;
  while (column > 0) {
    const step = previousStep(table, row, column, columns, expected, heard, costs);
    steps.push(step);
    if (step.kind !== 'insert') row -= 1;
    if (step.kind !== 'delete') column -= 1;
  }
  return { steps: steps.reverse(), startRow: row };
}

// Which step led into a cell on the best path
function previousStep(table: Float64Array, row: number, column: number, columns: number, expected: readonly ExpectedUnit[], heard: readonly HeardUnit[], costs: AlignmentCosts): AlignmentStep {
  const here = table[row * columns + column] ?? Infinity;
  const heardUnit = heard[column - 1] as HeardUnit;
  if (row > 0) {
    const expectedToken = expected[row - 1]?.token ?? -1;
    const pairCost = expectedToken === heardUnit.token ? 0 : costs.substitute(expectedToken, heardUnit);
    if (Math.abs((table[(row - 1) * columns + column - 1] ?? Infinity) + pairCost - here) < 1e-9) {
      return { kind: pairCost === 0 ? 'match' : 'substitute', expectedIndex: row - 1, heardIndex: column - 1, cost: pairCost };
    }
  }
  const insertCost = costs.insert(heardUnit);
  if (Math.abs((table[row * columns + column - 1] ?? Infinity) + insertCost - here) < 1e-9) {
    return { kind: 'insert', expectedIndex: -1, heardIndex: column - 1, cost: insertCost };
  }
  return { kind: 'delete', expectedIndex: row - 1, heardIndex: -1, cost: deleteCostOf(expected[row - 1]) };
}
