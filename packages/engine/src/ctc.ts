// CTC likelihoods over a model head, the evidence behind every letter and vowel verdict (ALIGNMENT_ENGINE §5).
// The calibration's thresholds are on "log P(best single-unit alternative) − log P(expected sequence) by a full-sequence
// CTC forward on the take's heads", so this computes exactly that. One forward (α) and one backward (β) pass over the
// expected sequence make every single-unit edit cost O(T) instead of a fresh O(T·U) pass each.

// A head as the SDK gives it: frames × classes log-probabilities, row major
export interface CtcHead {
  frameMs: number;
  frames: number;
  classes: number;
  values: Float32Array;
}

// A frame range of a CTC head, ready for the passes: log-probs in float64, word bar merged into blank
export interface CtcFrames {
  frames: number;
  classes: number;
  blank: number;
  logProbs: Float64Array;
}

// The forward and backward tables of one expected label sequence over one frame range
export interface CtcTables {
  labels: readonly number[];
  states: number;
  alpha: Float64Array;
  beta: Float64Array;
  logP: number;
}

const NO_LABEL = -1;

// log(e^a + e^b) without overflow
export function logAdd(first: number, second: number): number {
  if (first === -Infinity) return second;
  if (second === -Infinity) return first;
  const larger = Math.max(first, second);
  return larger + Math.log1p(Math.exp(-Math.abs(first - second)));
}

// Copies frames [firstFrame, endFrame) of a head and merges the word bar into blank (logaddexp, then −∞), as the
// calibration's inter1_prep says. The model emits no word bars in connected recitation, so the expected sequences
// here carry none, and a word bar frame counts as a blank for every hypothesis alike
export function prepareCtcFrames(head: CtcHead, firstFrame: number, endFrame: number, blank: number, wordBar: number): CtcFrames {
  const start = Math.max(0, firstFrame);
  const end = Math.min(head.frames, endFrame);
  const frames = Math.max(0, end - start);
  const classes = head.classes;
  const logProbs = new Float64Array(frames * classes);
  for (let frame = 0; frame < frames; frame++) {
    const source = (start + frame) * classes;
    const target = frame * classes;
    for (let token = 0; token < classes; token++) {
      logProbs[target + token] = head.values[source + token] ?? -Infinity;
    }
    logProbs[target + blank] = logAdd(logProbs[target + blank] ?? -Infinity, logProbs[target + wordBar] ?? -Infinity);
    logProbs[target + wordBar] = -Infinity;
  }
  return { frames, classes, blank, logProbs };
}

// The log-probability of one token at one frame
function emission(frames: CtcFrames, frame: number, token: number): number {
  return frames.logProbs[frame * frames.classes + token] ?? -Infinity;
}

// The token of extended state s (blanks at even states, label k at state 2k + 1)
function stateToken(labels: readonly number[], blank: number, state: number): number {
  return state % 2 === 0 ? blank : (labels[(state - 1) / 2] ?? NO_LABEL);
}

// True when the CTC topology lets a path skip the blank between state s − 2 and state s
function canSkipInto(labels: readonly number[], blank: number, state: number): boolean {
  if (state < 2 || state % 2 === 0) return false;
  return stateToken(labels, blank, state) !== stateToken(labels, blank, state - 2);
}

// Each state's token and whether a path may skip into it, worked out once per sequence. The passes below read these
// and add log-probabilities inline (the same sums as logAdd), because the phone's JavaScript has no JIT to inline small
// functions, and a call per cell was most of the scoring time there (#63)
function stateTables(labels: readonly number[], blank: number, states: number): { tokens: Int32Array; skip: Uint8Array } {
  const tokens = new Int32Array(states);
  const skip = new Uint8Array(states);
  for (let state = 0; state < states; state++) {
    tokens[state] = stateToken(labels, blank, state);
    skip[state] = canSkipInto(labels, blank, state) ? 1 : 0;
  }
  return { tokens, skip };
}

// log(e^a + e^b) for the hot loops: logAdd's arithmetic, kept next to them so each sum is plain code
function logSum(first: number, second: number): number {
  if (first === -Infinity) return second;
  if (second === -Infinity) return first;
  return first > second ? first + Math.log1p(Math.exp(second - first)) : second + Math.log1p(Math.exp(first - second));
}

// Runs the forward and backward passes of an expected label sequence over the frames
export function computeCtcTables(frames: CtcFrames, labels: readonly number[]): CtcTables {
  const states = 2 * labels.length + 1;
  const alpha = new Float64Array(frames.frames * states).fill(-Infinity);
  const beta = new Float64Array(frames.frames * states).fill(-Infinity);
  if (frames.frames === 0) {
    return { labels, states, alpha, beta, logP: -Infinity };
  }
  fillAlpha(frames, labels, states, alpha);
  fillBeta(frames, labels, states, beta);
  const last = (frames.frames - 1) * states;
  const logP = states === 1 ? (alpha[last] ?? -Infinity) : logAdd(alpha[last + states - 1] ?? -Infinity, alpha[last + states - 2] ?? -Infinity);
  return { labels, states, alpha, beta, logP };
}

// α[t][s]: every path over frames 0…t that ends in state s
function fillAlpha(frames: CtcFrames, labels: readonly number[], states: number, alpha: Float64Array): void {
  alpha[0] = emission(frames, 0, frames.blank);
  if (states > 1) alpha[1] = emission(frames, 0, labels[0] ?? NO_LABEL);
  const { tokens, skip } = stateTables(labels, frames.blank, states);
  const { logProbs, classes } = frames;
  for (let frame = 1; frame < frames.frames; frame++) {
    const row = frame * states;
    const previous = row - states;
    const emissionRow = frame * classes;
    for (let state = 0; state < states; state++) {
      let incoming = alpha[previous + state] ?? -Infinity;
      if (state >= 1) {
        const other = alpha[previous + state - 1] ?? -Infinity;
        if (incoming === -Infinity) incoming = other;
        else if (other !== -Infinity) incoming = incoming > other ? incoming + Math.log1p(Math.exp(other - incoming)) : other + Math.log1p(Math.exp(incoming - other));
      }
      if (skip[state] === 1) {
        const other = alpha[previous + state - 2] ?? -Infinity;
        if (incoming === -Infinity) incoming = other;
        else if (other !== -Infinity) incoming = incoming > other ? incoming + Math.log1p(Math.exp(other - incoming)) : other + Math.log1p(Math.exp(incoming - other));
      }
      const token = tokens[state] ?? NO_LABEL;
      alpha[row + state] = incoming + (token < 0 ? -Infinity : (logProbs[emissionRow + token] ?? -Infinity));
    }
  }
}

// β[t][s]: every path over frames t…T−1 that starts in state s at t (the emission at t included)
function fillBeta(frames: CtcFrames, labels: readonly number[], states: number, beta: Float64Array): void {
  const lastFrame = frames.frames - 1;
  const lastRow = lastFrame * states;
  beta[lastRow + states - 1] = emission(frames, lastFrame, frames.blank);
  if (states > 1) beta[lastRow + states - 2] = emission(frames, lastFrame, labels[labels.length - 1] ?? NO_LABEL);
  const { tokens, skip } = stateTables(labels, frames.blank, states);
  const { logProbs, classes } = frames;
  for (let frame = lastFrame - 1; frame >= 0; frame--) {
    const row = frame * states;
    const next = row + states;
    const emissionRow = frame * classes;
    for (let state = 0; state < states; state++) {
      let outgoing = beta[next + state] ?? -Infinity;
      if (state + 1 < states) {
        const other = beta[next + state + 1] ?? -Infinity;
        if (outgoing === -Infinity) outgoing = other;
        else if (other !== -Infinity) outgoing = outgoing > other ? outgoing + Math.log1p(Math.exp(other - outgoing)) : other + Math.log1p(Math.exp(outgoing - other));
      }
      if (state + 2 < states && skip[state + 2] === 1) {
        const other = beta[next + state + 2] ?? -Infinity;
        if (outgoing === -Infinity) outgoing = other;
        else if (other !== -Infinity) outgoing = outgoing > other ? outgoing + Math.log1p(Math.exp(other - outgoing)) : other + Math.log1p(Math.exp(outgoing - other));
      }
      const token = tokens[state] ?? NO_LABEL;
      beta[row + state] = outgoing + (token < 0 ? -Infinity : (logProbs[emissionRow + token] ?? -Infinity));
    }
  }
}


// A range of frames (inclusive) that an edit's paths are summed over; the whole range when none is given
export interface FrameWindow {
  firstFrame: number;
  lastFrame: number;
}

// log P of the sequence with labels [start, end) replaced by newLabels, from the tables of the unchanged sequence.
// One exact routine for every edit: a substitution replaces one label, a deletion replaces one with none, an insertion
// replaces none with one, and a word's stopping form or a look-alike word replaces a whole word. The old α before the
// stretch and the old β after it are unchanged by the edit, so only the new labels need a forward pass, joined to β.
// With a window, the new labels are only placed inside it (ALIGNMENT_ENGINE §5.1, word windows)
export function replacementLogP(frames: CtcFrames, tables: CtcTables, start: number, end: number, newLabels: readonly number[], window?: FrameWindow): number {
  if (frames.frames === 0) return -Infinity;
  const labels = tables.labels;
  const lastFrame = frames.frames - 1;
  const firstFrame = start === 0 ? 0 : Math.max(0, window?.firstFrame ?? 0);
  const endFrame = end === labels.length ? lastFrame : Math.min(lastFrame, window?.lastFrame ?? lastFrame);
  if (newLabels.length === 0) return withoutStretch(frames, tables, start, end, firstFrame, endFrame);
  if (newLabels.length === 1) return withOneLabel(frames, tables, start, end, newLabels[0] ?? NO_LABEL, firstFrame, endFrame);
  const stretch = new NewStretch(frames, tables, start, newLabels);
  const exitLabel = labels[end] ?? NO_LABEL;
  let total = -Infinity;
  for (let frame = firstFrame; frame <= endFrame; frame++) {
    stretch.advance(frame);
    if (end === labels.length || frame === lastFrame) continue;
    const leaving = stretch.leavingInto(exitLabel);
    total = logAdd(total, leaving + (tables.beta[(frame + 1) * tables.states + 2 * end + 1] ?? -Infinity));
  }
  if (end < labels.length) return total;
  return stretch.endScore();
}

// The forward pass over a stretch of new labels (each followed by its blank) that replaces labels [start, end) of the
// old sequence: entered from the old α of the label and blank before the stretch, one frame at a time
class NewStretch {
  private readonly frames: CtcFrames;
  private readonly tables: CtcTables;
  private readonly start: number;
  private readonly newLabels: readonly number[];
  // For each new label j: its label state at 2j and its blank at 2j + 1, at this frame and at the one before
  private current: Float64Array;
  private previous: Float64Array;

  // Starts with no path inside the stretch
  constructor(frames: CtcFrames, tables: CtcTables, start: number, newLabels: readonly number[]) {
    this.frames = frames;
    this.tables = tables;
    this.start = start;
    this.newLabels = newLabels;
    this.current = new Float64Array(2 * newLabels.length).fill(-Infinity);
    this.previous = new Float64Array(2 * newLabels.length).fill(-Infinity);
  }

  // Moves every path inside the stretch on to this frame
  advance(frame: number): void {
    const swap = this.previous;
    this.previous = this.current;
    this.current = swap;
    const blankEmission = emission(this.frames, frame, this.frames.blank);
    for (let index = 0; index < this.newLabels.length; index++) {
      const token = this.newLabels[index] ?? NO_LABEL;
      const intoLabel = logAdd(this.previous[2 * index] ?? -Infinity, this.entryInto(index, frame));
      this.current[2 * index] = intoLabel + emission(this.frames, frame, token);
      this.current[2 * index + 1] = logAdd(this.previous[2 * index + 1] ?? -Infinity, this.previous[2 * index] ?? -Infinity) + blankEmission;
    }
  }

  // The paths entering new label `index` at this frame: from the old states before the stretch for the first new
  // label (or the very start of the sequence at frame 0), from the new label and blank before it otherwise
  private entryInto(index: number, frame: number): number {
    const token = this.newLabels[index] ?? NO_LABEL;
    if (index > 0) {
      const fromBlank = this.previous[2 * index - 1] ?? -Infinity;
      return token === this.newLabels[index - 1] ? fromBlank : logAdd(fromBlank, this.previous[2 * index - 2] ?? -Infinity);
    }
    if (frame === 0) return this.start === 0 ? 0 : -Infinity;
    const row = (frame - 1) * this.tables.states;
    const fromBlank = this.tables.alpha[row + 2 * this.start] ?? -Infinity;
    const labelBefore = this.tables.labels[this.start - 1] ?? NO_LABEL;
    if (this.start === 0 || labelBefore === token) return fromBlank;
    return logAdd(fromBlank, this.tables.alpha[row + 2 * this.start - 1] ?? -Infinity);
  }

  // The paths at this frame that may step into the old label after the stretch at the next frame: from the last
  // blank, and from the last new label when it differs from that old label
  leavingInto(exitLabel: number): number {
    const count = this.newLabels.length;
    const blankScore = this.current[2 * count - 1] ?? -Infinity;
    if (this.newLabels[count - 1] === exitLabel) return blankScore;
    return logAdd(blankScore, this.current[2 * count - 2] ?? -Infinity);
  }

  // log P of every path that ends the sequence in the stretch at the last frame (when the stretch ends the sequence)
  endScore(): number {
    const count = this.newLabels.length;
    return logAdd(this.current[2 * count - 1] ?? -Infinity, this.current[2 * count - 2] ?? -Infinity);
  }
}

// replacementLogP for an empty stretch (a deletion): the old α before the stretch joined straight to the old β after it
function withoutStretch(frames: CtcFrames, tables: CtcTables, start: number, end: number, firstFrame: number, endFrame: number): number {
  const { alpha, beta, states, labels } = tables;
  const lastFrame = frames.frames - 1;
  const labelBefore = start === 0 ? NO_LABEL : (labels[start - 1] ?? NO_LABEL);
  if (end === labels.length) {
    const blankScore = alpha[lastFrame * states + 2 * start] ?? -Infinity;
    return start === 0 ? blankScore : logAdd(blankScore, alpha[lastFrame * states + 2 * start - 1] ?? -Infinity);
  }
  const exitState = 2 * end + 1;
  const skipFromLabel = start > 0 && labelBefore !== labels[end];
  // With nothing before the old label after the stretch, a path may also begin on that label at frame 0
  let total = start === 0 ? (beta[exitState] ?? -Infinity) : -Infinity;
  for (let frame = firstFrame; frame <= Math.min(endFrame, lastFrame - 1); frame++) {
    const row = frame * states;
    let leaving = alpha[row + 2 * start] ?? -Infinity;
    if (skipFromLabel) leaving = logAdd(leaving, alpha[row + 2 * start - 1] ?? -Infinity);
    total = logAdd(total, leaving + (beta[row + states + exitState] ?? -Infinity));
  }
  return total;
}

// replacementLogP for a stretch of one new label (a substitution or an insertion, every edit the Scorer tests): the
// label and its blank kept in two numbers, with no allocation, since the Scorer runs this thousands of times per piece
function withOneLabel(frames: CtcFrames, tables: CtcTables, start: number, end: number, token: number, firstFrame: number, endFrame: number): number {
  const { alpha, beta, states, labels } = tables;
  const { logProbs, classes, blank } = frames;
  const lastFrame = frames.frames - 1;
  const entryLabelState = start > 0 && labels[start - 1] !== token ? 2 * start - 1 : -1;
  const exitState = 2 * end + 1;
  const exitBySkip = token !== labels[end];
  let labelScore = -Infinity;
  let blankScore = -Infinity;
  let total = -Infinity;
  for (let frame = firstFrame; frame <= endFrame; frame++) {
    let intoLabel = start === 0 && frame === 0 ? 0 : -Infinity;
    if (frame > 0) {
      const row = (frame - 1) * states;
      intoLabel = logAdd(labelScore, alpha[row + 2 * start] ?? -Infinity);
      if (entryLabelState >= 0) intoLabel = logAdd(intoLabel, alpha[row + entryLabelState] ?? -Infinity);
    }
    const intoBlank = frame === 0 ? -Infinity : logAdd(blankScore, labelScore);
    labelScore = intoLabel + (logProbs[frame * classes + token] ?? -Infinity);
    blankScore = intoBlank + (logProbs[frame * classes + blank] ?? -Infinity);
    if (end === labels.length || frame === lastFrame) continue;
    const leaving = exitBySkip ? logAdd(blankScore, labelScore) : blankScore;
    total = logAdd(total, leaving + (beta[(frame + 1) * states + exitState] ?? -Infinity));
  }
  return end === labels.length ? logAdd(labelScore, blankScore) : total;
}

// log P of the sequence with label k replaced by token x
export function substitutionLogP(frames: CtcFrames, tables: CtcTables, k: number, token: number, window?: FrameWindow): number {
  return replacementLogP(frames, tables, k, k + 1, [token], window);
}

// log P of the sequence with token x inserted before label k (k = labels.length inserts at the end)
export function insertionLogP(frames: CtcFrames, tables: CtcTables, k: number, token: number, window?: FrameWindow): number {
  return replacementLogP(frames, tables, k, k, [token], window);
}

// log P of the sequence with label k removed
export function deletionLogP(frames: CtcFrames, tables: CtcTables, k: number, window?: FrameWindow): number {
  return replacementLogP(frames, tables, k, k + 1, [], window);
}

// log P of a whole label sequence: the forward pass alone, two rows at a time (no backward table), for choosing
// between forms and for the Tracker's checks against the heads
export function sequenceLogP(frames: CtcFrames, labels: readonly number[]): number {
  const states = 2 * labels.length + 1;
  if (frames.frames === 0) return -Infinity;
  let previous = new Float64Array(states).fill(-Infinity);
  let current = new Float64Array(states).fill(-Infinity);
  previous[0] = emission(frames, 0, frames.blank);
  if (states > 1) previous[1] = emission(frames, 0, labels[0] ?? NO_LABEL);
  const { tokens, skip } = stateTables(labels, frames.blank, states);
  const { logProbs, classes } = frames;
  for (let frame = 1; frame < frames.frames; frame++) {
    const emissionRow = frame * classes;
    for (let state = 0; state < states; state++) {
      let incoming = previous[state] ?? -Infinity;
      if (state >= 1) incoming = logSum(incoming, previous[state - 1] ?? -Infinity);
      if (skip[state] === 1) incoming = logSum(incoming, previous[state - 2] ?? -Infinity);
      const token = tokens[state] ?? NO_LABEL;
      current[state] = incoming + (token < 0 ? -Infinity : (logProbs[emissionRow + token] ?? -Infinity));
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  if (states === 1) return previous[0] ?? -Infinity;
  return logAdd(previous[states - 1] ?? -Infinity, previous[states - 2] ?? -Infinity);
}

// For every state, the first and last frame where its share of all paths (posterior occupancy) is within `margin`
// nats of the whole sequence's likelihood; −1 for a state that never comes that close
export function occupiedFrames(frames: CtcFrames, tables: CtcTables, margin: number): { first: Int32Array; last: Int32Array } {
  const first = new Int32Array(tables.states).fill(-1);
  const last = new Int32Array(tables.states).fill(-1);
  const floor = tables.logP - margin;
  const { tokens } = stateTables(tables.labels, frames.blank, tables.states);
  for (let frame = 0; frame < frames.frames; frame++) {
    const row = frame * tables.states;
    const emissionRow = frame * frames.classes;
    for (let state = 0; state < tables.states; state++) {
      const token = tokens[state] ?? NO_LABEL;
      const emitted = token < 0 ? -Infinity : (frames.logProbs[emissionRow + token] ?? -Infinity);
      const share = (tables.alpha[row + state] ?? -Infinity) + (tables.beta[row + state] ?? -Infinity) - emitted;
      if (share < floor) continue;
      if ((first[state] ?? -1) < 0) first[state] = frame;
      last[state] = frame;
    }
  }
  return { first, last };
}

// The frames where labels [start, end) and the blanks around them are occupied, padded on both sides; the whole range
// when none of those states comes close (the window then changes nothing)
export function stretchWindow(occupied: { first: Int32Array; last: Int32Array }, frameCount: number, start: number, end: number, padFrames: number): FrameWindow {
  let firstFrame = Infinity;
  let lastFrame = -Infinity;
  for (let state = 2 * start; state <= 2 * end; state++) {
    const first = occupied.first[state] ?? -1;
    if (first < 0) continue;
    firstFrame = Math.min(firstFrame, first);
    lastFrame = Math.max(lastFrame, occupied.last[state] ?? first);
  }
  if (firstFrame === Infinity) return { firstFrame: 0, lastFrame: frameCount - 1 };
  return { firstFrame: Math.max(0, firstFrame - padFrames), lastFrame: Math.min(frameCount - 1, lastFrame + padFrames) };
}

// The frames' probabilities (e^logProb), so the batched edits below multiply instead of adding logs
export function emissionProbabilities(frames: CtcFrames): Float64Array {
  return frames.logProbs.map((logProb) => Math.exp(logProb));
}

// log P of the sequence with labels [start, end) replaced by each of `tokens` in turn (one label each): every
// substitution at one place, or every insertion at one gap, in a single pass over the window. Equal to
// replacementLogP for each token; the shared parts (the old α that enters, the old β that leaves) are read once per
// frame, and the work per token is in plain probabilities, rescaled together each frame so nothing underflows. A
// token far below the best one at a frame (by about 700 nats) comes out as −∞, which no threshold can tell apart
export function oneLabelReplacementsLogP(frames: CtcFrames, emissions: Float64Array, tables: CtcTables, start: number, end: number, tokens: readonly number[], window?: FrameWindow): Float64Array {
  const count = tokens.length;
  const result = new Float64Array(count).fill(-Infinity);
  if (frames.frames === 0 || count === 0) return result;
  const { alpha, beta, states, labels } = tables;
  const { classes, blank } = frames;
  const lastFrame = frames.frames - 1;
  const firstFrame = start === 0 ? 0 : Math.max(0, window?.firstFrame ?? 0);
  const endFrame = end === labels.length ? lastFrame : Math.min(lastFrame, window?.lastFrame ?? lastFrame);
  const labelBefore = start > 0 ? (labels[start - 1] ?? NO_LABEL) : NO_LABEL;
  const exitLabel = labels[end] ?? NO_LABEL;
  const exitState = 2 * end + 1;
  const labelValues = new Float64Array(count);
  const blankValues = new Float64Array(count);
  const totals = new Float64Array(count);
  // The log scale of the label and blank values, and of the totals
  let scale = -Infinity;
  let totalScale = -Infinity;
  for (let frame = firstFrame; frame <= endFrame; frame++) {
    const row = (frame - 1) * states;
    const entryBlank = frame === 0 ? (start === 0 ? 0 : -Infinity) : (alpha[row + 2 * start] ?? -Infinity);
    const entryLabel = frame === 0 || start === 0 ? -Infinity : (alpha[row + 2 * start - 1] ?? -Infinity);
    const nextScale = Math.max(scale, entryBlank, entryLabel);
    if (nextScale === -Infinity) continue;
    const carry = scale === -Infinity ? 0 : Math.exp(scale - nextScale);
    scale = advanceTokens(emissions, frame * classes, blank, tokens, labelBefore, labelValues, blankValues, carry, Math.exp(entryBlank - nextScale), Math.exp(entryLabel - nextScale), nextScale);
    if (end === labels.length || frame === lastFrame) continue;
    const leavingLog = scale + (beta[(frame + 1) * states + exitState] ?? -Infinity);
    if (leavingLog === -Infinity) continue;
    if (leavingLog > totalScale) {
      const shrink = totalScale === -Infinity ? 0 : Math.exp(totalScale - leavingLog);
      for (let index = 0; index < count; index++) totals[index] = (totals[index] ?? 0) * shrink;
      totalScale = leavingLog;
    }
    const weight = Math.exp(leavingLog - totalScale);
    for (let index = 0; index < count; index++) {
      const leaving = (blankValues[index] ?? 0) + (tokens[index] === exitLabel ? 0 : (labelValues[index] ?? 0));
      totals[index] = (totals[index] ?? 0) + leaving * weight;
    }
  }
  for (let index = 0; index < count; index++) {
    const linear = end === labels.length ? (labelValues[index] ?? 0) + (blankValues[index] ?? 0) : (totals[index] ?? 0);
    const logScale = end === labels.length ? scale : totalScale;
    result[index] = linear > 0 ? Math.log(linear) + logScale : -Infinity;
  }
  return result;
}

// Moves every token's label and blank on by one frame, then rescales them together; returns the new log scale. What
// the frame brings in: the old values carried over to the new scale (carry), the entering paths from the blank and from
// the label before the stretch (fromBlank, fromLabel), and the new scale itself (plain numbers, so no object is made
// per frame on the phone, #63)
function advanceTokens(emissions: Float64Array, emissionRow: number, blank: number, tokens: readonly number[], labelBefore: number, labelValues: Float64Array, blankValues: Float64Array, carry: number, fromBlank: number, fromLabel: number, nextScale: number): number {
  const blankEmission = emissions[emissionRow + blank] ?? 0;
  let largest = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index] ?? NO_LABEL;
    const previousLabel = (labelValues[index] ?? 0) * carry;
    const previousBlank = (blankValues[index] ?? 0) * carry;
    const entering = fromBlank + (token === labelBefore ? 0 : fromLabel);
    const label = (previousLabel + entering) * (emissions[emissionRow + token] ?? 0);
    const blankValue = (previousBlank + previousLabel) * blankEmission;
    labelValues[index] = label;
    blankValues[index] = blankValue;
    if (label > largest) largest = label;
    if (blankValue > largest) largest = blankValue;
  }
  if (largest === 0) return -Infinity;
  const inverse = 1 / largest;
  for (let index = 0; index < tokens.length; index++) {
    labelValues[index] = (labelValues[index] ?? 0) * inverse;
    blankValues[index] = (blankValues[index] ?? 0) * inverse;
  }
  return nextScale + Math.log(largest);
}
