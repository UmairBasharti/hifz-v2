// The hifz gate's help ladder (ALIGNMENT_ENGINE §11; owner decisions O3–O6 of 2026-11-26, replaced on 2026-11-29 by one
// help ladder, docs/HIFZ_HELP_PROPOSAL.md). With the words hidden, the app waits at the expected word: each try is passed
// or failed at the word. A wrong try, a long silence or the Hint button each move the word up one step of the same
// ladder: a nudge (its first letter shows), the word shown (to read and say), then a luqma (the qari recites it). The
// level decides how much help and how soon: Easy the most, Strict the least. After a luqma the learner says the word
// once; in Strict the luqma ends the session gently instead. The numbers are the owner's decisions, not calibration
// values.
import type { Strictness } from './types.ts';

// The gate's levels, the learner's strictness under its hifz names
export type HifzLevel = 'easy' | 'normal' | 'strict';

// The ladder's steps: the first letter shows, the whole word shows, the qari recites it
export type HelpStep = 'nudge' | 'show' | 'luqma';

// Wrong tries before the qari recites the word, at every level (the dots on "Try this word again")
export const TRIES_BEFORE_LUQMA = 3;
// Words the qari recites after the one that brought the luqma, within its ayah: none, he says the word itself
export const LUQMA_EXTRA_WORDS = 0;

// What each wrong try brings (the 1st, 2nd and 3rd; later tries are as the 3rd)
const ON_WRONG_TRY: Readonly<Record<HifzLevel, readonly (HelpStep | 'retry')[]>> = {
  easy: ['nudge', 'show', 'luqma'],
  normal: ['retry', 'nudge', 'luqma'],
  strict: ['retry', 'retry', 'luqma'],
};
// What each further stuck time of silence brings (the 1st, 2nd, 3rd, 4th); 'note' asks the learner to tap Hint
const ON_SILENCE: Readonly<Record<HifzLevel, readonly (HelpStep | 'note' | null)[]>> = {
  easy: ['nudge', 'show', 'luqma'],
  normal: [null, 'nudge', null, 'luqma'],
  strict: [null, null, 'note'],
};
// The Hint button: one step up, or (Strict) straight to the luqma
const HINT_TO_LUQMA: Readonly<Record<HifzLevel, boolean>> = { easy: false, normal: false, strict: true };
// The session ends at the first luqma, after the qari has said the word: Strict only
const ENDS_AT_LUQMA: Readonly<Record<HifzLevel, boolean>> = { easy: false, normal: false, strict: true };
// "I said it right" (O6): Easy and Normal only
const OVERRIDE_ALLOWED: Readonly<Record<HifzLevel, boolean>> = { easy: true, normal: true, strict: false };

const STEP_ORDER: readonly HelpStep[] = ['nudge', 'show', 'luqma'];

// The gate level for a learner setting: Lenient is Easy, Standard is Normal, Strict is Strict
export function hifzLevelFor(strictness: Strictness): HifzLevel {
  if (strictness === 'lenient') return 'easy';
  return strictness === 'standard' ? 'normal' : 'strict';
}

// What a step of help means for the session: the help to give (none for a plain "try again"), whether the session
// then ends, and, after a luqma already given, that the word is shown and the app moves on
export interface HelpOutcome {
  help: HelpStep | 'note' | null;
  ends: boolean;
  moveOn: boolean;
}

// What a failed try leads to, with its number and the tries left before the luqma
export interface FailOutcome extends HelpOutcome {
  tryNumber: number;
  triesLeft: number;
}

// Counts the tries and the help given at each word through a session in the gate
export class HifzLadder {
  readonly level: HifzLevel;
  private readonly tries = new Map<number, number>();
  private readonly steps = new Map<number, HelpStep>();
  private readonly notes = new Set<number>();
  private lastFailed: number | null = null;

  // Starts with no tries and no help at any word
  constructor(level: HifzLevel) {
    this.level = level;
  }

  // The number the next try at a word will have
  nextTryNumber(index: number): number {
    return (this.tries.get(index) ?? 0) + 1;
  }

  // The help a word has had so far, or null
  helpAt(index: number): HelpStep | null {
    return this.steps.get(index) ?? null;
  }

  // A failed try at the expected word: after a luqma the word is shown and the app moves on; otherwise the try brings
  // what the level gives for it (try again, a nudge, the word shown, or the luqma)
  fail(index: number): FailOutcome {
    const tryNumber = this.nextTryNumber(index);
    this.tries.set(index, tryNumber);
    this.lastFailed = index;
    const triesLeft = Math.max(0, TRIES_BEFORE_LUQMA - tryNumber);
    if (this.steps.get(index) === 'luqma') return { tryNumber, triesLeft, help: null, ends: false, moveOn: true };
    const planned = ON_WRONG_TRY[this.level][Math.min(tryNumber, TRIES_BEFORE_LUQMA) - 1] ?? 'luqma';
    return { tryNumber, triesLeft, ...this.climb(index, planned === 'retry' ? null : planned) };
  }

  // A long silence at the expected word, its stuck level counting the stuck times so far: the help the level gives
  // then, once (a step already given is not given again)
  silence(index: number, stuckLevel: number): HelpOutcome {
    const planned = ON_SILENCE[this.level][stuckLevel - 1] ?? null;
    if (planned === 'note') {
      if (this.notes.has(index)) return { help: null, ends: false, moveOn: false };
      this.notes.add(index);
      return { help: 'note', ends: false, moveOn: false };
    }
    return this.climb(index, planned);
  }

  // The Hint button at the expected word: one step up, or in Strict straight to the luqma
  hint(index: number): HelpOutcome {
    if (HINT_TO_LUQMA[this.level]) return this.climb(index, 'luqma');
    const current = this.steps.get(index);
    const next = current === undefined ? 'nudge' : STEP_ORDER[STEP_ORDER.indexOf(current) + 1];
    if (next === undefined) return { help: null, ends: false, moveOn: false };
    return this.climb(index, next);
  }

  // A passed try: the word was said
  pass(_index: number): void {
    this.lastFailed = null;
  }

  // True when "I said it right" may be used now: the level allows it and the last try at this word failed
  canOverride(index: number): boolean {
    return OVERRIDE_ALLOWED[this.level] && this.lastFailed === index;
  }

  // "I said it right": the word counts as passed
  override(index: number): void {
    if (this.lastFailed === index) this.pass(index);
  }

  // Moves a word up to a step (never down: help already given stays), and says whether the session ends with it
  private climb(index: number, wanted: HelpStep | null): HelpOutcome {
    const current = this.steps.get(index);
    if (wanted === null || (current !== undefined && STEP_ORDER.indexOf(wanted) <= STEP_ORDER.indexOf(current))) return { help: null, ends: false, moveOn: false };
    this.steps.set(index, wanted);
    return { help: wanted, ends: wanted === 'luqma' && ENDS_AT_LUQMA[this.level], moveOn: false };
  }
}
