// Tracker (ALIGNMENT_ENGINE §3): where the learner is in the text, from settled tokens only. It locates words; it
// never judges letters or vowels (the Scorer does). Rules carried over from v1's alignment/engine.py.
import { alignToWindow, deleteCostOf } from './alignment.ts';
import type { Alignment, AlignmentCosts, ExpectedUnit, HeardUnit } from './alignment.ts';
import { LUQMA_EXTRA_WORDS } from './gate.ts';
import type { HelpOutcome, HifzLadder } from './gate.ts';
import type { GateFailReason, SessionAyahInput, WordEvent, WordVerdict } from './types.ts';
import { idsFromNames, isShortVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';
import { readWrittenEnding } from './written.ts';
import type { WrittenEnding } from './written.ts';

// notRecited: an ayah before the one the learner began at (#61); never a mark, never scored
export type WordState = 'hidden' | 'revealed' | 'skipped' | 'wrong' | 'prefixSkipped' | 'notRecited';

// One settled recitation token, in session time and in its take's own time (the heads are per take)
export interface HeardToken {
  id: number;
  confidence: number;
  firstMs: number;
  lastMs: number;
  take: number;
  takeFirstMs: number;
  takeLastMs: number;
}

// One reference word of the session and what happened to it
export interface TrackedWord {
  index: number;
  wordKey: string;
  part: number;
  partCount: number;
  ayahIndex: number;
  ayahKey: string;
  ayahKind: SessionAyahInput['kind'];
  optional: boolean;
  scored: boolean;
  units: number[];
  startsWithHamzatWasl: boolean;
  isFirstOfAyah: boolean;
  isLastOfAyah: boolean;
  // How the word ends in writing, when its text is known (its stopping and joined forms, §6.3)
  ending: WrittenEnding | null;
  // Stems of Quran words it may be swapped with (§5.4)
  lookalikes: number[][];
  state: WordState;
  corrected: boolean;
  // The heard tokens of the attempt that revealed it, and which attempt that was (a run of words said in one go)
  heard: HeardToken[];
  attempt: number;
  // Said again in a restart after it was revealed: `heard` and `attempt` now hold the newest saying, so the session can
  // score it again (a learner correcting a slip by repeating the ayah)
  retaken: boolean;
  // The newest saying was confirmed by the words after it or by a pause (only then may it make the verdict worse)
  retakeConfirmed: boolean;
  // Shown by the hifz gate after the allowed wrong tries, or recited in a luqma: the learner needed help (§11)
  helped: boolean;
}

// The hifz gate as the Tracker sees it (§11): the ladder, and the session's verdict on a word scored at once
export interface TrackerGate {
  ladder: HifzLadder;
  // Scores the word at the cursor on the take's heads and returns its verdict, adding the scored event; null without
  // heads (the Tracker's match then decides)
  judge(index: number, events: WordEvent[]): { verdict: WordVerdict; differentWord: boolean } | null;
  // True for a vowel token (a word said up to a stop drops only its final vowel)
  isVowel(token: number): boolean;
  // The word's stopping form from its written ending (أَسْفَارًۢا → "…rā", ة → ه, §6.3), or null when it has none or the
  // stopping form is the same
  stopForm(word: TrackedWord, next: TrackedWord | undefined): number[] | null;
}

// Timing the Tracker borrows from Pace, and the model evidence it asks the session for
export interface TrackerTiming {
  breathPauseMs(): number;
  stuckMs(): number;
  // Fused LLR that these units were said between two session times (vs silence), from the take's heads; null when
  // the heads are not available or the times cross a take boundary
  gapEvidence?(fromMs: number, toMs: number, units: readonly number[]): number | null;
  // True when the heads say the sounds heard where a word should be are clearly not that word (§3.3); null without heads
  isDifferentWord?(heard: readonly HeardToken[], expected: readonly number[]): boolean | null;
}

// The two tokens of an ibtidāʾ glottal start (ء + a), and how to recognise one at the start of a word
export interface IbtidaTokens {
  prefix: readonly number[];
  startsWithGlottalVowel(units: readonly number[]): boolean;
}

// The ibtidāʾ glottal start the Tracker offers before hamzat al-waṣl words (ء + a, as in ال)
export function ibtidaTokensFor(vocabulary: Vocabulary): IbtidaTokens {
  const prefix = idsFromNames(vocabulary, 'ء a');
  return {
    prefix,
    startsWithGlottalVowel: (units) => units[0] === prefix[0] && isShortVowel(vocabulary, units[1] ?? -1),
  };
}

const WINDOW_WORDS_BEHIND = 5;
// How far back the instant judging looks for a repeat of words already recited before calling sounds a wrong word
const RECITED_REACH_WORDS = 80;
// Restarts reach back to the start of the ayah two before the cursor's (a learner often restarts the previous ayah)
const WINDOW_AYAHS_BEHIND = 2;
// The glottal stop and vowel of hamzat al-waṣl are optional in the Tracker: dropped when an ayah-first word joins the
// previous ayah, added when a learner starts on a mid-ayah word after a pause
const OPTIONAL_UNIT_COST = 0.05;
// A skip is only red when the heads show no sign of the words in the gap. The model sometimes decodes nothing for a
// word it clearly heard (a long madd right after a pause: لَآ أَعْبُدُ, مَآ أَغْنَىٰ), because the greedy text is not
// evidence (Quran Lab). Fused LLR of the words vs silence: missed words +0.5…+2, silence −7…−13. An engine constant
// measured on our recordings, not a Quran Lab threshold (ALIGNMENT_ENGINE §8.3); retuned on the Stage 5 corpus
const GAP_PRESENT_LLR = -2;
const SKIP_PENALTY_PER_WORD = 1.5;
// Until the learner's first word is placed, the window looks this many ayahs past the cursor's, and beginning at the first
// word of any of them costs nothing: a learner may start anywhere in the chosen ayahs (#61: 62:8–11 recited from 62:9 was
// laid over 62:8, as 18 skipped words cost more than a wrong match, and the Tracker was lost for the whole take)
const START_AYAHS_AHEAD = 8;
// A start behind the cursor costs a little per word, so a phrase that occurs twice nearby (وَمِن شَرِّ in 113)
// resolves to the cursor on a tie, while a real restart (repeated words, then the cursor word) still wins clearly
const BEHIND_CURSOR_PER_WORD = 0.1;
// A start at a word showing a possible slip costs less than any other start behind the cursor, so a learner who goes
// back to fix it (often by saying just that word) is matched to it, not to the same word nearer the cursor (أَلَمْ opens
// both 105:1 and 105:2, وَلَآ 109:3 and 109:4); the cursor itself still wins a tie
const FIX_START_COST = 0.05;
const MAX_LOCAL_SKIP = 2;
const AYAH_JUMP_ANCHOR_WORDS = 3;
const LOCAL_SKIP_ANCHOR_WORDS = 2;
// A restart at an ayah's first word is only taken once this many words after it confirm where the learner went back to
// (or the learner stops): neighbouring ayahs often open with the same words (وَلَآ in 109:3–5, وَمِن شَرِّ in 113:3–4),
// and the first word alone cannot tell them apart. Without the wait, 8 of 34 restarts from an ayah's first word in the
// owner's recordings left that word unfixed
const REPEAT_ANCHOR_WORDS = 2;
// A word is "nearly matched" (said, but heard imperfectly) when at least half its sounds were heard exactly. It is then
// revealed and left to the Scorer instead of being marked a different word: on the owner's takes 7 of 8 such marks were
// the model mishearing a correct word (مَّـٰكِثِينَ heard as "maajazeena", أَمْ after a breath as "a")
const NEAR_MATCH_SHARE = 0.5;
// A skip is confirmed by matched words that start at most this many words after it (the owner's Al-Baqarah 285: the
// skipped ءَامَنَ was followed by a badly heard ٱلرَّسُولُ, and the Tracker waited 20 s for a confirmation that needed it)
const UNMATCHED_BEFORE_ANCHOR = 2;
const ADDED_WORD_MIN_UNITS = 3;
const REPEAT_MATCH_COST = 0.35;
// A self-correction (حَبْلُهُ… حَبْلٌ) repeats most of its units from nearby text with a few extra: still a repeat
const REPEAT_MATCHED_SHARE = 0.6;
const MAX_PENDING_TOKENS = 160;
// Words this short are never checked for a stutter (two sounds said twice are just the word)
const STUTTER_MIN_UNITS = 3;
// How far into a word a saying may start and still have its opening found just before it
const OPENING_SEARCH_UNITS = 3;
const SHORT_WORD_UNITS = 4;
const SHORT_WORD_TOLERANCE = 0.45;
const LONG_WORD_TOLERANCE = 0.35;
const TOKEN_FRAME_MS = 40;
// Sounds dropped as a different word may be this many units longer than the expected word (a longer word said instead)
const SAID_INSTEAD_EXTRA_UNITS = 6;

// How the best path treated one window word
interface WordStats {
  cost: number;
  alignedHeard: number;
  matched: number;
  heardIndexes: number[];
  firstUnit: number;
  lastUnit: number;
}

// Heard units the path inserted between two words
interface GapInsertion {
  afterSlot: number;
  heardIndexes: number[];
}

// The Tracker's view of one alignment of the pending tokens
interface WindowAlignment {
  start: number;
  alignment: Alignment;
  stats: WordStats[];
  gaps: GapInsertion[];
}

// Follows the learner through the session's words
export class Tracker {
  readonly words: TrackedWord[];
  cursor = 0;
  private readonly costs: AlignmentCosts;
  private readonly timing: TrackerTiming;
  // What the Tracker aligns for each word: its reference units plus the optional hamzat al-waṣl units
  private readonly trackUnits: { token: number; deleteCost: number }[][];
  // requiredBefore[i]: how many words before word i may not be skipped silently (running sums, so a start price is
  // found without counting words for every expected unit)
  private readonly requiredBefore: number[];
  // The index of the session's first word that is not optional (the first ayah word after the prefixes)
  private readonly firstRequired: number;
  private pending: HeardToken[] = [];
  private lastProgressMs: number | null = null;
  private stuckLevel = 0;
  private attempt = 0;
  private restartAnnounced = false;
  private finished = false;
  // Past the last word, the session stays open until the learner stops, so the last ayahs can still be said again
  private endReached = false;
  private lastHeardMs = -Infinity;
  // The end of the newest sound heard but not settled yet (the chunk's tentative tail), in session time
  private stillHeardUntilMs = -Infinity;
  // Revealed words the Scorer marked red (the session keeps this up to date)
  private readonly markedWords = new Set<number>();
  // Words with something added after them, and those of them said again since (the next word said then clears the mark)
  private readonly addedAfter = new Set<number>();
  private readonly saidAgainSinceAdded = new Set<number>();
  // Words at the cursor shown as a different word said (differentSaid), not yet said right
  private readonly differentShown = new Set<number>();
  private announcedPrefixes = new Set<number>();
  private lastRevealedHeard: HeardToken | null = null;
  private previewedIndex = -1;
  private readonly gate: TrackerGate | null;
  // A gate try failed in this commit: its sounds, and anything said after them, are dropped
  private triedAndDropped = false;
  // After a failed try, the end of the last dropped sound: sounds that follow it without a breath pause are the rest of
  // the same try, still settling, and are dropped too (null when nothing is being dropped)
  private droppingTryUntilPause: number | null = null;

  // Lays out every reference word of the session in reading order
  constructor(ayahs: readonly SessionAyahInput[], costs: AlignmentCosts, timing: TrackerTiming, ibtida: IbtidaTokens, gate: TrackerGate | null = null) {
    this.words = layOutWords(ayahs);
    this.gate = gate;
    this.costs = costs;
    this.timing = timing;
    this.trackUnits = this.words.map((word) => trackingUnits(word, ibtida));
    this.requiredBefore = [0];
    for (const word of this.words) this.requiredBefore.push((this.requiredBefore.at(-1) ?? 0) + (word.optional ? 0 : 1));
    this.firstRequired = Math.max(0, this.words.findIndex((word) => !word.optional));
  }

  // True once the cursor is past the session's first required word: the learner's starting place is known
  private hasStarted(): boolean {
    return this.cursor > this.firstRequired;
  }

  // True once the last word of the session is done
  isComplete(): boolean {
    return this.finished;
  }

  // True when the learner has passed the last word and stopped for a breath pause: the last run is settled, and the
  // session can complete (the RecitationSession decides when, holding a little longer when a slip is still showing)
  // True when nothing has been heard for a breath pause: the learner stopped, so the word they ended on is complete
  pausedAt(nowMs: number): boolean {
    return this.silenceSince(nowMs) >= this.timing.breathPauseMs();
  }

  isQuietAtEnd(nowMs: number): boolean {
    return this.endReached && !this.finished && nowMs - (this.lastHeardMs + TOKEN_FRAME_MS) >= this.timing.breathPauseMs();
  }

  // Completes the session once the learner has been quiet at the end for a breath pause plus holdMs
  completeIfQuiet(nowMs: number, holdMs: number): WordEvent[] {
    if (!this.isQuietAtEnd(nowMs - holdMs)) return [];
    return this.complete(nowMs);
  }

  // The session tells the Tracker which revealed words show red or amber, so going back to fix one is matched to it
  setMarked(index: number, marked: boolean): void {
    if (marked) this.markedWords.add(index);
    else this.markedWords.delete(index);
  }

  // True when a word a restart can still reach shows a possible slip (skipped, a different word, red or amber)
  slipInReach(): boolean {
    for (let index = this.windowStart(); index < Math.min(this.cursor, this.words.length); index++) {
      if (this.showsSlip(index)) return true;
    }
    return false;
  }

  // True for a word marked skipped, wrong, red or amber: one the learner may go back to fix
  private showsSlip(index: number): boolean {
    const state = this.words[index]?.state;
    return state === 'skipped' || state === 'wrong' || this.markedWords.has(index);
  }

  // Adds newly settled recitation tokens and commits every word they settle
  addTokens(incoming: readonly HeardToken[], nowMs: number): WordEvent[] {
    if (this.finished) return [];
    const tokens = this.dropRestOfFailedTry(incoming);
    if (tokens.length > 0) this.lastProgressMs ??= tokens[0]?.firstMs ?? nowMs;
    this.lastHeardMs = Math.max(this.lastHeardMs, tokens[tokens.length - 1]?.lastMs ?? -Infinity);
    this.pending.push(...tokens);
    if (this.pending.length > MAX_PENDING_TOKENS) this.pending.splice(0, this.pending.length - MAX_PENDING_TOKENS);
    return this.update(nowMs, false);
  }

  // The tokens left once the rest of a failed gate try is dropped: those that follow the last dropped sound without a
  // breath pause belong to the same try (§11.1)
  private dropRestOfFailedTry(tokens: readonly HeardToken[]): readonly HeardToken[] {
    let first = 0;
    while (this.droppingTryUntilPause !== null && first < tokens.length) {
      const token = tokens[first] as HeardToken;
      if (token.firstMs - (this.droppingTryUntilPause + TOKEN_FRAME_MS) >= this.timing.breathPauseMs()) this.droppingTryUntilPause = null;
      else {
        this.droppingTryUntilPause = token.lastMs;
        first++;
      }
    }
    return first === 0 ? tokens : tokens.slice(first);
  }

  // Re-checks at the end of a chunk: a silence can close the last word, and a long one means stuck
  update(nowMs: number, takeEnded: boolean): WordEvent[] {
    const events: WordEvent[] = [];
    this.commitWhatSettled(nowMs, takeEnded, events);
    this.previewCursorWord(nowMs, events);
    this.judgeCursorWord(nowMs, events);
    this.checkStuck(nowMs, events);
    if (takeEnded && this.endReached && !this.finished) events.push(...this.complete(nowMs));
    return events;
  }

  // Shows the word at the cursor as soon as all its units are heard and it matches, without waiting for the next word
  // (or, at an ayah's end, a breath pause) to commit it. A word previews once; the commit that follows reveals it for
  // good, or marks it otherwise if the words after it show it was not that word after all
  private previewCursorWord(nowMs: number, events: WordEvent[]): void {
    // In the hifz gate a word shows only once it has passed: a red word stays hidden (§11)
    if (this.gate !== null) return;
    if (this.endReached || this.pending.length === 0 || this.previewedIndex === this.cursor) return;
    const view = this.alignPreferringCursor();
    const stats = this.statsOf(view, this.cursor);
    const heardInFull = stats.lastUnit >= 0 && stats.lastUnit < view.alignment.endIndex;
    if (!heardInFull || !this.isMatched(this.cursor, stats)) return;
    const word = this.words[this.cursor];
    if (word === undefined) return;
    this.previewedIndex = this.cursor;
    events.push({ type: 'tentative', wordKey: word.wordKey, part: word.part, index: word.index, atMs: nowMs });
  }

  // Reading along, the word at the cursor is judged the moment a word's worth of sounds is heard where it is expected,
  // as the hifz gate judges a hidden word (owner, 2026-12-01: "every word which comes out of the user's mouth ... the
  // instant result should be given for it", as in front of a live muallim; no waiting for the next word or a pause).
  // Sounds that are clearly another word turn it red at once (differentSaid) and the cursor waits there; said right
  // later, it is revealed as fixed. The same tests as before a different word is marked: not matched, not nearly
  // matched, the heads say it is another word, and not a repeat or stutter of the words around it
  private judgeCursorWord(nowMs: number, events: WordEvent[]): void {
    const word = this.words[this.cursor];
    if (this.gate !== null || this.endReached || this.pending.length === 0 || word === undefined || word.optional) return;
    if (this.differentShown.has(this.cursor) || this.lastRevealedHeard === null) return;
    const view = this.alignPreferringCursor();
    // Another word of the window matched: the learner is ahead (a skip) or went back (a restart), judged by those rules
    if (this.otherWordMatched(view)) return;
    const fresh = this.freshHeard();
    const needed = Math.max(ADDED_WORD_MIN_UNITS, word.units.length);
    const stopped = this.silenceSince(nowMs) >= this.timing.breathPauseMs();
    if (fresh.length < needed || (fresh.length === needed && !stopped)) return;
    const stats = this.statsOf(view, this.cursor);
    const said = stats.alignedHeard >= ADDED_WORD_MIN_UNITS ? stats.heardIndexes : fresh.slice(0, word.units.length + SAID_INSTEAD_EXTRA_UNITS);
    // A repeat of anything recited a little before is going back, not a wrong word (the owner went back three ayahs in
    // Al-Mulk, from 67:6 to 67:3, beyond the Tracker's window)
    if (this.isRepeatOfNearbyText(said, RECITED_REACH_WORDS)) return;
    if (stats.alignedHeard >= ADDED_WORD_MIN_UNITS && (this.isMatched(this.cursor, stats) || this.nearlyMatched(this.cursor, stats) || !this.headsSayDifferent(this.cursor, stats))) return;
    if (stats.alignedHeard < ADDED_WORD_MIN_UNITS && !this.soundsSayDifferent(said, word)) return;
    this.showDifferent(this.cursor, nowMs, events);
  }

  // Going back (a restart), a different word said over a word already revealed: the latest saying counts, so it shows
  // red (owner, 2026-12-01: "if he goes back to fix some mistake, and in that time recites another word wrong, then
  // that word also should be shown not correct"); said right again later, it is fixed. Only when the learner is clearly
  // at this word, as a teacher hears it: the word before it was just said again, the word after it follows, and the
  // sounds between are a word's worth, not nearly the word, another word to the heads, and no repeat of words recited
  // before (without both neighbours a wrong passage laid over earlier words marked correct words: بِرَبِّ in the owner's
  // An-Nās take, two words of Ya-Sin 36:10). Waits for the word after it while the learner is still reciting
  private differentRepeat(index: number, stats: WordStats, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean): 'mark' | 'wait' | 'no' {
    const word = this.words[index];
    const before = this.words[index - 1];
    if (word === undefined || word.optional || word.state !== 'revealed' || word.helped) return 'no';
    if (before === undefined || before.attempt !== this.attempt) return 'no';
    if (stats.heardIndexes.length < ADDED_WORD_MIN_UNITS || this.nearlyMatched(index, stats) || !this.headsSayDifferent(index, stats)) return 'no';
    if (this.isRepeatOfNearbyText(stats.heardIndexes, RECITED_REACH_WORDS)) return 'no';
    const after = this.statsOf(view, index + 1);
    if (this.isMatched(index + 1, after)) return this.saidInOneRun(before, stats, after) ? 'mark' : 'no';
    const stillReciting = !takeEnded && this.silenceSince(nowMs) < this.timing.breathPauseMs();
    return after.alignedHeard === 0 && index + 1 > closedUpTo && stillReciting ? 'wait' : 'no';
  }

  // True when the sounds laid over a word follow straight on from the newest saying of the word before it and run on
  // into the word after it, with no pause: one run of recitation, not old sounds the path happened to lay there (in
  // the owner's An-Nās take, sounds of Al-Falaq said seconds earlier were laid over بِرَبِّ)
  private saidInOneRun(before: TrackedWord, stats: WordStats, after: WordStats): boolean {
    const beforeLast = before.heard[before.heard.length - 1];
    const first = this.pending[stats.heardIndexes[0] ?? -1];
    const last = this.pending[stats.heardIndexes[stats.heardIndexes.length - 1] ?? -1];
    const afterFirst = this.pending[after.heardIndexes[0] ?? -1];
    if (beforeLast === undefined || first === undefined || last === undefined || afterFirst === undefined) return false;
    if (first.firstMs < beforeLast.lastMs || afterFirst.firstMs < last.lastMs) return false;
    return !this.startsAfterPause(beforeLast, first) && !this.startsAfterPause(last, afterFirst);
  }

  // Marks a word said again as a different word (the cursor stays where it is)
  private markDifferentRepeat(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (word === undefined) return;
    word.state = 'wrong';
    events.push({ type: 'wrong', wordKey: word.wordKey, part: word.part, index, atMs: nowMs });
  }

  // True when a word of the window other than the cursor's is matched by the pending sounds
  private otherWordMatched(view: WindowAlignment): boolean {
    for (let slot = 0; slot < view.stats.length; slot++) {
      const index = view.start + slot;
      if (index !== this.cursor && this.isMatched(index, this.statsOf(view, index))) return true;
    }
    return false;
  }

  // The pending sounds heard after the last revealed word, by their place in the pending list
  private freshHeard(): number[] {
    const after = this.lastRevealedHeard?.lastMs ?? -Infinity;
    const fresh: number[] = [];
    this.pending.forEach((token, heardIndex) => {
      if (token.firstMs > after) fresh.push(heardIndex);
    });
    return fresh;
  }

  // True when the heads say these pending sounds are another word than this one
  private soundsSayDifferent(heardIndexes: number[], word: TrackedWord): boolean {
    const heard = heardIndexes.map((heardIndex) => this.pending[heardIndex]).filter((token) => token !== undefined);
    return this.timing.isDifferentWord?.(heard, word.units) ?? true;
  }

  // A new take starts a new attempt: words before and after a take break are never scored as one run
  startNewAttempt(): void {
    this.attempt++;
    this.lastRevealedHeard = null;
    // A new take starts clean: the old take's unsettled sounds would align against the new one (#9)
    this.pending = [];
    this.droppingTryUntilPause = null;
  }

  // Commits words while the pending tokens settle any. An utterance that matches no word at all is dropped once the
  // reciter has gone quiet; one that matches words still waiting for confirmation is kept for the next chunks
  private commitWhatSettled(nowMs: number, takeEnded: boolean, events: WordEvent[]): void {
    for (let round = 0; round < 64 && !this.finished && this.pending.length > 0; round++) {
      const outcome = this.commitOnce(nowMs, takeEnded, events);
      if (outcome === 'committed') continue;
      if (outcome === 'unfit') this.dropUnfitUtterance(nowMs, takeEnded, events);
      return;
    }
  }

  // One alignment of the pending tokens; walks the words it closed and applies the cursor rules (§3.3)
  private commitOnce(nowMs: number, takeEnded: boolean, events: WordEvent[]): 'committed' | 'waiting' | 'unfit' {
    const view = this.alignPreferringCursor();
    if (this.gate !== null && this.endedWithoutAWord(view, nowMs, takeEnded)) {
      const allHeard = this.pending.map((_, heardIndex) => heardIndex);
      this.gateFail(this.cursor, this.soundsAreWord(allHeard, this.cursor + 1) ? 'skipped' : 'differentWord', nowMs, events);
      this.triedAndDropped = false;
      this.pending = [];
      return 'committed';
    }
    const anyMatched = view.stats.some((stats, slot) => this.isMatched(view.start + slot, stats));
    const closedUpTo = this.lastClosedWord(view, nowMs, takeEnded);
    if (closedUpTo < 0) return anyMatched ? 'waiting' : 'unfit';
    const firstPathWord = view.start + firstSlotOnPath(view);
    let word = Math.min(this.cursor, firstPathWord);
    let consumedHeard = -1;
    let committedAny = false;
    while (word <= closedUpTo && !this.finished) {
      const outcome = this.walkWord(word, view, closedUpTo, nowMs, takeEnded, events);
      if (outcome === null) break;
      committedAny = true;
      consumedHeard = Math.max(consumedHeard, ...outcome.consumedHeard);
      word = outcome.nextWord;
    }
    if (this.triedAndDropped) {
      this.triedAndDropped = false;
      this.pending = [];
      return 'committed';
    }
    if (!committedAny) return anyMatched ? 'waiting' : 'unfit';
    this.reportAddedWords(view, consumedHeard, events);
    this.pending.splice(0, consumedHeard + 1);
    if (this.finished) this.pending = [];
    return 'committed';
  }

  // Aligns the pending tokens against the window around the cursor
  private alignPending(forwardOnly = false): WindowAlignment {
    const start = this.windowStart();
    const end = this.windowEnd();
    const expected: ExpectedUnit[] = [];
    // For each expected unit, what deleting the units of its word before it costs (a path may begin mid-word)
    const leadingDeleteCost: number[] = [];
    for (let index = start; index < end; index++) {
      let before = 0;
      for (const unit of this.trackUnits[index] ?? []) {
        expected.push({ token: unit.token, wordSlot: index - start, deleteCost: unit.deleteCost });
        leadingDeleteCost.push(before);
        before += unit.deleteCost;
      }
    }
    const heard: HeardUnit[] = this.pending.map((token) => ({ token: token.id, confidence: token.confidence }));
    const startCost = (unitIndex: number): number => {
      const wordIndex = start + (expected[unitIndex]?.wordSlot ?? Infinity);
      if (forwardOnly && wordIndex < this.cursor) return Infinity;
      return this.startCost(start, expected, leadingDeleteCost, unitIndex);
    };
    const alignment = alignToWindow(expected, heard, this.costs, startCost);
    const { stats, gaps } = summarizeAlignment(alignment, expected, end - start);
    return { start, alignment, stats, gaps };
  }

  // Aligns the pending tokens, but takes them at the cursor instead of as a lone repeat further back when they come
  // straight out of fluent speech (no breath pause), never reach back to the cursor, and match the cursor word.
  // A real restart follows a pause or runs on towards the cursor; a word said in the cursor's place that happens to
  // equal an earlier word is a swap (62:8/9: كُنتُمْ تَعْمَلُونَ said where كُنتُمْ تَعْلَمُونَ is expected matched the end of 62:8
  // exactly, and the expected word stayed hidden)
  private alignPreferringCursor(): WindowAlignment {
    const view = this.alignPending();
    if (!this.isLoneRepeatInFlow(view)) return view;
    const forward = this.alignPending(true);
    const atCursor = this.statsOf(forward, this.cursor);
    // Matched within τ, not just half heard: a few vowels of a real restart match any short word by chance
    return this.isMatched(this.cursor, atCursor) ? forward : view;
  }

  // True when the best path goes back behind the cursor without reaching it again, and its sounds follow the last
  // revealed word with no breath pause between them
  private isLoneRepeatInFlow(view: WindowAlignment): boolean {
    if (view.start + firstSlotOnPath(view) >= this.cursor) return false;
    if (view.start + lastSlotWithHeard(view) >= this.cursor) return false;
    const first = this.pending[0];
    const previous = this.lastRevealedHeard;
    return first !== undefined && previous !== null && !this.startsAfterPause(previous, first);
  }

  // The window starts 5 words behind the cursor, or at the start of the ayah two before the cursor's if that is earlier
  private windowStart(): number {
    const current = this.words[Math.min(this.cursor, this.words.length - 1)];
    const firstAyah = (current?.ayahIndex ?? 0) - WINDOW_AYAHS_BEHIND;
    const ayahStart = this.words.findIndex((word) => word.ayahIndex >= firstAyah);
    return Math.max(0, Math.min(this.cursor - WINDOW_WORDS_BEHIND, ayahStart));
  }

  // The window ends after the current ayah and the next real ayah (prefixes in between do not count)
  private windowEnd(): number {
    const current = this.words[this.cursor];
    if (current === undefined) return this.words.length;
    let lastAyah = current.ayahIndex + (this.hasStarted() ? 1 : START_AYAHS_AHEAD);
    while (this.words.some((word) => word.ayahIndex === lastAyah && word.ayahKind !== 'ayah')) lastAyah++;
    let end = this.cursor;
    while (end < this.words.length && (this.words[end]?.ayahIndex ?? Infinity) <= lastAyah) end++;
    return end;
  }

  // The price of a path that begins at one expected unit: nothing at the cursor, a little per word behind it (a repeat
  // is no error), a penalty per required word skipped ahead of it, plus the deleted units if it begins inside a word
  private startCost(windowStart: number, expected: readonly ExpectedUnit[], leadingDeleteCost: readonly number[], unitIndex: number): number {
    const unit = expected[unitIndex];
    if (unit === undefined) return SKIP_PENALTY_PER_WORD * (this.requiredWordsBetween(this.cursor, this.words.length) + 1);
    const wordIndex = windowStart + unit.wordSlot;
    const behind = wordIndex < this.cursor && this.showsSlip(wordIndex) ? FIX_START_COST : Math.max(0, this.cursor - wordIndex) * BEHIND_CURSOR_PER_WORD;
    const freeStart = !this.hasStarted() && this.words[wordIndex]?.isFirstOfAyah === true;
    const skipped = wordIndex <= this.cursor || freeStart ? 0 : this.requiredWordsBetween(this.cursor, wordIndex);
    return behind + SKIP_PENALTY_PER_WORD * skipped + (leadingDeleteCost[unitIndex] ?? 0);
  }

  // The number of words in [from, to) that may not be skipped silently
  private requiredWordsBetween(from: number, to: number): number {
    const last = this.words.length;
    const clamp = (index: number): number => Math.max(0, Math.min(last, index));
    return Math.max(0, (this.requiredBefore[clamp(to)] ?? 0) - (this.requiredBefore[clamp(from)] ?? 0));
  }

  // The last window word whose units the path has passed and that is settled: later units are heard after it,
  // or the reciter has been silent for a breath pause, or the take ended. −1 when none is
  private lastClosedWord(view: WindowAlignment, nowMs: number, takeEnded: boolean): number {
    const lastHeardSlot = lastSlotWithHeard(view);
    const quiet = takeEnded || this.silenceSince(nowMs) >= this.timing.breathPauseMs();
    let last = -1;
    view.stats.forEach((stats, slot) => {
      // In the hifz gate, a word said up to a stop (its final vowel dropped) is closed by the pause (§11.1)
      const saidUpToAStop = this.gate !== null && quiet && view.start + slot >= this.cursor && this.saidUpToAStop(view.start + slot, stats, view);
      const passed = (stats.lastUnit >= 0 && stats.lastUnit < view.alignment.endIndex) || saidUpToAStop;
      const followed = slot < lastHeardSlot || (quiet && slot <= lastHeardSlot);
      if (passed && followed) last = view.start + slot;
    });
    return last;
  }

  // How long since the newest pending token ended, or the newest sound still being heard, whichever is later: the last
  // sounds of a word settle a moment after they are said, and a word must not be closed by a silence that is not there
  private silenceSince(nowMs: number): number {
    const newest = this.pending[this.pending.length - 1];
    if (newest === undefined) return Infinity;
    return nowMs - (Math.max(newest.lastMs, this.stillHeardUntilMs) + TOKEN_FRAME_MS);
  }

  // The session passes on where the chunk's tentative tail ends (SettledChunk.tentativeUntilMs)
  noteStillHeard(untilMs: number): void {
    this.stillHeardUntilMs = Math.max(this.stillHeardUntilMs, untilMs);
  }

  // Applies the cursor rules to one closed word. Returns the next word to walk and the heard tokens used, or null to
  // wait for more evidence (a skip or wrong word is only committed once the words after it confirm it)
  private walkWord(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } | null {
    if (index >= this.cursor && !this.hasStarted() && this.statsOf(view, index).alignedHeard === 0) {
      const begun = this.beginLater(index, view, closedUpTo, nowMs, takeEnded, events);
      if (begun !== 'not here') return begun;
    }
    const required = index >= this.cursor && this.words[index]?.optional !== true;
    if (this.gate !== null && required) return this.walkGateWord(index, view, closedUpTo, nowMs, events);
    const stats = this.statsOf(view, index);
    if (index < this.cursor && !this.repeatSettled(index, stats, view, closedUpTo, nowMs, takeEnded)) return null;
    if (index < this.cursor && stats.alignedHeard > 0 && !this.saidAgain(index, stats)) {
      // In the hifz gate, with no restart going on, sounds laid over an earlier word that are not it are a wrong try at
      // the expected word (§11.1): the learner is trying the hidden word, not repeating
      if (this.gate !== null && !this.restartAnnounced && this.words[this.cursor]?.optional === false) return this.gateFail(this.cursor, 'differentWord', nowMs, events);
      // Not a repeat of this word. Right behind the cursor with no restart going on, it is something said that is not
      // in the text; inside a restart, a different word said over a word already revealed is marked at once
      if (index === this.cursor - 1 && !this.restartAnnounced) this.reportAddedRun(stats.heardIndexes, events);
      else if (this.restartAnnounced) {
        const verdict = this.differentRepeat(index, stats, view, closedUpTo, nowMs, takeEnded);
        if (verdict === 'wait') return null;
        if (verdict === 'mark') this.markDifferentRepeat(index, nowMs, events);
      }
      return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
    }
    if (index < this.cursor) {
      this.handleRepeat(index, stats, nowMs, events, this.repeatConfirmed(index, view, closedUpTo, nowMs, takeEnded));
      return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
    }
    if (this.isMatched(index, stats)) {
      this.reveal(index, stats, nowMs, events);
      return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
    }
    if (stats.alignedHeard === 0) return this.handleGap(index, view, closedUpTo, nowMs, takeEnded, events);
    if (this.words[index]?.optional === true) {
      // An optional word (isti'ādha, Bismillah) the path laid garbled sound over is let go as not said, never waited
      // on or marked: on the owner's Al-Baqarah 285 take (isti'ādha, then the ayah without the Bismillah, as is usual
      // mid-surah) the badly heard start of the ayah was laid over the Bismillah and the Tracker waited 20 s
      this.passOptionalWords(index, index + 1, nowMs, events);
      return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
    }
    // A badly heard word waits until one of the next few words is matched, not only the very next one: two badly heard
    // words in a row (an accent, an older voice: بِسْمِ ٱللَّهِ heard as "fi llā" before a clear ٱلرَّحْمَـٰنِ) each
    // waited on the other, and the Tracker followed nothing more of the take (owner, 2026-11-29). The matched word only
    // shows where the learner is; the badly heard word is still judged on its own sounds, as before
    if (!this.confirmedSoonAfter(index + 1, 1, view, closedUpTo, takeEnded)) {
      this.showDifferentIfStopped(index, stats, nowMs, events);
      return null;
    }
    if (this.nearlyMatched(index, stats) || !this.headsSayDifferent(index, stats)) {
      this.reveal(index, stats, nowMs, events);
      return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
    }
    this.markWord(index, 'wrong', nowMs, events);
    this.attempt++;
    return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
  }

  // Reading along, a different word said at the cursor is shown as soon as the learner stops, as a teacher stops them
  // there, instead of waiting for the words after it (owner, 2026-11-30: "بِرَبِّ الْفَلَقِ" for "بِرَبِّ النَّاسِ", then a
  // pause and back to the start, was not marked at all). Only a word's worth of sounds that the heads say is another word
  private showDifferentIfStopped(index: number, stats: WordStats, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (this.gate !== null || index !== this.cursor || word === undefined || word.optional || this.differentShown.has(index)) return;
    if (this.silenceSince(nowMs) < this.timing.breathPauseMs() || stats.heardIndexes.length < ADDED_WORD_MIN_UNITS) return;
    if (this.nearlyMatched(index, stats) || !this.headsSayDifferent(index, stats)) return;
    this.showDifferent(index, nowMs, events);
  }

  // Shows the word at the cursor as a different word said; a + after the word before it, from the same sounds, goes
  // (one slip, one mark)
  private showDifferent(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    const before = this.words[index - 1];
    if (word === undefined) return;
    this.differentShown.add(index);
    events.push({ type: 'differentSaid', wordKey: word.wordKey, part: word.part, index, atMs: nowMs });
    if (before === undefined || !this.addedAfter.delete(index - 1)) return;
    this.saidAgainSinceAdded.delete(index - 1);
    events.push({ type: 'addedCleared', afterWordKey: before.wordKey, atMs: nowMs });
  }

  // The hifz gate at the expected word (§11.1): a word said is scored at once and passes unless it is red; sounds that
  // are not the word, or a later word with this one left out, fail the try. Nothing after the expected word is walked:
  // after a fail the try's sounds are dropped and the learner says the word again
  private walkGateWord(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } | null {
    const stats = this.statsOf(view, index);
    if (stats.alignedHeard === 0) return this.gateGap(index, view, closedUpTo, nowMs, events);
    // A stutter is not a try: its sounds are dropped and the word is walked again on what follows
    const stutter = this.stutterIndexes(index, stats);
    if (stutter.length > 0) return { nextWord: Infinity, consumedHeard: stutter };
    // Only a word heard to its last sound (or up to a stop) can pass: half a word, then a pause, is a wrong try
    const saidAsStop = this.saidInStopForm(index, stats);
    const heardInFull = saidAsStop || (stats.lastUnit >= 0 && stats.lastUnit < view.alignment.endIndex) || this.saidUpToAStop(index, stats, view);
    const saidTheWord = saidAsStop || (heardInFull && (this.isMatched(index, stats) || this.nearlyMatched(index, stats) || !this.headsSayDifferent(index, stats)));
    if (!saidTheWord) return this.gateFail(index, this.soundsAreWord(stats.heardIndexes, index + 1) ? 'skipped' : 'differentWord', nowMs, events);
    this.takeHeard(index, stats);
    const judgement = this.gate?.judge(index, events) ?? null;
    if (judgement?.verdict === 'red') return this.gateFail(index, judgement.differentWord ? 'differentWord' : 'slip', nowMs, events);
    this.gatePass(index, nowMs, events);
    this.revealTaken(index, nowMs, events);
    return { nextWord: index + 1, consumedHeard: stats.heardIndexes };
  }

  // The path passed the expected word without hearing it: a later word said instead fails the try (skipped), once that
  // word is heard clearly; words the heads show were said, though not decoded, pass unscored
  private gateGap(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } | null {
    let next = index;
    while (next <= closedUpTo && this.statsOf(view, next).alignedHeard === 0) next++;
    if (next > closedUpTo || !this.isMatched(next, this.statsOf(view, next))) return null;
    if (!this.headsShowWords(index, next, view)) return this.gateFail(index, 'skipped', nowMs, events);
    for (let passed = index; passed < next; passed++) this.gatePass(passed, nowMs, events);
    this.revealUndecoded(index, next, nowMs, events);
    return { nextWord: next, consumedHeard: [] };
  }

  // In the hifz gate, true when the learner has paused after a word's worth of sounds (or the take ended) that completed
  // no word: neither the expected word nor a real repeat of earlier words. That utterance is one wrong try (§11.1). A
  // fragment shorter than a word (a hesitation) is not a try
  private endedWithoutAWord(view: WindowAlignment, nowMs: number, takeEnded: boolean): boolean {
    const quiet = takeEnded || this.silenceSince(nowMs) >= this.timing.breathPauseMs();
    if (!quiet || this.endReached || this.words[this.cursor]?.optional !== false || this.pending.length < ADDED_WORD_MIN_UNITS) return false;
    const completesAWord = view.stats.some((stats, slot) => {
      const index = view.start + slot;
      const heardToTheEnd = stats.lastUnit < view.alignment.endIndex || this.saidUpToAStop(index, stats, view) || this.saidInStopForm(index, stats);
      return stats.alignedHeard > 0 && heardToTheEnd && this.isMatched(index, stats);
    });
    return !completesAWord;
  }

  // True when the path stopped just before a word's final vowel and the word is otherwise matched: a word said up to a
  // stop, where the final vowel is not said (the Scorer then weighs its stopping form). Only a vowel: a final consonant
  // not heard yet is still settling, or was not said
  private saidUpToAStop(index: number, stats: WordStats, view: WindowAlignment): boolean {
    const word = this.words[index];
    const finalVowelOnly = stats.lastUnit + 1 - view.alignment.endIndex === 1 && this.gate?.isVowel(word?.units[word.units.length - 1] ?? -1) === true;
    if (stats.alignedHeard === 0 || !finalVowelOnly) return false;
    return this.isMatched(index, { ...stats, cost: stats.cost + deleteCostOf(undefined) });
  }

  // The pending indexes of a stutter at the start of a try in the hifz gate (§3.3): the word's opening said, then the
  // word again straight on from its first sound; [] when there is none. "ʾilā ʾilāha" (the owner's Al-Kahf 18:14) was
  // judged on "ʾilā" and failed as a slip. A word whose own sounds repeat its opening (سَلْسَبِيلًا) does not go on as
  // the word after the repeat ("sa-bīl", not "sa-l-sa"), so it is never taken for a stutter
  private stutterIndexes(index: number, stats: WordStats): number[] {
    const word = this.words[index];
    const firstIndex = stats.heardIndexes[0];
    if (word === undefined || firstIndex === undefined || word.units.length < STUTTER_MIN_UNITS) return [];
    for (let length = 1; length < word.units.length; length++) {
      const said = this.pending[firstIndex + length - 1];
      if (said === undefined || said.id !== word.units[length - 1]) return [];
      const again = this.pending[firstIndex + length];
      if (length >= 2 && again !== undefined && this.saysWordFrom(word, firstIndex + length) && !this.startsAfterPause(said, again)) {
        return Array.from({ length }, (_unused, offset) => firstIndex + offset);
      }
    }
    return [];
  }

  // True when the pending sounds from an index say the word from its first unit, as far as they have arrived (at least
  // its first two units)
  private saysWordFrom(word: TrackedWord, fromIndex: number): boolean {
    const available = Math.min(word.units.length, this.pending.length - fromIndex);
    if (available < 2) return false;
    for (let position = 0; position < available; position++) {
      if (this.pending[fromIndex + position]?.id !== word.units[position]) return false;
    }
    return true;
  }

  // True when the sounds laid on a word are its written stopping form, said in full and matched within τ_word: a stop at
  // tanwīn (أَسْفَارًۢا said "asfārā") or at ة leaves out a final consonant, which the final-vowel rule above does not
  // cover, so the hifz gate failed a correct stop as a different word (62:5, 2026-11-27). The Scorer then weighs the
  // stopping form as it does in read-along
  private saidInStopForm(index: number, stats: WordStats): boolean {
    const word = this.words[index];
    if (word === undefined || stats.heardIndexes.length === 0) return false;
    const stopForm = this.gate?.stopForm(word, this.words[index + 1]) ?? null;
    if (stopForm === null) return false;
    const heard = stats.heardIndexes.map((heardIndex) => ({ token: this.pending[heardIndex]?.id ?? -1, confidence: this.pending[heardIndex]?.confidence ?? 1 }));
    return this.isMatched(index, { ...stats, cost: wholeWordCost(stopForm, heard, this.costs), alignedHeard: heard.length });
  }

  // True when these heard sounds, all of them, are a word said from its first sound to its last within τ_word (the word
  // left out of a try is said in place of the expected one)
  private soundsAreWord(heardIndexes: readonly number[], wordIndex: number): boolean {
    const word = this.words[wordIndex];
    if (word === undefined || heardIndexes.length === 0) return false;
    const heard = heardIndexes.map((heardIndex) => ({ token: this.pending[heardIndex]?.id ?? -1, confidence: this.pending[heardIndex]?.confidence ?? 1 }));
    const cost = wholeWordCost(word.units, heard, this.costs);
    return this.isMatched(wordIndex, { cost, alignedHeard: heard.length, matched: 0, heardIndexes: [], firstUnit: 0, lastUnit: 0 });
  }

  // Records a passed try at a word (the reveal itself follows)
  private gatePass(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (this.gate === null || word === undefined) return;
    const tryNumber = this.gate.ladder.nextTryNumber(index);
    this.gate.ladder.pass(index);
    events.push({ type: 'gateTry', wordKey: word.wordKey, part: word.part, index, tryNumber, verdict: 'pass', atMs: nowMs });
  }

  // A failed try at the expected word (§11.2–§11.4): the word stays hidden and the try's sounds are dropped; the try
  // brings what the level gives for it on the help ladder (try again, a nudge, the word shown, the luqma). A wrong try
  // after a luqma shows the word and moves on, so nobody is stuck
  private gateFail(index: number, reason: GateFailReason, nowMs: number, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } {
    const word = this.words[index];
    if (this.gate === null || word === undefined) return { nextWord: Infinity, consumedHeard: [] };
    const outcome = this.gate.ladder.fail(index);
    events.push({ type: 'gateTry', wordKey: word.wordKey, part: word.part, index, tryNumber: outcome.tryNumber, verdict: 'fail', reason, triesLeft: outcome.triesLeft, atMs: nowMs });
    this.triedAndDropped = true;
    this.droppingTryUntilPause = this.pending[this.pending.length - 1]?.lastMs ?? null;
    this.lastProgressMs = nowMs;
    this.stuckLevel = 0;
    this.attempt++;
    if (outcome.moveOn) {
      events.push({ type: 'gateShown', wordKey: word.wordKey, part: word.part, index, atMs: nowMs });
      this.showHelped(index, nowMs, events);
    } else {
      this.giveHelp(index, outcome, nowMs, events);
    }
    return { nextWord: Infinity, consumedHeard: [] };
  }

  // A step of help at the expected word (§11.2): a nudge or the word shown stay on screen while the app waits for the
  // word; a luqma is the qari reciting it, after which the learner says it (or, in Strict, the session ends gently)
  private giveHelp(index: number, outcome: HelpOutcome, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (word === undefined || outcome.help === null) return;
    if (outcome.help !== 'luqma') {
      if (outcome.help === 'show') word.helped = true;
      events.push({ type: 'gateHelp', wordKey: word.wordKey, part: word.part, index, step: outcome.help, atMs: nowMs });
      return;
    }
    word.helped = true;
    this.giveLuqma(index, nowMs, events);
    if (!outcome.ends) return;
    events.push({ type: 'needsPractice', wordKey: word.wordKey, atMs: nowMs });
    events.push(...this.complete(nowMs));
  }

  // A luqma (§11.3): the word that brought it (and LUQMA_EXTRA_WORDS more of its ayah), recited by the qari; the words
  // after the first are shown and passed, the first waits for the learner to say it
  private giveLuqma(index: number, nowMs: number, events: WordEvent[]): void {
    const ayahIndex = this.words[index]?.ayahIndex;
    let last = index;
    while (last - index < LUQMA_EXTRA_WORDS && this.words[last + 1]?.ayahIndex === ayahIndex) last++;
    const wordKeys = this.words.slice(index, last + 1).map((word) => word.wordKey);
    events.push({ type: 'luqma', wordKeys, fromIndex: index, toIndex: last, atMs: nowMs });
  }

  // Shows a word the learner needed help with, and moves on past it (it has no saying of its own, so it is not scored)
  private showHelped(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (word === undefined) return;
    this.attempt++;
    word.state = 'revealed';
    word.helped = true;
    word.heard = [];
    word.attempt = this.attempt;
    events.push({ type: 'revealed', wordKey: word.wordKey, part: word.part, index, atMs: nowMs, corrected: false });
    this.advancePast(index, nowMs, events);
  }

  // "I said it right" (O6, §11.2): the last failed try at the expected word counts as passed, and the word is shown.
  // Returns the events, or none when the level or the last try does not allow it
  overrideLastFail(nowMs: number): WordEvent[] {
    const index = this.cursor;
    const word = this.words[index];
    if (this.gate === null || word === undefined || this.finished || !this.gate.ladder.canOverride(index)) return [];
    this.gate.ladder.override(index);
    const events: WordEvent[] = [{ type: 'gateOverride', wordKey: word.wordKey, part: word.part, index, atMs: nowMs }];
    this.attempt++;
    word.state = 'revealed';
    word.attempt = this.attempt;
    events.push({ type: 'revealed', wordKey: word.wordKey, part: word.part, index, atMs: nowMs, corrected: false });
    this.advancePast(index, nowMs, events);
    return events;
  }

  // The Hint button at the expected word (§11.2): one step up the help ladder (in Strict, the luqma that ends the session)
  hintAtCursor(nowMs: number): WordEvent[] {
    const index = this.cursor;
    if (this.gate === null || this.finished || this.words[index] === undefined) return [];
    const events: WordEvent[] = [];
    this.giveHelp(index, this.gate.ladder.hint(index), nowMs, events);
    return events;
  }

  // True when a word behind the cursor can be committed as said again. A restart matched to an ayah's first word, or to a
  // word showing a slip (a fix), waits until the words after it (up to the end of that ayah) confirm it, or the learner
  // stops (REPEAT_ANCHOR_WORDS); any other repeat, or garbled sound laid over an earlier word, is committed at once
  private repeatSettled(index: number, stats: WordStats, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean): boolean {
    const needsAnchor = this.words[index]?.isFirstOfAyah === true || this.showsSlip(index);
    if (!needsAnchor || !this.saidAgain(index, stats)) return true;
    if (takeEnded || this.silenceSince(nowMs) >= this.timing.breathPauseMs()) return true;
    for (let next = index + 1; next <= index + REPEAT_ANCHOR_WORDS; next++) {
      // Matched through to the end of its ayah: the ayah end anchors it as well as more words would
      if (this.words[next - 1]?.isLastOfAyah === true || next >= this.words.length) return true;
      if (next > closedUpTo || !this.isMatched(next, this.statsOf(view, next))) return false;
    }
    return true;
  }

  // A word behind the cursor heard again: a restart (no error), or the correction of a skipped or wrong word
  private handleRepeat(index: number, stats: WordStats, nowMs: number, events: WordEvent[], confirmed: boolean): void {
    const word = this.words[index];
    if (word === undefined) return;
    // A repeat behind the cursor is progress: a long restart of an ayah never raises a hint (#9)
    this.lastProgressMs = nowMs;
    this.stuckLevel = 0;
    const fixable = word.state === 'skipped' || word.state === 'wrong';
    if (fixable) {
      this.attempt++;
      word.state = 'revealed';
      word.corrected = true;
      word.attempt = this.attempt;
      const fixHeard = stats.heardIndexes.map((heardIndex) => this.pending[heardIndex]).filter((token) => token !== undefined);
      word.heard = withoutStutter(word.units, this.withOpening(word, stats.heardIndexes, fixHeard));
      events.push({ type: 'revealed', wordKey: word.wordKey, part: word.part, index, atMs: nowMs, corrected: true });
      this.noteSaid(index, nowMs, events);
      return;
    }
    if (!this.restartAnnounced) {
      this.restartAnnounced = true;
      this.attempt++;
      events.push({ type: 'restart', atWordKey: word.wordKey, atMs: nowMs });
    }
    // Every revealed word said again keeps its newest saying; the Scorer judges it like a first saying, and a marked
    // word's mark goes only if the new saying scores better (retakeOutcome)
    if (word.state === 'revealed' && this.recordRetake(word, stats, confirmed)) this.noteSaid(index, nowMs, events);
  }

  // A revealed word said again in a restart keeps its newest saying, so a slip can be corrected by repeating the ayah.
  // Returns false when nothing was heard for it
  private recordRetake(word: TrackedWord, stats: WordStats, confirmed: boolean): boolean {
    const heard = stats.heardIndexes.map((heardIndex) => this.pending[heardIndex]).filter((token) => token !== undefined);
    if (heard.length === 0) return false;
    word.retakeConfirmed = confirmed;
    word.heard = withoutStutter(word.units, this.withOpening(word, stats.heardIndexes, heard));
    word.attempt = this.attempt;
    word.retaken = true;
    return true;
  }

  // True when a repeat is confirmed: the words after it are matched (REPEAT_ANCHOR_WORDS, up to the end of its ayah), or
  // the learner stopped after it. Only a confirmed repeat may make a word's verdict worse (instant scoring): "بِئْسَ مَثَلُ"
  // heard as "sa mathalu" was taken for a repeat of كَمَثَلِ (62:5, #59) with ٱلْحِمَارِ never following, and scored it red
  private repeatConfirmed(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean): boolean {
    if (takeEnded || this.silenceSince(nowMs) >= this.timing.breathPauseMs()) return true;
    for (let next = index + 1; next <= index + REPEAT_ANCHOR_WORDS; next++) {
      if (this.words[next - 1]?.isLastOfAyah === true || next >= this.words.length) return true;
      if (next > closedUpTo || !this.isMatched(next, this.statsOf(view, next))) return false;
    }
    return true;
  }

  // Words the path passed without hearing: optional prefixes pass silently; up to 2 required words are a local skip
  // and need 2 matched words after them; more is an ayah jump and needs 3 (§3.3)
  private handleGap(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } | null {
    let next = index;
    while (next <= closedUpTo && this.statsOf(view, next).alignedHeard === 0) next++;
    const required = this.requiredWordsBetween(index, next);
    if (required === 0) {
      this.passOptionalWords(index, next, nowMs, events);
      return { nextWord: next, consumedHeard: [] };
    }
    const anchor = required <= MAX_LOCAL_SKIP ? LOCAL_SKIP_ANCHOR_WORDS : AYAH_JUMP_ANCHOR_WORDS;
    if (!this.confirmedSoonAfter(next, anchor, view, closedUpTo, takeEnded)) return null;
    if (this.headsShowWords(index, next, view) || !this.isMatched(next, this.statsOf(view, next))) {
      this.revealUndecoded(index, next, nowMs, events);
      return { nextWord: next, consumedHeard: [] };
    }
    if (required > MAX_LOCAL_SKIP) {
      events.push({ type: 'ayahSkipped', fromWordKey: this.words[index]?.wordKey ?? '', toWordKey: this.words[next - 1]?.wordKey ?? '', atMs: nowMs });
    }
    for (let skipped = index; skipped < next; skipped++) {
      if (this.words[skipped]?.optional) this.passOptionalWords(skipped, skipped + 1, nowMs, events);
      else this.markWord(skipped, 'skipped', nowMs, events);
    }
    this.attempt++;
    return { nextWord: next, consumedHeard: [] };
  }

  // Before the learner's first word, the path leaving the first words unheard and beginning at a later ayah's first word:
  // the learner began there (#61). Once three words there are matched (or the take ends), the ayahs before it are left
  // unrecited, with no mark; null waits for them; 'not here' when the path does not begin at an ayah's first word
  private beginLater(index: number, view: WindowAlignment, closedUpTo: number, nowMs: number, takeEnded: boolean, events: WordEvent[]): { nextWord: number; consumedHeard: number[] } | null | 'not here' {
    let next = index;
    while (next <= closedUpTo && this.statsOf(view, next).alignedHeard === 0) next++;
    if (next > closedUpTo) return null;
    if (this.words[next]?.isFirstOfAyah !== true || this.requiredWordsBetween(index, next) === 0) return 'not here';
    if (!this.confirmedAfter(next, AYAH_JUMP_ANCHOR_WORDS, view, closedUpTo, takeEnded)) return null;
    for (let passed = index; passed < next; passed++) {
      const word = this.words[passed];
      if (word?.optional === true) this.passOptionalWords(passed, passed + 1, nowMs, events);
      else if (word !== undefined && word.state === 'hidden') word.state = 'notRecited';
    }
    this.cursor = Math.max(this.cursor, next);
    this.attempt++;
    return { nextWord: next, consumedHeard: [] };
  }

  // (handleGap also reveals the gap without marking it when the word right after it was heard but garbled: the model
  // heard something there and may have given the skipped word's sounds to it, as with ءَامَنَ ٱلرَّسُولُ in 2:285)
  // True when the heads say the gap words were said in the time between the last revealed word and the next heard one
  private headsShowWords(from: number, to: number, view: WindowAlignment): boolean {
    const nextHeard = this.pending[this.statsOf(view, to).heardIndexes[0] ?? -1];
    const previous = this.lastRevealedHeard;
    if (nextHeard === undefined || this.timing.gapEvidence === undefined) return false;
    if (previous !== null && previous.take !== nextHeard.take) return false;
    const fromMs = previous === null ? nextHeard.firstMs - 2 * this.timing.breathPauseMs() : previous.lastMs + TOKEN_FRAME_MS;
    const units = this.words.slice(from, to).flatMap((word) => (word.optional ? [] : word.units));
    const evidence = this.timing.gapEvidence(fromMs, nextHeard.firstMs, units);
    return evidence !== null && evidence > GAP_PRESENT_LLR;
  }

  // Reveals words the model heard but did not decode. They have no tokens, so they are not scored; never red
  private revealUndecoded(from: number, to: number, nowMs: number, events: WordEvent[]): void {
    this.attempt++;
    for (let index = from; index < to; index++) {
      const word = this.words[index];
      if (word === undefined) continue;
      word.state = 'revealed';
      word.heard = [];
      word.attempt = this.attempt;
      events.push({ type: 'revealed', wordKey: word.wordKey, part: word.part, index, atMs: nowMs, corrected: false });
      this.advancePast(index, nowMs, events);
    }
    this.attempt++;
  }

  // True when, after a gap, `count` words in a row are closed and matched, starting at most UNMATCHED_BEFORE_ANCHOR words
  // after `from`: a word heard badly right after a skip must not hold the skip open (the words after it are handled on
  // their own once the gap is settled)
  private confirmedSoonAfter(from: number, count: number, view: WindowAlignment, closedUpTo: number, takeEnded: boolean): boolean {
    for (let start = from; start <= from + UNMATCHED_BEFORE_ANCHOR; start++) {
      if (this.confirmedAfter(start, count, view, closedUpTo, takeEnded)) return true;
    }
    return false;
  }

  // True when `count` words from `from` are closed and matched, or the session or an ayah ends cleanly before that
  private confirmedAfter(from: number, count: number, view: WindowAlignment, closedUpTo: number, takeEnded: boolean): boolean {
    for (let index = from; index < from + count; index++) {
      if (index >= this.words.length) return true;
      if (index > closedUpTo || !this.isMatched(index, this.statsOf(view, index))) return false;
      const endsAyah = this.words[index]?.isLastOfAyah === true;
      if (endsAyah && (takeEnded || index === closedUpTo)) return true;
    }
    return true;
  }

  // Reveals a word in neutral ink and moves the cursor past it
  private reveal(index: number, stats: WordStats, nowMs: number, events: WordEvent[]): void {
    this.takeHeard(index, stats);
    this.revealTaken(index, nowMs, events);
  }

  // Gives a word the heard tokens the path laid on it, starting a new attempt after a breath pause
  private takeHeard(index: number, stats: WordStats): void {
    const word = this.words[index];
    if (word === undefined) return;
    const heard = stats.heardIndexes.map((heardIndex) => this.pending[heardIndex]).filter((token) => token !== undefined);
    const first = heard[0];
    if (first !== undefined && this.lastRevealedHeard !== null && this.startsAfterPause(this.lastRevealedHeard, first)) this.attempt++;
    word.heard = withoutStutter(word.units, this.withOpening(word, stats.heardIndexes, heard));
    word.attempt = this.attempt;
  }

  // A saying the path started after the word's opening: the sounds just before it, when they are exactly the word's
  // missing first units, follow straight on, and no other word holds them, are its own. Said again from the start
  // ("ʾilā ʾilāha", the owner's Al-Kahf 18:14), the repeat was given only "lāha" and the word was red for a "missing ء
  // and i"
  private withOpening(word: TrackedWord, heardIndexes: readonly number[], heard: HeardToken[]): HeardToken[] {
    const first = heard[0];
    const firstPending = heardIndexes[0];
    if (first === undefined || firstPending === undefined) return heard;
    const missing = word.units.slice(0, OPENING_SEARCH_UNITS).indexOf(first.id);
    if (missing <= 0) return heard;
    // The sounds just before the saying: still waiting, or already given to this word's earlier saying
    const earlier = [...word.heard, ...this.pending.slice(0, firstPending)].filter((token) => token.firstMs < first.firstMs).sort((one, other) => one.firstMs - other.firstMs);
    const before = earlier.slice(-missing);
    if (before.length < missing) return heard;
    const isOpening = before.every((token, position) => token.id === word.units[position]);
    const last = before[before.length - 1];
    const straightOn = last !== undefined && !this.startsAfterPause(last, first);
    const heldElsewhere = before.some((token) => this.words.some((other) => other !== word && other.heard.includes(token)));
    return isOpening && straightOn && !heldElsewhere ? [...before, ...heard] : heard;
  }

  // Reveals a word whose heard tokens are taken, and moves the cursor past it
  private revealTaken(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (word === undefined) return;
    word.state = 'revealed';
    this.lastRevealedHeard = word.heard[word.heard.length - 1] ?? this.lastRevealedHeard;
    // A word shown as a different word said, now said right, is a fix
    const fixed = this.differentShown.delete(index);
    if (fixed) word.corrected = true;
    events.push({ type: 'revealed', wordKey: word.wordKey, part: word.part, index, atMs: nowMs, corrected: fixed });
    this.noteSaid(index, nowMs, events);
    this.advancePast(index, nowMs, events);
  }

  // True when the gap between two heard tokens is a breath pause or a take break
  private startsAfterPause(previous: HeardToken, next: HeardToken): boolean {
    return previous.take !== next.take || next.firstMs - (previous.lastMs + TOKEN_FRAME_MS) >= this.timing.breathPauseMs();
  }

  // Marks a required word skipped or wrong (red) and moves the cursor past it
  private markWord(index: number, state: 'skipped' | 'wrong', nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    if (word === undefined) return;
    word.state = state;
    this.differentShown.delete(index);
    events.push({ type: state, wordKey: word.wordKey, part: word.part, index, atMs: nowMs });
    this.advancePast(index, nowMs, events);
  }

  // Lets optional prefix words go by: a skipped surah Bismillah is an info note, never red (§7)
  private passOptionalWords(from: number, to: number, nowMs: number, events: WordEvent[]): void {
    for (let index = from; index < to; index++) {
      const word = this.words[index];
      if (word === undefined) continue;
      word.state = 'prefixSkipped';
      if (word.ayahKind === 'bismillah' && word.scored && !this.announcedPrefixes.has(word.ayahIndex)) {
        this.announcedPrefixes.add(word.ayahIndex);
        events.push({ type: 'prefixSkipped', ayahKey: word.ayahKey, atMs: nowMs });
      }
    }
    this.cursor = Math.max(this.cursor, to);
  }

  // Moves the cursor past a word, closing its ayah when it ends. Past the last word the session waits for the learner
  // to stop (isQuietAtEnd) instead of completing at once, so a slip in the last ayahs can still be fixed by saying it again
  private advancePast(index: number, nowMs: number, events: WordEvent[]): void {
    const word = this.words[index];
    this.cursor = Math.max(this.cursor, index + 1);
    this.lastProgressMs = nowMs;
    this.stuckLevel = 0;
    this.restartAnnounced = false;
    if (word?.isLastOfAyah && word.ayahKind === 'ayah') events.push({ type: 'ayahComplete', ayahKey: word.ayahKey, atMs: nowMs });
    if (this.cursor >= this.words.length) this.endReached = true;
  }

  // Ends the session for good: nothing heard after this changes it
  private complete(nowMs: number): WordEvent[] {
    this.finished = true;
    this.pending = [];
    return [{ type: 'sessionComplete', atMs: nowMs }];
  }

  // Inserted runs of 3+ units between committed words that are not a repeat or stutter of nearby text
  private reportAddedWords(view: WindowAlignment, consumedHeard: number, events: WordEvent[]): void {
    for (const gap of view.gaps) {
      if (gap.afterSlot < 0) continue;
      const inside = gap.heardIndexes.filter((heardIndex) => heardIndex <= consumedHeard);
      for (const utterance of this.splitAtPauses(inside)) {
        if (utterance.length >= ADDED_WORD_MIN_UNITS && !this.isRepeatOfNearbyText(utterance) && !this.shownAsDifferent(view.start + gap.afterSlot)) events.push(this.addedEvent(view.start + gap.afterSlot, utterance));
      }
    }
  }

  // Heard units the path laid over an earlier word without matching it: not a repeat, so an added word if long enough
  private reportAddedRun(heardIndexes: number[], events: WordEvent[]): void {
    for (const utterance of this.splitAtPauses(heardIndexes)) {
      if (utterance.length >= ADDED_WORD_MIN_UNITS && !this.isRepeatOfNearbyText(utterance) && !this.shownAsDifferent(this.cursor - 1)) events.push(this.addedEvent(this.cursor - 1, utterance));
    }
  }

  // Splits pending units into stretches of continuous speech: an added word is said in one go, not across a pause
  private splitAtPauses(heardIndexes: number[]): number[][] {
    const stretches: number[][] = [];
    for (const heardIndex of heardIndexes) {
      const current = stretches[stretches.length - 1];
      const previous = this.pending[current?.[current.length - 1] ?? -1];
      const token = this.pending[heardIndex];
      const continues = current !== undefined && previous !== undefined && token !== undefined && token.firstMs - (previous.lastMs + TOKEN_FRAME_MS) < this.timing.breathPauseMs();
      if (continues) current.push(heardIndex);
      else stretches.push([heardIndex]);
    }
    return stretches;
  }

  // True when the word after this one is already shown as a different word said: the sounds are that slip, not a word
  // added (one slip, one mark)
  private shownAsDifferent(afterIndex: number): boolean {
    return afterIndex === this.cursor - 1 ? this.differentShown.has(this.cursor) : this.differentShown.has(afterIndex + 1);
  }

  // The `added` event for some pending units, placed after the word at the given index
  private addedEvent(afterIndex: number, heardIndexes: number[]): WordEvent {
    const afterWord = this.words[afterIndex];
    if (afterWord !== undefined) {
      this.addedAfter.add(afterIndex);
      this.saidAgainSinceAdded.delete(afterIndex);
    }
    const atMs = this.pending[heardIndexes[heardIndexes.length - 1] ?? 0]?.lastMs ?? 0;
    return { type: 'added', afterWordKey: afterWord?.wordKey ?? null, units: heardIndexes.map((heardIndex) => this.pending[heardIndex]?.id ?? -1), atMs };
  }

  // A word was said (revealed, fixed or said again). The latest saying counts: a word with something added after it,
  // said again and then followed by its next word, loses the mark ("بِرَبِّ ٱلْفَلَقِ", then back to "بِرَبِّ ٱلنَّاسِ",
  // the owner's An-Nās take, 2026-11-30: the + stayed on بِرَبِّ after the fix)
  private noteSaid(index: number, nowMs: number, events: WordEvent[]): void {
    if (this.addedAfter.has(index)) this.saidAgainSinceAdded.add(index);
    const before = index - 1;
    const beforeWord = this.words[before];
    if (beforeWord === undefined || !this.saidAgainSinceAdded.has(before)) return;
    this.addedAfter.delete(before);
    this.saidAgainSinceAdded.delete(before);
    events.push({ type: 'addedCleared', afterWordKey: beforeWord.wordKey, atMs: nowMs });
  }

  // True when the inserted units closely match some stretch of the words around the cursor (a stutter or restart)
  private isRepeatOfNearbyText(heardIndexes: number[], wordsBehind = WINDOW_WORDS_BEHIND): boolean {
    const nearby: ExpectedUnit[] = [];
    const from = Math.max(0, this.cursor - wordsBehind);
    const to = Math.min(this.words.length, this.cursor + 2);
    for (let index = from; index < to; index++) {
      for (const token of this.words[index]?.units ?? []) nearby.push({ token, wordSlot: index - from });
    }
    const heard = heardIndexes.map((heardIndex) => ({ token: this.pending[heardIndex]?.id ?? -1, confidence: this.pending[heardIndex]?.confidence ?? 1 }));
    const alignment = alignToWindow(nearby, heard, this.costs, () => 0);
    const matchedShare = alignment.steps.filter((step) => step.kind === 'match').length / heard.length;
    return alignment.cost / heard.length <= REPEAT_MATCH_COST || matchedShare >= REPEAT_MATCHED_SHARE;
  }

  // Drops pending tokens that fit no word once the reciter has gone quiet (or the take ended), and caps the backlog
  private dropUnfitUtterance(nowMs: number, takeEnded: boolean, events: WordEvent[]): void {
    if (!takeEnded && this.silenceSince(nowMs) < this.timing.breathPauseMs()) return;
    // In the hifz gate, a word's worth of sounds that fits nothing is a wrong try at the expected word (§11.1)
    const expected = this.words[this.cursor];
    const allHeard = this.pending.map((_, heardIndex) => heardIndex);
    const triedAWord = this.gate !== null && !this.endReached && expected?.optional === false && allHeard.length >= ADDED_WORD_MIN_UNITS && !this.isRepeatOfNearbyText(allHeard);
    const saidInstead = this.gate === null && this.saidInsteadOfCursor(allHeard);
    this.pending = [];
    if (saidInstead) this.showDifferent(this.cursor, nowMs, events);
    if (!triedAWord) return;
    this.gateFail(this.cursor, 'differentWord', nowMs, events);
    this.triedAndDropped = false;
  }

  // Reading along, sounds that fit no word and are dropped are a different word said where the cursor's word is
  // expected (shown at once, owner 2026-11-30: "بِرَبِّ الْفَلَقِ" for "بِرَبِّ النَّاسِ" was dropped without a mark), when
  // they are about a word long and follow straight on from the last word revealed: talk or a noise after a pause is not
  // a try at the word
  private saidInsteadOfCursor(heardIndexes: number[]): boolean {
    const expected = this.words[this.cursor];
    if (this.endReached || expected === undefined || expected.optional || this.differentShown.has(this.cursor) || this.lastRevealedHeard === null) return false;
    if (heardIndexes.length < ADDED_WORD_MIN_UNITS || heardIndexes.length > expected.units.length + SAID_INSTEAD_EXTRA_UNITS) return false;
    const first = this.pending[heardIndexes[0] ?? -1];
    if (first === undefined || this.startsAfterPause(this.lastRevealedHeard, first)) return false;
    return !this.isRepeatOfNearbyText(heardIndexes);
  }

  // Each further T_stuck without progress, the clock starting after a breath pause (§3.4): reading along, a stuck{level}
  // for the hint ladder; in the hifz gate, the help the level gives for that much silence (§11.2)
  private checkStuck(nowMs: number, events: WordEvent[]): void {
    if (this.endReached || this.lastProgressMs === null) return;
    const idleMs = nowMs - this.lastProgressMs - this.timing.breathPauseMs();
    const level = Math.floor(idleMs / this.timing.stuckMs());
    if (level <= this.stuckLevel) return;
    this.stuckLevel = level;
    if (this.gate !== null) {
      this.giveHelp(this.cursor, this.gate.ladder.silence(this.cursor, level), nowMs, events);
      return;
    }
    events.push({ type: 'stuck', wordKey: this.words[this.cursor]?.wordKey ?? '', level, atMs: nowMs });
  }

  // True unless the heads say the sounds laid over the word are the word after all: the greedy text is not evidence
  // (Quran Lab), so a different word needs the decoded sounds to fit clearly better than the word (§3.3). Without heads
  // the greedy tokens decide, as before
  private headsSayDifferent(index: number, stats: WordStats): boolean {
    const heard = stats.heardIndexes.map((heardIndex) => this.pending[heardIndex]).filter((token) => token !== undefined);
    return this.timing.isDifferentWord?.(heard, this.words[index]?.units ?? []) ?? true;
  }

  // True when at least half of a word's sounds were heard exactly: the word was said, heard imperfectly
  private nearlyMatched(index: number, stats: WordStats): boolean {
    if (this.words[index]?.optional === true) return false;
    const length = this.words[index]?.units.length ?? 1;
    return stats.matched / length >= NEAR_MATCH_SHARE;
  }

  // True when sounds laid over a word behind the cursor are that word said again. Any word: matched by sound (τ_word).
  // A word showing a slip, reading along: also when the model's heads are not sure the sounds are another word (the
  // test that keeps a word from being marked different reading forward), so a correct repeat the decoder spelled a
  // little off still reaches the word. Placing a repeat judges nothing: the Scorer then scores it like a first saying,
  // with the look-alike check, and a mark goes only if the new saying scores better (owner, 2026-11-27)
  private saidAgain(index: number, stats: WordStats): boolean {
    if (stats.alignedHeard === 0) return false;
    if (this.isMatched(index, stats)) return true;
    if (this.gate !== null || !this.showsSlip(index)) return false;
    return !this.headsSayDifferent(index, stats);
  }

  // A word is matched when its share of the path costs at most τ_word: 0.45 for words of 4 units or fewer, else 0.35
  private isMatched(index: number, stats: WordStats): boolean {
    const length = this.words[index]?.units.length ?? 1;
    const tolerance = length <= SHORT_WORD_UNITS ? SHORT_WORD_TOLERANCE : LONG_WORD_TOLERANCE;
    return stats.alignedHeard > 0 && stats.cost / length <= tolerance;
  }

  // The path's stats for a session word (an empty record for words outside the window)
  private statsOf(view: WindowAlignment, index: number): WordStats {
    return view.stats[index - view.start] ?? { cost: Infinity, alignedHeard: 0, matched: 0, heardIndexes: [], firstUnit: -1, lastUnit: -1 };
  }
}

// A word's sounds without a stutter in front (§3.3: the last complete attempt counts, the stutter is reported as
// nothing): the word's opening said, then the whole word again ("ʾilā ʾilāha", the owner's Al-Kahf 18:14, red for a
// "missing ء and i" because both sayings were scored as one). Cut only when what is cut off is exactly the word's
// opening and what is left is still the whole word (at most one sound short), so a word whose own sounds repeat its
// opening (سَلْسَبِيلًا) is never cut. Repeated stutters are all dropped
function withoutStutter(units: readonly number[], heard: HeardToken[]): HeardToken[] {
  if (heard.length <= units.length || units.length < STUTTER_MIN_UNITS) return heard;
  for (let start = 1; start + units.length - 1 <= heard.length; start++) {
    const opensAgain = heard[start]?.id === units[0] && heard[start + 1]?.id === units[1];
    const cutIsOpening = start <= units.length && heard.slice(0, start).every((token, position) => token.id === units[position]);
    if (opensAgain && cutIsOpening) return withoutStutter(units, heard.slice(start));
  }
  return heard;
}

// The cost of saying exactly these heard units for a word: a global alignment, from both first units to both last ones
function wholeWordCost(expected: readonly number[], heard: readonly HeardUnit[], costs: AlignmentCosts): number {
  let previous = new Float64Array(heard.length + 1);
  heard.forEach((unit, column) => {
    previous[column + 1] = (previous[column] ?? 0) + costs.insert(unit);
  });
  for (let row = 1; row <= expected.length; row++) {
    const current = new Float64Array(heard.length + 1);
    current[0] = row * deleteCostOf(undefined);
    for (let column = 1; column <= heard.length; column++) {
      const unit = heard[column - 1] as HeardUnit;
      const token = expected[row - 1] ?? -1;
      const pair = token === unit.token ? 0 : costs.substitute(token, unit);
      const diagonal = (previous[column - 1] ?? Infinity) + pair;
      const deletion = (previous[column] ?? Infinity) + deleteCostOf(undefined);
      current[column] = Math.min(diagonal, deletion, (current[column - 1] ?? Infinity) + costs.insert(unit));
    }
    previous = current;
  }
  return previous[heard.length] ?? Infinity;
}

// Every reference word of the session in reading order, with its ayah and position flags
// The units the Tracker aligns for one word. An ayah-first hamzat al-waṣl word comes in ibtidāʾ form (ء + vowel first),
// and those two units may be dropped when the learner joins it to the previous ayah; a mid-ayah one comes in waṣl
// form, and a learner starting on it after a pause adds ء + vowel, so they are offered as optional units
function trackingUnits(word: TrackedWord, ibtida: IbtidaTokens): { token: number; deleteCost: number }[] {
  const required = word.units.map((token) => ({ token, deleteCost: 1 }));
  if (!word.startsWithHamzatWasl) return required;
  if (word.isFirstOfAyah && ibtida.startsWithGlottalVowel(word.units)) {
    return required.map((unit, position) => (position < 2 ? { ...unit, deleteCost: OPTIONAL_UNIT_COST } : unit));
  }
  if (word.isFirstOfAyah) return required;
  return [...ibtida.prefix.map((token) => ({ token, deleteCost: OPTIONAL_UNIT_COST })), ...required];
}

function layOutWords(ayahs: readonly SessionAyahInput[]): TrackedWord[] {
  const words: TrackedWord[] = [];
  ayahs.forEach((ayah, ayahIndex) => {
    ayah.words.forEach((input, position) => {
      words.push({
        index: words.length,
        wordKey: input.wordKey,
        part: input.part,
        partCount: input.partCount,
        ayahIndex,
        ayahKey: ayah.key,
        ayahKind: ayah.kind,
        optional: ayah.optional,
        scored: ayah.scored,
        units: input.units,
        startsWithHamzatWasl: input.startsWithHamzatWasl ?? false,
        isFirstOfAyah: position === 0,
        isLastOfAyah: position === ayah.words.length - 1,
        ending: input.text === undefined ? null : readWrittenEnding(input.text),
        lookalikes: input.lookalikes ?? [],
        state: 'hidden',
        corrected: false,
        heard: [],
        attempt: -1,
        retaken: false,
        retakeConfirmed: false,
        helped: false,
      });
    });
  });
  return words;
}

// Per window word: the cost of its units on the path, the heard units paired with it (inserted units inside the word
// count towards it), and its unit range; plus the heard units inserted between words
function summarizeAlignment(alignment: Alignment, expected: readonly ExpectedUnit[], slotCount: number): { stats: WordStats[]; gaps: GapInsertion[] } {
  const stats: WordStats[] = Array.from({ length: slotCount }, () => ({ cost: 0, alignedHeard: 0, matched: 0, heardIndexes: [], firstUnit: -1, lastUnit: -1 }));
  expected.forEach((unit, unitIndex) => {
    const slot = stats[unit.wordSlot];
    if (slot === undefined) return;
    if (slot.firstUnit < 0) slot.firstUnit = unitIndex;
    slot.lastUnit = unitIndex;
    if (unitIndex < alignment.startIndex && unitIndex >= 0) slot.cost += deleteCostOf(unit);
  });
  const gaps: GapInsertion[] = [];
  const steps = alignment.steps;
  steps.forEach((step, stepIndex) => {
    if (step.kind !== 'insert') {
      addStepToWord(stats, expected, step.expectedIndex, step.kind === 'delete' ? -1 : step.heardIndex, step.cost);
      if (step.kind === 'match') {
        const slot = stats[expected[step.expectedIndex]?.wordSlot ?? -1];
        if (slot !== undefined) slot.matched++;
      }
      return;
    }
    const before = slotOfNeighbour(steps, expected, stepIndex, -1);
    const after = slotOfNeighbour(steps, expected, stepIndex, 1);
    if (before >= 0 && before === after) addStepToWord(stats, expected, -1, step.heardIndex, step.cost, before);
    else addToGap(gaps, before, step.heardIndex);
  });
  return { stats, gaps };
}

// Adds one step's cost (and heard unit) to the word that owns the expected unit, or to an explicit slot
function addStepToWord(stats: WordStats[], expected: readonly ExpectedUnit[], expectedIndex: number, heardIndex: number, cost: number, slotOverride = -1): void {
  const slot = slotOverride >= 0 ? slotOverride : (expected[expectedIndex]?.wordSlot ?? -1);
  const target = stats[slot];
  if (target === undefined) return;
  target.cost += cost;
  if (heardIndex >= 0) {
    target.heardIndexes.push(heardIndex);
    if (slotOverride < 0) target.alignedHeard++;
  }
}

// The word slot of the nearest non-insert step before (direction −1) or after (+1) a step, or −1
function slotOfNeighbour(steps: readonly Alignment['steps'][number][], expected: readonly ExpectedUnit[], from: number, direction: number): number {
  for (let index = from + direction; index >= 0 && index < steps.length; index += direction) {
    const step = steps[index];
    if (step !== undefined && step.kind !== 'insert') return expected[step.expectedIndex]?.wordSlot ?? -1;
  }
  return -1;
}

// Groups consecutive inserted heard units between the same two words
function addToGap(gaps: GapInsertion[], afterSlot: number, heardIndex: number): void {
  const last = gaps[gaps.length - 1];
  if (last !== undefined && last.afterSlot === afterSlot && (last.heardIndexes[last.heardIndexes.length - 1] ?? -2) === heardIndex - 1) {
    last.heardIndexes.push(heardIndex);
    return;
  }
  gaps.push({ afterSlot, heardIndexes: [heardIndex] });
}

// The first window slot the path touches (where it starts)
function firstSlotOnPath(view: WindowAlignment): number {
  const slot = view.stats.findIndex((stats) => stats.lastUnit >= view.alignment.startIndex);
  return slot < 0 ? view.stats.length : slot;
}

// The last window slot with a heard unit paired with it (match or substitution), or −1
function lastSlotWithHeard(view: WindowAlignment): number {
  let last = -1;
  view.stats.forEach((stats, slot) => {
    if (stats.alignedHeard > 0) last = slot;
  });
  return last;
}
