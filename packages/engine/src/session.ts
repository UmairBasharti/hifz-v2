// One practice session (ARCHITECTURE §4.5): many takes over a surah or range. The Tracker follows the learner chunk by
// chunk; when a take finishes, every run of words recited in one go is scored on that take's heads, and Pace learns the
// ḥaraka from the run. Deterministic and synchronous: the same chunks always give the same events.
import type { Calibration } from './calibration.ts';
import { sitePresetFor, VERY_SURE_WORD_PRESET } from './calibration.ts';
import { prepareCtcFrames, sequenceLogP } from './ctc.ts';
import type { CtcFrames, CtcHead } from './ctc.ts';
import type { AlignmentCosts } from './alignment.ts';
import { buildAlignmentCosts } from './alignment.ts';
import { PaceEstimator } from './pace.ts';
import { LOOKALIKE_MIN_STEM_UNITS, nearbyLookalike, withOwnEnding, wordStem } from './lookalikes.ts';
import { decideWord, ONSET_UNITS, redLevels } from './policy.ts';
import type { PolicyInput } from './policy.ts';
import { prepareHeads, replacementGain, scoreSegment } from './scorer.ts';
import type { ScoredWordSpan, ScoringHeads, WordEvidence } from './scorer.ts';
import { HifzLadder } from './gate.ts';
import type { HifzLevel } from './gate.ts';
import { forcedAlignSpans } from './timing.ts';
import { ibtidaTokensFor, Tracker } from './tracker.ts';
import type { HeardToken, TrackedWord } from './tracker.ts';
import type { SessionAyahInput, SettledChunk, SdkToken, SiteFinding, Strictness, Tempo, WordEvent, WordVerdict } from './types.ts';
import { waqfVariants, waslEndVariants, waslStartVariants, writtenJoinedEndings, writtenStopForm } from './variants.ts';
import { idsFromNames, isRecitationUnit, isShortVowel, isVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';

// The heads a take's scoring reads (session.finish() in the SDK); timing feeds Pace and may be absent
export interface TakeHeads {
  logProbs: CtcHead;
  inter1: CtcHead;
  timing: CtcHead | null;
}

// Everything a session needs up front
export interface SessionConfig {
  vocabulary: Vocabulary;
  calibration: Calibration;
  context?: string;
  strictness: Strictness;
  tempo: Tempo;
  ayahs: SessionAyahInput[];
  // The hifz gate (words hidden, ALIGNMENT_ENGINE §11): wait at the expected word and judge each try at the word
  gate?: { level: HifzLevel };
  // Read-along scoring (§3.5). 'instant' (the default, owner 2026-11-27: "behave like a teacher"): each word is scored
  // the moment the Tracker places it, with up to two words before it as context, and every saying counts, the latest
  // replacing the last (a grey one never does). 'settled': a run is scored once the words after it are placed, and a
  // repeat only ever improves a mark (engine 0.2.x)
  scoring?: 'instant' | 'settled';
}

// The scoring result kept for each scored word (the session summary and the harness report read these)
export interface WordResult {
  index: number;
  // The attempt (run of words said in one go) this result scored
  attempt: number;
  wordKey: string;
  part: number;
  verdict: WordVerdict;
  wordScore: number;
  bestEdit: WordEvidence['bestEdit'];
  findings: SiteFinding[];
  shown: SiteFinding[];
  meanConfidence: number;
  // The best look-alike word tested (§5.4) and its fused LLR, when the word has any
  lookalike: { units: number[]; llr: number } | null;
  // Red because a look-alike word explains it best (the word heard instead is lookalike.units)
  differentWord: boolean;
}

const FOREIGN_SPEECH_MS = 600;
const SCORING_PAD_MS = 160;
const TOKEN_FRAME_MS = 40;
const JOIN_MAX_GAP_MS = 1500;
// After the last word, how much longer than a breath pause the session keeps listening while a possible slip the learner
// can still reach is showing: time to read the note and say that ayah again before the summary
const RETAKE_HOLD_MS = 2500;
// Live scoring of a long run in pieces (2026-11-21, owner: a red mark on an ayah's first word came 2–3 lines later, since
// a run is the whole ayah). Words at least LOOKAHEAD_WORDS behind the cursor are scored once there are PIECE_MIN_WORDS
// of them, with CONTEXT_WORDS of the same run on each side, so a piece's edges are scored with their real neighbours
const PIECE_MIN_WORDS = 4;
const LOOKAHEAD_WORDS = 2;
const CONTEXT_WORDS = 2;
// No scoring call covers more than this many words (plus context), so its cost never grows with the ayah: the cost of
// one call grows with the square of its length (ALIGNMENT_ENGINE §5.1, MASTER_PLAN #11)
const MAX_PIECE_WORDS = 8;
// Inside a run, a word is scored in its stopping form only when that fits at least this much better (fused nats): a
// stop can be too short for the breath-pause threshold, but a stopping form must not explain away a real slip (§6.2,
// §6.3). An engine constant, not a calibration value
const STOP_GAIN_NATS = 2;
// The timing head holds a sound the CTC heads give no token for until it ends (a madd, a ghunna). A sound is still being
// heard while its best class is not blank, through dips of at most HELD_DIP_MS (one 20 ms frame inside a hold in the
// owner's recordings; silence shows blank as the best class at once). Engine constants, measured 2026-11-27
const HELD_DIP_MS = 100;
// No hold lasts longer than this (a 6-count madd lāzim is about 1.8 s even when slow), so noise the timing head may take
// for a sound can never keep the session from noticing a pause
const HELD_MAX_MS = 3000;
// A word's start counts as said but not decoded when the timing head held one of its first sounds for at least
// ONSET_HEARD_MIN_MS in the ONSET_LOOKBACK_MS before its first decoded sound (the owner's "yā" of يَـٰٓأَيُّهَا: 500 ms of
// the long ā, which log_probs gave 3%)
const ONSET_HEARD_MIN_MS = 100;
const ONSET_LOOKBACK_MS = 1000;

// Runs the Tracker, Scorer, Pace and Policy over one session
export class RecitationSession {
  readonly tracker: Tracker;
  readonly pace: PaceEstimator;
  readonly results = new Map<number, WordResult>();
  private readonly config: SessionConfig;
  private readonly context: string;
  private readonly costs: AlignmentCosts;
  private take = -1;
  private takeOffsetMs = 0;
  private lastChunkEndMs = 0;
  private takeHeard: HeardToken[] = [];
  private liveHeads: TakeHeads | null = null;
  private foreignStartMs: number | null = null;
  private foreignEndMs = 0;
  private readonly lookalikeCache = new Map<number, number[][]>();
  // The last scoreSettledRuns call stopped at its piece limit: settled words may still wait for their score
  private scoringPaused = false;

  // Prepares the words, the alignment costs and the pace prior
  constructor(config: SessionConfig) {
    this.config = config;
    this.context = config.context ?? config.calibration.defaultContext;
    this.costs = buildAlignmentCosts(config.vocabulary);
    this.pace = new PaceEstimator(config.tempo);
    const timing = {
      breathPauseMs: () => this.pace.breathPauseMs(),
      stuckMs: () => this.pace.stuckMs(),
      gapEvidence: (fromMs: number, toMs: number, units: readonly number[]) => this.gapEvidence(fromMs, toMs, units),
      isDifferentWord: (heard: readonly HeardToken[], expected: readonly number[]) => this.isDifferentWord(heard, expected),
    };
    const gate = config.gate === undefined ? null : {
      ladder: new HifzLadder(config.gate.level),
      judge: (index: number, events: WordEvent[]) => this.judgeGateWord(index, events),
      isVowel: (token: number) => isVowel(config.vocabulary, token),
      stopForm: (word: TrackedWord, next: TrackedWord | undefined) => (word.ending === null ? null : writtenStopForm(config.vocabulary, word.units, word.ending, next?.startsWithHamzatWasl === true)),
    };
    this.tracker = new Tracker(config.ayahs, this.costs, timing, ibtidaTokensFor(config.vocabulary), gate);
  }

  // Starts a take whose token times count from sessionStartMs (takes are split by silences, interruptions, backgrounding).
  // Heads given here (growing as chunks arrive, or the whole take when replaying a recording) let the Tracker check a
  // skip against the model's output before marking it red
  startTake(sessionStartMs: number, liveHeads: TakeHeads | null = null): void {
    this.take++;
    this.takeOffsetMs = sessionStartMs;
    this.takeHeard = [];
    this.liveHeads = liveHeads;
    if (this.take > 0) this.tracker.startNewAttempt();
  }

  // Fused LLR (log_probs and inter1, with the calibration's default weight) that the units were said between two
  // session times rather than silence; null without heads
  private gapEvidence(fromMs: number, toMs: number, units: readonly number[]): number | null {
    const heads = this.liveHeads;
    if (heads === null || units.length === 0) return null;
    const vocabulary = this.config.vocabulary;
    const fusion = this.config.calibration.fusion(this.context);
    const llrOf = (head: CtcHead): number => {
      const startFrame = Math.max(0, Math.floor((fromMs - this.takeOffsetMs) / head.frameMs));
      const frames = prepareCtcFrames(head, startFrame, Math.ceil((toMs - this.takeOffsetMs) / head.frameMs), vocabulary.blank, vocabulary.wordBar);
      return sequenceLogP(frames, units) - sequenceLogP(frames, []);
    };
    const main = llrOf(heads.logProbs);
    const inter = llrOf(heads.inter1);
    if (!Number.isFinite(main) || !Number.isFinite(inter)) return -Infinity;
    return fusion.defaultWeight * main + (1 - fusion.defaultWeight) * inter;
  }

  // True when the heads say the sounds heard where a word should be are clearly not that word: what was decoded fits
  // better than the word by at least the `strict` word tau (§3.3). Null without heads, or for sounds of an earlier take
  private isDifferentWord(heard: readonly HeardToken[], expected: readonly number[]): boolean | null {
    const heads = this.liveHeads;
    const first = heard[0];
    const last = heard[heard.length - 1];
    if (heads === null || first === undefined || last === undefined || first.take !== this.take || last.take !== this.take) return null;
    const vocabulary = this.config.vocabulary;
    const decoded = heard.map((token) => token.id);
    const fromMs = first.takeFirstMs - SCORING_PAD_MS;
    const toMs = last.takeLastMs + TOKEN_FRAME_MS + SCORING_PAD_MS;
    const llrOf = (head: CtcHead): number => {
      const frames = prepareCtcFrames(head, Math.floor(fromMs / head.frameMs), Math.ceil(toMs / head.frameMs), vocabulary.blank, vocabulary.wordBar);
      return sequenceLogP(frames, decoded) - sequenceLogP(frames, expected);
    };
    const weight = this.config.calibration.fusion(this.context).defaultWeight;
    const llr = weight * llrOf(heads.logProbs) + (1 - weight) * llrOf(heads.inter1);
    if (Number.isNaN(llr)) return null;
    return llr >= this.config.calibration.wordTau(this.context, VERY_SURE_WORD_PRESET);
  }

  // The hifz gate's verdict on the word at the cursor (§11.1): the word is scored at once on the take's heads, with up to
  // two words before it as context; null without heads or tokens, when the Tracker's match decides
  private judgeGateWord(index: number, events: WordEvent[]): { verdict: WordVerdict; differentWord: boolean } | null {
    const heads = this.liveHeads;
    const word = this.tracker.words[index];
    if (heads === null || word === undefined || !word.scored || word.heard.length === 0) return null;
    events.push(...this.scorePiece([word], heads, []));
    const result = this.results.get(index);
    return result === undefined ? null : { verdict: result.verdict, differentWord: result.differentWord };
  }

  // "I said it right" (O6): in the hifz gate, Easy and Normal, after a failed try the expected word counts as passed.
  // Returns the events (gateOverride, revealed), or none when it is not allowed now
  saidItRight(): WordEvent[] {
    const index = this.tracker.cursor;
    const events = this.tracker.overrideLastFail(this.lastChunkEndMs);
    const result = this.results.get(index);
    if (events.length === 0 || result === undefined) return events;
    this.results.set(index, { ...result, verdict: 'clean', shown: [], differentWord: false });
    this.tracker.setMarked(index, false);
    return events;
  }

  // The Hint button in the hifz gate (the screen calls this): one step up the help ladder at the expected word (§11.2)
  gateHint(): WordEvent[] {
    return this.tracker.hintAtCursor(this.lastChunkEndMs);
  }

  // Feeds one chunk's newly settled tokens; returns what the screen should show now
  pushChunk(chunk: SettledChunk): WordEvent[] {
    if (this.take < 0) this.startTake(0);
    const events: WordEvent[] = [];
    const heard: HeardToken[] = [];
    for (const token of chunk.settledTokens) {
      if (token.id === this.config.vocabulary.foreign) {
        this.noteForeign(token);
        continue;
      }
      if (!isRecitationUnit(this.config.vocabulary, token.id)) continue;
      this.closeForeignRun(events);
      heard.push(this.toHeard(token));
    }
    this.takeHeard.push(...heard);
    this.lastChunkEndMs = this.takeOffsetMs + chunk.endMs;
    if (chunk.tentativeUntilMs !== undefined) this.tracker.noteStillHeard(this.takeOffsetMs + chunk.tentativeUntilMs);
    const heldUntilMs = this.heldSoundUntilMs(chunk.endMs);
    if (heldUntilMs !== null) this.tracker.noteStillHeard(this.takeOffsetMs + heldUntilMs);
    events.push(...this.tracker.addTokens(heard, this.lastChunkEndMs));
    if (chunk.isFinal) events.push(...this.tracker.update(this.lastChunkEndMs, true));
    return events;
  }

  // Ends the take: settles the last words, then scores every unscored run of this take on its heads (§3.5)
  finishTake(heads: TakeHeads | null): WordEvent[] {
    const events = this.tracker.update(this.lastChunkEndMs, true);
    this.closeForeignRun(events);
    if (heads === null) return events;
    const runs = this.unscoredRuns();
    for (const run of runs) {
      events.push(...(this.instant ? this.scoreEachWord(run, heads, { piecesLeft: Infinity }, true) : this.scoreRun(run, heads)));
    }
    return events;
  }

  // Scores the runs that are settled while the take goes on: those with at least one word committed after them, so a
  // run joined to the next ayah already knows it is joined, or every run once the learner has stopped after the last
  // word. A long run still being recited has its front scored in pieces, so a mark comes a few words after the word,
  // not at the end of the ayah. finishTake() scores whatever is left. After the last word it also completes the
  // session, a few seconds later when a slip can still be fixed
  // At most `maxPieces` pieces per call when given: the app scores one piece at a time, each in its own task, because
  // the phone's JavaScript is an interpreter (about 25 times slower than Node here) and a whole run at once kept it
  // busy for a second or more, so taps and drawing waited (the freeze on fast recitation, MASTER_PLAN #11, 2026-11-27).
  // hasPendingScoring() then says whether to call again
  scoreSettledRuns(heads: TakeHeads, maxPieces = Infinity): WordEvent[] {
    const quietAtEnd = this.tracker.isQuietAtEnd(this.lastChunkEndMs);
    const events: WordEvent[] = [];
    const budget = { piecesLeft: maxPieces };
    for (const run of this.unscoredRuns()) {
      if (budget.piecesLeft <= 0) break;
      if (this.instant) {
        events.push(...this.scoreEachWord(run, heads, budget, quietAtEnd || this.tracker.pausedAt(this.lastChunkEndMs)));
        continue;
      }
      const settled = quietAtEnd || (run.at(-1)?.index ?? Infinity) + 1 < this.tracker.cursor;
      events.push(...(settled ? this.scoreRun(run, heads, [], budget) : this.scoreRunFront(run, heads, budget)));
    }
    this.scoringPaused = budget.piecesLeft <= 0;
    if (quietAtEnd && !this.scoringPaused) events.push(...this.tracker.completeIfQuiet(this.lastChunkEndMs, this.tracker.slipInReach() ? RETAKE_HOLD_MS : 0));
    return events;
  }

  // True when the last scoreSettledRuns call stopped at its piece limit, so another call may have pieces to score
  hasPendingScoring(): boolean {
    return this.scoringPaused;
  }

  // Where a sound the timing head still hears after the last decoded one ends (take ms), or null when there is none. A
  // held madd or ghunna gives no token until it ends, so a long hold looked like silence: the hifz gate closed the word
  // too early (تَرْمِيهِم بِحِجَارَةٍ, ٱلْكَـٰفِرِينَ held at a stop, 2026-11-27). Followed from the last decoded sound while
  // the best class is not blank, through dips of at most HELD_DIP_MS, up to the end of the chunk
  private heldSoundUntilMs(chunkEndMs: number): number | null {
    const timing = this.liveHeads?.timing ?? null;
    const last = this.takeHeard[this.takeHeard.length - 1];
    if (timing === null || last === undefined) return null;
    const endFrame = Math.min(timing.frames, Math.floor(chunkEndMs / timing.frameMs));
    const fromMs = last.takeLastMs + TOKEN_FRAME_MS;
    const lastFrame = Math.min(endFrame, Math.floor((fromMs + HELD_MAX_MS) / timing.frameMs));
    let heldUntilMs: number | null = null;
    let dipMs = 0;
    for (let frame = Math.floor(fromMs / timing.frameMs); frame < lastFrame; frame++) {
      if (bestClass(timing, frame) !== this.config.vocabulary.blank) {
        dipMs = 0;
        heldUntilMs = (frame + 1) * timing.frameMs;
        continue;
      }
      dipMs += timing.frameMs;
      if (dipMs > HELD_DIP_MS) break;
    }
    return heldUntilMs;
  }

  // True when the timing head held one of a word's first sounds just before its first decoded one, after the previous
  // decoded sound: the word's start was said but not decoded, so a missing first sound is no evidence (§8.3)
  private startHeardUndecoded(word: TrackedWord, timing: CtcHead | null): boolean {
    const first = word.heard[0];
    if (timing === null || first === undefined || first.take !== this.take) return false;
    const previous = this.lastHeardBefore(first.takeFirstMs);
    const fromMs = Math.max(previous === undefined ? 0 : previous.takeLastMs + TOKEN_FRAME_MS, first.takeFirstMs - ONSET_LOOKBACK_MS);
    const startUnits = new Set(word.units.slice(0, ONSET_UNITS));
    let heardMs = 0;
    for (let frame = Math.max(0, Math.floor(fromMs / timing.frameMs)); frame < Math.min(timing.frames, Math.floor(first.takeFirstMs / timing.frameMs)); frame++) {
      if (startUnits.has(bestClass(timing, frame))) heardMs += timing.frameMs;
    }
    return heardMs >= ONSET_HEARD_MIN_MS;
  }

  // The word's units whose sound the timing head held for at least ONSET_HEARD_MIN_MS between its first decoded sound and
  // the next decoded one, although fewer of them were decoded than the word has (§8.3). يسٓ (36:1): the ن after the
  // six-count ī was held 120 ms in the timing head and decoded by no head, so "nūn missing" made a correct word red
  private heardUndecodedUnits(word: TrackedWord, timing: CtcHead | null): number[] {
    const first = word.heard[0];
    const last = word.heard[word.heard.length - 1];
    if (timing === null || first === undefined || last === undefined || first.take !== this.take) return [];
    const missing = missingTokens(word.units, word.heard.map((token) => token.id));
    if (missing.size === 0) return [];
    const next = this.firstHeardAfter(last.takeLastMs);
    const toMs = next === undefined ? last.takeLastMs + HELD_MAX_MS : next.takeFirstMs;
    const heldMs = new Map<number, number>();
    for (let frame = Math.floor(first.takeFirstMs / timing.frameMs); frame < Math.min(timing.frames, Math.floor(toMs / timing.frameMs)); frame++) {
      const heard = bestClass(timing, frame);
      if (missing.has(heard)) heldMs.set(heard, (heldMs.get(heard) ?? 0) + timing.frameMs);
    }
    return word.units.flatMap((unit, index) => ((heldMs.get(unit) ?? 0) >= ONSET_HEARD_MIN_MS ? [index] : []));
  }

  // The first decoded sound of this take that starts after a take time
  private firstHeardAfter(takeMs: number): HeardToken | undefined {
    const previous = this.lastHeardBefore(takeMs + 1);
    const index = previous === undefined ? 0 : this.takeHeard.indexOf(previous) + 1;
    return this.takeHeard[index];
  }

  // The last decoded sound of this take that starts before a take time (the take's sounds are in time order)
  private lastHeardBefore(takeMs: number): HeardToken | undefined {
    let low = 0;
    let high = this.takeHeard.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.takeHeard[middle]?.takeFirstMs ?? Infinity) < takeMs) low = middle + 1;
      else high = middle;
    }
    return this.takeHeard[low - 1];
  }

  // A token in session time, keeping its take time for reading the take's heads
  private toHeard(token: SdkToken): HeardToken {
    return {
      id: token.id,
      confidence: token.confidence,
      firstMs: this.takeOffsetMs + token.firstMs,
      lastMs: this.takeOffsetMs + token.lastMs,
      take: this.take,
      takeFirstMs: token.firstMs,
      takeLastMs: token.lastMs,
    };
  }

  // Extends the current run of foreign (non-Quran) tokens
  private noteForeign(token: SdkToken): void {
    this.foreignStartMs ??= this.takeOffsetMs + token.firstMs;
    this.foreignEndMs = this.takeOffsetMs + token.lastMs + TOKEN_FRAME_MS;
  }

  // Reports a foreign run longer than 600 ms as non-Quran speech (it is ignored either way, §3.2)
  private closeForeignRun(events: WordEvent[]): void {
    if (this.foreignStartMs === null) return;
    if (this.foreignEndMs - this.foreignStartMs > FOREIGN_SPEECH_MS) events.push({ type: 'nonQuranSpeech', fromMs: this.foreignStartMs, toMs: this.foreignEndMs });
    this.foreignStartMs = null;
  }

  // Revealed, scorable words of this take not scored yet, grouped into runs: consecutive words of one ayah said in
  // one attempt (no restart, skip, wrong word or breath pause between them)
  private unscoredRuns(): TrackedWord[][] {
    const runs: TrackedWord[][] = [];
    for (const word of this.tracker.words) {
      const scorable = word.state === 'revealed' && word.scored && this.needsScore(word) && word.heard[0]?.take === this.take;
      if (!scorable) continue;
      const current = runs[runs.length - 1];
      const previous = current?.[current.length - 1];
      const continues = previous !== undefined && previous.index === word.index - 1 && previous.attempt === word.attempt && previous.ayahIndex === word.ayahIndex;
      if (continues && current !== undefined) current.push(word);
      else runs.push([word]);
    }
    return runs;
  }

  // Instant scoring: each word of the run on its own, in order, as a piece of one word with the words just before it and
  // the word said after it as context. A word is scored once the next word is placed, or on its own once the learner
  // paused, went on some other way, or the run ended (`runEnded`), so the next word's first sounds are never heard as
  // this word's last (صَعِيدًا جُرُزًا scored alone: the ج taken for its nasal ending, a false amber). One word per budget
  // piece, so each task stays small on the phone
  private scoreEachWord(run: TrackedWord[], heads: TakeHeads, budget: { piecesLeft: number }, runEnded: boolean): WordEvent[] {
    const events: WordEvent[] = [];
    for (const word of run) {
      if (budget.piecesLeft <= 0) break;
      const next = this.saidNext(word);
      const ready = next !== null || runEnded || word.index + 1 < this.tracker.cursor;
      if (!ready) break;
      events.push(...this.scorePiece([word], heads, next === null ? [] : [next]));
      budget.piecesLeft--;
    }
    return events;
  }

  // The word said right after this one in the same attempt of the same ayah, once it is placed, or null
  private saidNext(word: TrackedWord): TrackedWord | null {
    const next = this.tracker.words[word.index + 1];
    if (next === undefined || next.state !== 'revealed' || !next.scored) return null;
    const sameAttempt = next.attempt === word.attempt && next.ayahIndex === word.ayahIndex && next.heard[0]?.take === this.take;
    return sameAttempt ? next : null;
  }

  // Scores the front of a run still being recited: the words at least LOOKAHEAD_WORDS behind the cursor, once there
  // are PIECE_MIN_WORDS of them, with the next CONTEXT_WORDS as context after them (those are scored later)
  private scoreRunFront(run: TrackedWord[], heads: TakeHeads, budget: { piecesLeft: number }): WordEvent[] {
    const ready = run.filter((word) => word.index + LOOKAHEAD_WORDS < this.tracker.cursor);
    const after = run.slice(ready.length, ready.length + CONTEXT_WORDS);
    if (ready.length < PIECE_MIN_WORDS || after.length < CONTEXT_WORDS) return [];
    return this.scoreRun(ready, heads, after, budget);
  }

  // Up to CONTEXT_WORDS words said just before a run in the same attempt of the same ayah and already scored (the piece
  // of the run scored before it), so the run's first word is scored with its real neighbour in front of it
  private contextBefore(run: TrackedWord[]): TrackedWord[] {
    const first = run[0];
    const context: TrackedWord[] = [];
    if (first === undefined) return context;
    for (let index = first.index - 1; index >= 0 && context.length < CONTEXT_WORDS; index--) {
      const word = this.tracker.words[index];
      if (word === undefined || !this.continuesInto(word, first)) break;
      context.unshift(word);
    }
    return context;
  }

  // True when a scored word was said in the same attempt, ayah and take as a later word, so it can be its context
  private continuesInto(word: TrackedWord, later: TrackedWord): boolean {
    const sameAttempt = word.attempt === later.attempt && word.ayahIndex === later.ayahIndex && word.heard[0]?.take === this.take;
    return word.state === 'revealed' && word.scored && sameAttempt && this.results.has(word.index);
  }

  // Scores a run in pieces of at most MAX_PIECE_WORDS words: each piece has the words of the same run after it as
  // context, and finds the piece before it (already scored) as context in front. Stops when the budget runs out; the
  // words left wait for a later call
  private scoreRun(run: TrackedWord[], heads: TakeHeads, after: TrackedWord[] = [], budget = { piecesLeft: Infinity }): WordEvent[] {
    const events: WordEvent[] = [];
    for (let start = 0; start < run.length && budget.piecesLeft > 0; start += MAX_PIECE_WORDS) {
      const end = start + MAX_PIECE_WORDS;
      const pieceAfter = end < run.length ? run.slice(end, end + CONTEXT_WORDS) : after;
      events.push(...this.scorePiece(run.slice(start, end), heads, pieceAfter));
      budget.piecesLeft--;
    }
    return events;
  }

  // Scores one piece: picks its frames and its stopping/starting forms, scores every word, decides what to show,
  // and lets Pace learn from the piece's short vowels. Context words (already scored before it, or still to be scored
  // after it) join the sequence so the piece's edges are scored with their neighbours, but only the piece's words get
  // a result
  private scorePiece(run: TrackedWord[], heads: TakeHeads, after: TrackedWord[]): WordEvent[] {
    const before = this.contextBefore(run);
    const words = [...before, ...run, ...after];
    const range = this.frameWindowMs(words);
    const vocabulary = this.config.vocabulary;
    const logProbs = prepareCtcFrames(heads.logProbs, Math.floor(range.startMs / heads.logProbs.frameMs), Math.ceil(range.endMs / heads.logProbs.frameMs), vocabulary.blank, vocabulary.wordBar);
    const inter1 = prepareCtcFrames(heads.inter1, Math.floor(range.startMs / heads.inter1.frameMs), Math.ceil(range.endMs / heads.inter1.frameMs), vocabulary.blank, vocabulary.wordBar);
    const { sequence, spans, scoringHeads } = this.chooseForms(words, logProbs, inter1);
    const evidence = scoreSegment({
      vocabulary,
      calibration: this.config.calibration,
      context: this.context,
      sitePreset: sitePresetFor(this.config.strictness),
      logProbs,
      inter1,
      sequence,
      words: spans,
      heads: scoringHeads,
    });
    const events = run.map((word, position) => {
      const index = before.length + position;
      const lookalike = scoringHeads === null ? null : this.bestLookalike(word, sequence, spans[index], scoringHeads);
      return this.recordResult(word, evidence[index], lookalike, heads.timing);
    }).filter((event) => event !== null);
    const ownSpans = spans.slice(before.length, before.length + run.length);
    events.push(...this.learnPace(heads.timing, range, sequence, spans, ownSpans));
    return events;
  }

  // The take-time window of a run: its tokens plus padding, never reaching halfway into the neighbouring speech
  private frameWindowMs(run: TrackedWord[]): { startMs: number; endMs: number } {
    const tokens = run.flatMap((word) => word.heard);
    const startMs = Math.min(...tokens.map((token) => token.takeFirstMs));
    const endMs = Math.max(...tokens.map((token) => token.takeLastMs)) + TOKEN_FRAME_MS;
    const inRun = new Set(tokens);
    const before = this.takeHeard.filter((token) => !inRun.has(token) && token.takeLastMs + TOKEN_FRAME_MS <= startMs).at(-1);
    const after = this.takeHeard.find((token) => !inRun.has(token) && token.takeFirstMs >= endMs);
    const lowBound = before === undefined ? 0 : (before.takeLastMs + TOKEN_FRAME_MS + startMs) / 2;
    const highBound = after === undefined ? Infinity : (endMs + after.takeFirstMs) / 2;
    return { startMs: Math.max(lowBound, startMs - SCORING_PAD_MS), endMs: Math.min(highBound, endMs + SCORING_PAD_MS) };
  }

  // The piece's expected sequence and its tables: the reference forms, with each word's stopping or starting form where
  // the audio calls for it (§6.3). The forms are chosen on the reference sequence's tables by whole-word replacement,
  // and the tables are built again only when a form changed. No tables when the piece cannot be scored at all
  private chooseForms(words: TrackedWord[], logProbs: CtcFrames, inter1: CtcFrames): { sequence: number[]; spans: ScoredWordSpan[]; scoringHeads: ScoringHeads | null } {
    const reference = layOutForms(words.map((word) => [...word.units]));
    const referenceHeads = prepareHeads(logProbs, inter1, reference.sequence);
    if (referenceHeads === null) return { ...reference, scoringHeads: null };
    const weight = this.config.calibration.fusion(this.context).defaultWeight;
    const gainOf = (position: number, units: readonly number[]): number => {
      const span = reference.spans[position] ?? { start: 0, end: 0 };
      return replacementGain(referenceHeads, weight, span.start, span.end, units);
    };
    const forms = this.pickForms(words, gainOf);
    if (forms.every((form, position) => form.join(',') === words[position]?.units.join(','))) return { ...reference, scoringHeads: referenceHeads };
    const chosen = layOutForms(forms);
    return { ...chosen, scoringHeads: prepareHeads(logProbs, inter1, chosen.sequence) };
  }

  // Each word's form (§6.3): the last word's stopping or joined form, whichever fits better; a stopping form inside
  // the piece when it fits better by STOP_GAIN_NATS (or by any margin at a stop sign); then the first word's starting
  // form, and the ibtidāʾ form of a word right after a stop
  private pickForms(words: TrackedWord[], gainOf: (position: number, units: readonly number[]) => number): number[][] {
    const forms = words.map((word) => [...word.units]);
    const stopped = words.map(() => false);
    words.forEach((word, position) => {
      const isLast = position === words.length - 1;
      const form = isLast ? bestCandidate(this.endCandidates(word), (units) => gainOf(position, units), 0) : this.insideStop(word, position, gainOf);
      if (form === null) return;
      forms[position] = form;
      stopped[position] = !word.isLastOfAyah;
    });
    words.forEach((word, position) => {
      const shifts = position === 0 ? this.startShifts(word) : stopped[position - 1] === true ? ibtidaShifts(this.config.vocabulary, word) : [];
      const shiftedUnits = shifts.map((shift) => applyShift(shift, word.units));
      const best = bestCandidate(shiftedUnits, (units) => gainOf(position, units), 0);
      const shift = best === null ? undefined : shifts[shiftedUnits.indexOf(best)];
      if (shift !== undefined) forms[position] = applyShift(shift, forms[position] ?? word.units);
    });
    return forms;
  }

  // A word inside the piece in its stopping form, when the audio fits it clearly better (STOP_GAIN_NATS), or better by
  // any margin where a stop sign invites a stop; null otherwise, or when its text is not known
  private insideStop(word: TrackedWord, position: number, gainOf: (position: number, units: readonly number[]) => number): number[] | null {
    if (word.ending === null || word.isLastOfAyah) return null;
    const next = this.tracker.words[word.index + 1];
    const stopForm = writtenStopForm(this.config.vocabulary, word.units, word.ending, next?.startsWithHamzatWasl ?? false);
    if (stopForm === null) return null;
    const gain = gainOf(position, stopForm);
    const fitsBetter = word.ending.stopSign === 'stop' ? gain > 0 : gain >= STOP_GAIN_NATS;
    return fitsBetter ? stopForm : null;
  }

  // Starting forms for a piece's first word: ibtidāʾ when it starts mid-ayah, waṣl when it joins the previous ayah
  private startShifts(first: TrackedWord): StartShift[] {
    if (!first.isFirstOfAyah) return ibtidaShifts(this.config.vocabulary, first);
    const joined = this.saidInOneGo(first.index - 1, first.index) && waslStartVariants(this.config.vocabulary, first.units, first.startsWithHamzatWasl).length > 0;
    return joined ? [{ removeFirst: 2, prepend: [] }] : [];
  }

  // Ending forms for a piece's last word: its stopping form when it ends mid-ayah, its joined ending when it runs
  // straight into the next ayah. From the written word when its text is known (§6.3), else from the units alone
  private endCandidates(last: TrackedWord): number[][] {
    const vocabulary = this.config.vocabulary;
    if (!last.isLastOfAyah) {
      if (last.ending === null) return waqfVariants(vocabulary, last.units);
      const next = this.tracker.words[last.index + 1];
      const stopForm = writtenStopForm(vocabulary, last.units, last.ending, next?.startsWithHamzatWasl ?? false);
      return stopForm === null ? [] : [stopForm];
    }
    if (!this.saidInOneGo(last.index, last.index + 1)) return [];
    if (last.ending === null) return waslEndVariants(vocabulary, last.units);
    const next = this.tracker.words[last.index + 1];
    return writtenJoinedEndings(vocabulary, last.units, last.ending, next === undefined ? null : { units: next.units, startsWithHamzatWasl: next.startsWithHamzatWasl });
  }

  // True when two neighbouring words were both heard less than 1.5 s apart, so the second may continue the first in
  // waṣl. Only candidates are offered: the form the audio fits best is scored, so a real stop still scores as a stop.
  // Deliberately not tied to the breath-pause threshold, which moves with Pace (a 640 ms gap joined 112:1 and 112:2)
  // The sounds decide, not whether the words are revealed yet: in the hifz gate the word being judged is still hidden,
  // and the next word may not be committed when an ayah's last word is scored, so the next sound heard in the take
  // stands in for a later word with no saying of its own
  private saidInOneGo(earlier: number, later: number): boolean {
    const lastHeard = this.tracker.words[earlier]?.heard.at(-1);
    if (lastHeard === undefined) return false;
    const laterHeard = this.tracker.words[later]?.heard[0];
    const firstHeard = laterHeard !== undefined && laterHeard.firstMs > lastHeard.lastMs ? laterHeard : this.takeHeard.find((token) => token.firstMs > lastHeard.lastMs);
    if (firstHeard === undefined) return false;
    return firstHeard.firstMs - (lastHeard.lastMs + TOKEN_FRAME_MS) < JOIN_MAX_GAP_MS;
  }

  // The best look-alike of one scored word (§5.4): its Quran-wide swaps and nearby words two units away, each said with
  // the scored form's own ending, held against the piece's tables by whole-word replacement. Null without look-alikes
  private bestLookalike(word: TrackedWord, sequence: readonly number[], span: ScoredWordSpan | undefined, heads: ScoringHeads): { units: number[]; llr: number } | null {
    if (span === undefined) return null;
    const form = sequence.slice(span.start, span.end);
    const fusion = this.config.calibration.fusion(this.context);
    let best: { units: number[]; llr: number } | null = null;
    for (const stem of this.lookalikeStems(word)) {
      const units = withOwnEnding(this.config.vocabulary, stem, form);
      const gain = replacementGain(heads, fusion.defaultWeight, span.start, span.end, units);
      const llr = Math.min(fusion.clipHigh, Math.max(fusion.clipLow, gain));
      if (best === null || llr > best.llr) best = { units, llr };
    }
    return best;
  }

  // A word's look-alike stems: its Quran-wide swaps (from the lookup), and the words of its ayah, the two before it and
  // the one after whose stems are two units from its own. Kept per word
  private lookalikeStems(word: TrackedWord): number[][] {
    const known = this.lookalikeCache.get(word.index);
    if (known !== undefined) return known;
    const vocabulary = this.config.vocabulary;
    const stem = wordStem(vocabulary, word.units);
    const found = new Map<string, number[]>();
    if (stem.length >= LOOKALIKE_MIN_STEM_UNITS) {
      for (const other of word.lookalikes) if (other.length >= LOOKALIKE_MIN_STEM_UNITS) found.set(other.join(','), other);
      for (const nearby of this.tracker.words) {
        const near = nearby.ayahKind === 'ayah' && nearby.ayahIndex >= word.ayahIndex - 2 && nearby.ayahIndex <= word.ayahIndex + 1;
        const nearbyStem = near ? wordStem(vocabulary, nearby.units) : [];
        if (near && nearbyLookalike(stem, nearbyStem)) found.set(nearbyStem.join(','), nearbyStem);
      }
      found.delete(stem.join(','));
    }
    const stems = [...found.values()];
    this.lookalikeCache.set(word.index, stems);
    return stems;
  }

  // A word needs scoring when it has no result yet, or when it has since been said again: any word with instant scoring
  // (every saying counts), only a red or amber one with settled scoring
  private needsScore(word: TrackedWord): boolean {
    const previous = this.results.get(word.index);
    if (previous === undefined) return true;
    const marked = previous.verdict === 'red' || previous.verdict === 'amber';
    return word.retaken && (this.instant || marked) && previous.attempt !== word.attempt;
  }

  // True when read-along scores each word as it is placed, every saying counting (SessionConfig.scoring)
  private get instant(): boolean {
    return this.config.gate === undefined && this.config.scoring !== 'settled';
  }

  // Applies the Policy to one word's evidence, keeps the result and makes the `scored` event. A word said again after
  // a red mark only ever improves: a better verdict replaces the red one (as `corrected`); otherwise nothing changes
  private recordResult(word: TrackedWord, evidence: WordEvidence | undefined, lookalike: { units: number[]; llr: number } | null, timing: CtcHead | null): WordEvent | null {
    const meanConfidence = word.heard.reduce((sum, token) => sum + token.confidence, 0) / Math.max(1, word.heard.length);
    const wordScore = evidence?.wordScore ?? -Infinity;
    const policyInput: Omit<PolicyInput, 'strictness'> = {
      calibration: this.config.calibration,
      context: this.context,
      wordScore,
      findings: evidence?.findings ?? [],
      meanConfidence,
      tokenNames: this.config.vocabulary.names,
      ...(lookalike === null ? {} : { lookalikeScore: lookalike.llr }),
      startHeardUndecoded: this.startHeardUndecoded(word, timing),
      heardUndecodedUnits: this.heardUndecodedUnits(word, timing),
    };
    const decision = decideWord({ ...policyInput, strictness: this.config.strictness });
    const previous = this.results.get(word.index);
    // Every saying counts with instant scoring, but a repeat makes a verdict worse only when it was confirmed (a repeat
    // placed by mistake must not mark a word said right, #59); otherwise it can still correct
    const latestCounts = this.instant && (!word.retaken || word.retakeConfirmed);
    const outcome = latestCounts ? latestSayingOutcome(previous?.verdict, decision.verdict) : retakeOutcome(previous?.verdict, decision.verdict);
    // In the hifz gate every try counts (§11.1): the newest saying always replaces the last
    if (outcome === 'unchanged' && previous !== undefined && this.config.gate === undefined) {
      this.results.set(word.index, { ...previous, attempt: word.attempt });
      return null;
    }
    this.results.set(word.index, {
      index: word.index,
      attempt: word.attempt,
      wordKey: word.wordKey,
      part: word.part,
      verdict: decision.verdict,
      wordScore,
      bestEdit: evidence?.bestEdit ?? null,
      findings: evidence?.findings ?? [],
      shown: decision.shown,
      meanConfidence,
      lookalike,
      differentWord: decision.differentWord,
    });
    this.tracker.setMarked(word.index, decision.verdict === 'red' || decision.verdict === 'amber');
    const redAt = redLevels(policyInput);
    const heardInstead = decision.differentWord && lookalike !== null ? { heardInstead: lookalike.units } : {};
    const scored: WordEvent = { type: 'scored', wordKey: word.wordKey, part: word.part, index: word.index, verdict: decision.verdict, wordScore, shown: decision.shown, redAt, atMs: this.lastChunkEndMs, ...heardInstead };
    return outcome === 'improved' ? { ...scored, corrected: true } : scored;
  }

  // Feeds Pace the held spans of the run's short vowels that are not word-final (§4.2), from the timing head
  private learnPace(timing: CtcHead | null, range: { startMs: number; endMs: number }, sequence: number[], spans: ScoredWordSpan[], ownSpans: ScoredWordSpan[]): WordEvent[] {
    if (timing === null) return [];
    const vocabulary = this.config.vocabulary;
    const frames = prepareCtcFrames(timing, Math.floor(range.startMs / timing.frameMs), Math.ceil(range.endMs / timing.frameMs), vocabulary.blank, vocabulary.wordBar);
    const held = forcedAlignSpans(frames, sequence);
    if (held === null) return [];
    const wordFinal = new Set(spans.map((span) => span.end - 1));
    const ownStart = ownSpans[0]?.start ?? 0;
    const ownEnd = ownSpans.at(-1)?.end ?? 0;
    const events: WordEvent[] = [];
    held.forEach((span, position) => {
      const own = position >= ownStart && position < ownEnd;
      if (!own || span.firstFrame < 0 || wordFinal.has(position) || !isShortVowel(vocabulary, sequence[position] ?? -1)) return;
      const suggestion = this.pace.addSample((span.lastFrame - span.firstFrame + 1) * timing.frameMs, this.lastChunkEndMs);
      if (suggestion !== null) events.push({ type: 'paceMismatch', suggested: suggestion, atMs: this.lastChunkEndMs });
    });
    events.push({ type: 'paceUpdate', harakaMs: this.pace.harakaMs(), samples: this.pace.sampleCount(), atMs: this.lastChunkEndMs });
    return events;
  }
}

// A change to the start of a word: hamzat al-waṣl's glottal stop and vowel added (ibtidāʾ), or dropped (joined)
interface StartShift {
  removeFirst: number;
  prepend: number[];
}

// The ibtidāʾ starts of a hamzat al-waṣl word: the glottal stop with each vowel (ال takes a; verbs i or u)
function ibtidaShifts(vocabulary: Vocabulary, word: TrackedWord): StartShift[] {
  if (!word.startsWithHamzatWasl) return [];
  const [hamza, ...vowels] = idsFromNames(vocabulary, 'ء a i u');
  return vowels.map((vowel) => ({ removeFirst: 0, prepend: [hamza ?? -1, vowel] }));
}

// A word's units with a start shift applied
function applyShift(shift: StartShift, units: readonly number[]): number[] {
  return [...shift.prepend, ...units.slice(shift.removeFirst)];
}

// The candidate that fits best, if it fits better than the current form by more than minimumGain; null otherwise
function bestCandidate(candidates: readonly number[][], gainOf: (units: readonly number[]) => number, minimumGain: number): number[] | null {
  let best: number[] | null = null;
  let bestGain = minimumGain;
  for (const candidate of candidates) {
    const gain = gainOf(candidate);
    if (gain > bestGain) {
      best = candidate;
      bestGain = gain;
    }
  }
  return best;
}

// The forms of a piece's words laid end to end, with where each word sits in the sequence
function layOutForms(forms: readonly number[][]): { sequence: number[]; spans: ScoredWordSpan[] } {
  const spans: ScoredWordSpan[] = [];
  const sequence: number[] = [];
  for (const form of forms) {
    spans.push({ start: sequence.length, end: sequence.length + form.length });
    sequence.push(...form);
  }
  return { sequence, spans };
}

const VERDICT_RANK: Record<WordVerdict, number> = { clean: 0, unclear: 1, amber: 2, red: 3 };

// What a new score means for a word: its first score, a better score after a red one (the slip was corrected by saying
// it again), or no change (a repeat never adds a mark or worsens one). Only a clean or amber saying replaces a mark: a
// mumbled repeat (grey, could not hear clearly) no longer clears red (#2)
// With instant scoring every saying counts, as a teacher hears it (owner, 2026-11-27): a better one corrects the mark, a
// worse one or the same verdict again replaces it ('replaced', with the new saying's findings), and only a grey one
// (could not hear clearly) changes nothing
export function latestSayingOutcome(previous: WordVerdict | undefined, next: WordVerdict): 'first' | 'improved' | 'replaced' | 'unchanged' {
  if (previous === undefined) return 'first';
  if (next === 'unclear') return 'unchanged';
  return VERDICT_RANK[next] < VERDICT_RANK[previous] ? 'improved' : 'replaced';
}

export function retakeOutcome(previous: WordVerdict | undefined, next: WordVerdict): 'first' | 'improved' | 'unchanged' {
  if (previous === undefined) return 'first';
  if (next === 'unclear') return 'unchanged';
  return VERDICT_RANK[next] < VERDICT_RANK[previous] ? 'improved' : 'unchanged';
}

// The tokens a word has more of than were decoded for it (a sound the decoder may have left out)
function missingTokens(units: readonly number[], decoded: readonly number[]): Set<number> {
  const counts = new Map<number, number>();
  for (const unit of units) counts.set(unit, (counts.get(unit) ?? 0) + 1);
  for (const token of decoded) counts.set(token, (counts.get(token) ?? 0) - 1);
  return new Set([...counts].filter(([, count]) => count > 0).map(([token]) => token));
}

// The class a CTC head finds most likely at one frame
function bestClass(head: CtcHead, frame: number): number {
  const row = frame * head.classes;
  let best = 0;
  for (let index = 1; index < head.classes; index++) {
    if ((head.values[row + index] ?? -Infinity) > (head.values[row + best] ?? -Infinity)) best = index;
  }
  return best;
}
