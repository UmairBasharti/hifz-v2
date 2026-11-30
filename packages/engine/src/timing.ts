// How long each expected unit was held, from timing_log_probs. The recognition head spikes for a moment (decoded
// tokens are 40–80 ms whether the vowel is short or long), while the timing head holds a sound for as long as it lasts,
// so Pace and madd counts read spans from a Viterbi forced alignment on the timing head (calibration madd.ratio).
import type { CtcFrames } from './ctc.ts';

// The frames (inclusive, relative to the aligned range) during which one unit's label state was occupied
export interface UnitSpan {
  firstFrame: number;
  lastFrame: number;
}

const FROM_SAME = 0;
const FROM_PREVIOUS = 1;
const FROM_SKIP = 2;

// The frames one unit's state holds in the word-chain alignment: [start, end), end exclusive
export interface ChainSpan {
  start: number;
  end: number;
}

// The alignment madd and qalqalah are read from, exactly as Quran Lab's engine guide gives it (step 10, MASTER_PLAN
// #70): the states are a blank, the units of the first word, a blank, the units of the next word and so on, ending
// with a blank (no blank inside a word, so a unit holds the frames until the next unit starts). The best path starts in
// the first blank or the first unit and ends in the last blank or the last unit; at each frame it stays, moves to the
// next state, or jumps over a blank to the unit after it. On a tie staying comes before moving and moving before
// jumping, and of the two ends the last blank wins. One span per unit of the path, or null if no path fits
export function wordChainSpans(frames: CtcFrames, path: readonly number[], pathWords: readonly number[]): ChainSpan[] | null {
  const chain = chainStates(frames.blank, path, pathWords);
  const states = chain.tokens.length;
  if (frames.frames === 0 || path.length === 0) return null;
  const scores = new Float64Array(frames.frames * states).fill(-Infinity);
  const moves = new Uint8Array(frames.frames * states);
  fillChainViterbi(frames, chain, scores, moves);
  const lastRow = (frames.frames - 1) * states;
  const endBlank = scores[lastRow + states - 1] ?? -Infinity;
  const endUnit = scores[lastRow + states - 2] ?? -Infinity;
  if (endBlank === -Infinity && endUnit === -Infinity) return null;
  const statePath = tracePath(moves, frames.frames, states, endBlank >= endUnit ? states - 1 : states - 2);
  const spans: ChainSpan[] = path.map(() => ({ start: -1, end: -1 }));
  statePath.forEach((state, frame) => {
    const span = spans[chain.unitOf[state] ?? -1];
    if (span === undefined) return;
    if (span.start < 0) span.start = frame;
    span.end = frame + 1;
  });
  return spans;
}

// The chain's states: each one's token, and the path unit it stands for (−1 for a blank)
function chainStates(blank: number, path: readonly number[], pathWords: readonly number[]): { tokens: number[]; unitOf: number[] } {
  const tokens = [blank];
  const unitOf = [-1];
  path.forEach((unit, index) => {
    if (index > 0 && pathWords[index] !== pathWords[index - 1]) {
      tokens.push(blank);
      unitOf.push(-1);
    }
    tokens.push(unit);
    unitOf.push(index);
  });
  tokens.push(blank);
  unitOf.push(-1);
  return { tokens, unitOf };
}

// Max-product pass over the chain, remembering which move led to each cell (stay, move or jump over a blank)
function fillChainViterbi(frames: CtcFrames, chain: { tokens: number[]; unitOf: number[] }, scores: Float64Array, moves: Uint8Array): void {
  const states = chain.tokens.length;
  const emission = (frame: number, state: number): number => frames.logProbs[frame * frames.classes + (chain.tokens[state] ?? -1)] ?? -Infinity;
  scores[0] = emission(0, 0);
  scores[1] = emission(0, 1);
  for (let frame = 1; frame < frames.frames; frame++) {
    const row = frame * states;
    const previous = row - states;
    for (let state = 0; state < states; state++) {
      let best = scores[previous + state] ?? -Infinity;
      let move = FROM_SAME;
      const fromPrevious = state >= 1 ? (scores[previous + state - 1] ?? -Infinity) : -Infinity;
      if (fromPrevious > best) {
        best = fromPrevious;
        move = FROM_PREVIOUS;
      }
      const overBlank = state >= 2 && (chain.unitOf[state] ?? -1) >= 0 && (chain.unitOf[state - 1] ?? 0) < 0;
      const fromSkip = overBlank ? (scores[previous + state - 2] ?? -Infinity) : -Infinity;
      if (fromSkip > best) {
        best = fromSkip;
        move = FROM_SKIP;
      }
      scores[row + state] = best + emission(frame, state);
      moves[row + state] = move;
    }
  }
}

// The best single path of the label sequence through the frames, as one span per label, or null if none fits
export function forcedAlignSpans(frames: CtcFrames, labels: readonly number[]): UnitSpan[] | null {
  const states = 2 * labels.length + 1;
  if (frames.frames === 0 || labels.length === 0) return null;
  const scores = new Float64Array(frames.frames * states).fill(-Infinity);
  const moves = new Uint8Array(frames.frames * states);
  fillViterbi(frames, labels, states, scores, moves);
  const lastRow = (frames.frames - 1) * states;
  const endBlank = scores[lastRow + states - 1] ?? -Infinity;
  const endLabel = scores[lastRow + states - 2] ?? -Infinity;
  if (endBlank === -Infinity && endLabel === -Infinity) return null;
  const path = tracePath(moves, frames.frames, states, endBlank >= endLabel ? states - 1 : states - 2);
  return spansFromPath(path, labels.length);
}

// The token of extended state s: blanks at even states, label k at 2k + 1
function stateToken(labels: readonly number[], blank: number, state: number): number {
  return state % 2 === 0 ? blank : (labels[(state - 1) / 2] ?? -1);
}

// Max-product version of the CTC forward pass, remembering which move led to each cell
function fillViterbi(frames: CtcFrames, labels: readonly number[], states: number, scores: Float64Array, moves: Uint8Array): void {
  const emission = (frame: number, state: number): number => frames.logProbs[frame * frames.classes + stateToken(labels, frames.blank, state)] ?? -Infinity;
  scores[0] = emission(0, 0);
  scores[1] = emission(0, 1);
  for (let frame = 1; frame < frames.frames; frame++) {
    const row = frame * states;
    const previous = row - states;
    for (let state = 0; state < states; state++) {
      let best = scores[previous + state] ?? -Infinity;
      let move = FROM_SAME;
      const fromPrevious = state >= 1 ? (scores[previous + state - 1] ?? -Infinity) : -Infinity;
      if (fromPrevious > best) {
        best = fromPrevious;
        move = FROM_PREVIOUS;
      }
      const skipAllowed = state >= 2 && state % 2 === 1 && stateToken(labels, frames.blank, state) !== stateToken(labels, frames.blank, state - 2);
      const fromSkip = skipAllowed ? (scores[previous + state - 2] ?? -Infinity) : -Infinity;
      if (fromSkip > best) {
        best = fromSkip;
        move = FROM_SKIP;
      }
      scores[row + state] = best + emission(frame, state);
      moves[row + state] = move;
    }
  }
}

// The state at every frame, walking the remembered moves back from the end
function tracePath(moves: Uint8Array, frameCount: number, states: number, endState: number): number[] {
  const path = new Array<number>(frameCount);
  let state = endState;
  for (let frame = frameCount - 1; frame >= 0; frame--) {
    path[frame] = state;
    const move = moves[frame * states + state] ?? FROM_SAME;
    if (move === FROM_PREVIOUS) state -= 1;
    if (move === FROM_SKIP) state -= 2;
  }
  return path;
}

// The first and last frame each label state was occupied
function spansFromPath(path: number[], labelCount: number): UnitSpan[] {
  const spans: UnitSpan[] = Array.from({ length: labelCount }, () => ({ firstFrame: -1, lastFrame: -1 }));
  path.forEach((state, frame) => {
    if (state % 2 === 0) return;
    const span = spans[(state - 1) / 2];
    if (span === undefined) return;
    if (span.firstFrame < 0) span.firstFrame = frame;
    span.lastFrame = frame;
  });
  return spans;
}
