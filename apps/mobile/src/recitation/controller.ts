// One recitation session on screen: the native module's chunks go into the engine, and the engine's events become what
// each word looks like (UI_UX_SPEC §2.2, §5.3). Word-level marks are live; letter and vowel marks appear when a run is
// settled (the next word is committed) or the take ends. Each start is a new native run with its own id; events of any
// other run (an earlier one, or voice search's) are ignored, and Stop or leaving the screen stops only this run. A
// session begun with the words hidden runs in the hifz gate (ALIGNMENT_ENGINE §11, O3–O6, step 4.5): each try at the
// hidden word is judged at once, a wrong try flashes and buzzes and the word stays hidden, the word is shown after the
// level's wrong tries, a luqma recites words for the learner with the microphone muted, and in Strict a wrong try right
// after a luqma ends the session gently
import { buildSessionAyahs, hifzLevelFor, RecitationSession, TRIES_BEFORE_LUQMA } from '@hifzai/engine';
import type { HifzLevel, ReferenceAyahInput, ReferenceLookup, SessionAyahInput, SiteFinding, Strictness, TakeHeads, Tempo, Vocabulary, WordEvent, WordVerdict } from '@hifzai/engine';
import { linkAyahToReference } from '@hifzai/quran-data';
import type { QuranAyah } from '@hifzai/quran-data';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { errorCode, GrowingHead, nextRunId, TajweedSdk } from 'tajweed-sdk';
import type { ChunkEvent } from 'tajweed-sdk';
import { lookalikeStemsFor } from '../data/lookalikes';
import { bismillahWords } from '../data/quran';
import { t } from '../i18n';
import type { AppAyah, AppSurah, AppWord } from '../data/quran';
import { buzzForDifferentWord, buzzForSlip } from './haptics';
import { LevelStore } from './level';
import { playLuqma, stopLuqma } from './luqma';
import { readyModel } from './model';
import { currentSettings } from './settings';

export type WordMark = 'hidden' | 'revealed' | 'skipped' | 'wrong' | 'hinted';

// How one of our words (s:a:w) looks
export type WordView = {
  mark: WordMark;
  verdict: WordVerdict | null;
  corrected: boolean;
  findings: SiteFinding[];
  // The parts heard so far (a disjoint-letter word has one part per letter); a part previewed and then committed counts once
  revealedParts: number[];
  partCount: number;
  // Shown for a moment with the Hint button; counted as peeked in the summary, never as a slip
  peeked: boolean;
  // The strictness levels at which this word would be red (the summary compares levels)
  redAt: Strictness[];
};

// The ayahs a session covers, inclusive (the whole surah unless the learner chose fewer)
export type AyahRange = { from: number; to: number };

export type RecitationPhase = 'idle' | 'starting' | 'reciting' | 'stopping' | 'complete' | 'error';

// Everything the recitation screen draws
export type RecitationView = {
  phase: RecitationPhase;
  error: string | null;
  // Microphone access was refused: the screen offers a button to the app's system settings
  micDenied: boolean;
  words: Record<string, WordView>;
  cursorKey: string | null;
  // The word revealed most recently, shown in green until the next one appears
  latestKey: string | null;
  stuckKey: string | null;
  stuckLevel: number;
  addedAfter: Record<string, number>;
  harakaMs: number | null;
  // The speed that fits how the learner is reciting, when it has differed from their setting for a while
  paceSuggestion: Tempo | null;
  // The words the Hint button is showing right now (one per tap, up to three)
  peekKeys: string[];
  // A possible slip was just marked: the screen says it can be fixed by saying the ayah again (for a few seconds)
  slipNote: boolean;
  // A different word was just heard (owner, 2026-11-21: a buzzer in red): the word, up to two words before it to start
  // again from, and a count that changes each time so the screen flashes once per event; null after a correction
  differentWord: { wordKey: string; retryKeys: string[]; count: number } | null;
  bismillahNotHeard: boolean;
  // The learner stopped part-way and asked for the results so far (the summary then offers to continue)
  endedEarly: boolean;
  // A voice is heard but no word has been followed for a while: the screen asks for a louder recitation, closer
  cantFollow: boolean;
  // The microphone stopped itself after a minute with no word followed; the mic carries on from the same place
  stoppedQuiet: boolean;
  // Why the recording paused by itself (the app went to the background, or a call came), for the paused panel (#38)
  pausedBy: 'background' | 'call' | null;
  // The hifz gate: the last wrong try at the hidden word (the note with its tries, "I said it right" in Easy and Normal);
  // count changes at each wrong try, so the word flashes once per try
  gateFail: { wordKey: string; triesUsed: number; triesAllowed: number; canOverride: boolean; count: number } | null;
  // The words a luqma is reciting for the learner right now (the microphone is muted meanwhile)
  luqmaKeys: string[];
  // Strict ended the session at its luqma (the help ladder, 2026-11-29): the screen shows "This part needs a bit more
  // practice"
  needsPractice: boolean;
  // Strict, after a long silence at a hidden word: the note to tap Hint (Strict gives no help by itself)
  hintNote: boolean;
  notes: string[];
};

const LOG_FRAME_MS = 40;
const TIMING_FRAME_MS = 20;
const GAP_BETWEEN_RUNS_MS = 1000;
const REPLAY_LEAD_MS = 150;
const REPLAY_TAIL_MS = 300;
const MAX_NOTES = 20;
// Long enough for a child or an older reader to take the word in
const PEEK_MS = 2500;
const MAX_PEEK_WORDS = 3;
const SLIP_NOTE_MS = 6000;
// The longest stretch "How you said it" plays for a word with no sound of its own
const SAID_INSTEAD_MAX_MS = 4000;
// How many words before a different word the note offers to start again from
const RETRY_FROM_WORDS = 2;
// The native replay buffer keeps the last 15 minutes (ReplayBuffer.kt)
const REPLAY_KEPT_MS = 15 * 60 * 1000;
// Letter and vowel scoring runs one piece (up to 8 words) per task: the phone's JavaScript is an interpreter, and scoring
// a whole run at once kept it busy for a second or more, so taps and drawing waited (the freeze on fast recitation,
// MASTER_PLAN #11). Reveals are not delayed; marks arrive a moment later
const SCORING_PIECES_PER_TASK = 1;
// A line goes to the phone's log when one engine task takes longer than this, or the engine falls further behind the
// recitation than LOG_BEHIND_MS (read over USB with adb logcat; how the engine runs on a real phone, Stage 2 phone check)
const LOG_SLOW_TASK_MS = 250;
const LOG_BEHIND_MS = 1000;
// While listening with no word followed: after NUDGE_AFTER_MS with a voice heard, the screen asks for a louder recitation
// closer to the phone; after AUTO_STOP_AFTER_MS the microphone stops itself (owner, 2026-11-29: an older reciter's words
// were not picked up and the microphone stayed on)
const NUDGE_AFTER_MS = 15_000;
const AUTO_STOP_AFTER_MS = 60_000;
// The sounds a take heard go to the phone's log when it ends, so a voice the app does not follow can be looked into
// (read over USB with adb logcat; sound names only, never audio)
const LOG_HEARD_MAX_SOUNDS = 400;

// Runs one session over a surah
export class RecitationController {
  // The strictness and speed this session was built with (Settings changes apply to the next session)
  readonly strictness: Strictness;
  readonly tempo: Tempo;
  readonly range: AyahRange;
  // The hifz gate's level when the session began with the words hidden, otherwise null (read-along)
  readonly gateLevel: HifzLevel | null;
  // The microphone level, apart from the view so only the mic button follows it (#11)
  readonly levels = new LevelStore();
  private readonly session: RecitationSession;
  // The model context the takes run in and the engine scores in
  private readonly context: string;
  private readonly vocabulary: Vocabulary;
  private view: RecitationView;
  private readonly listeners = new Set<() => void>();
  private subscriptions: { remove(): void }[] = [];
  // The native run this controller started last (0 before the first)
  private runId = 0;
  private heads: TakeHeads | null = null;
  private takeStartMs = 0;
  private lastSessionMs = 0;
  private peekTimer: ReturnType<typeof setTimeout> | null = null;
  private slipNoteTimer: ReturnType<typeof setTimeout> | null = null;
  private scoringTimer: ReturnType<typeof setTimeout> | null = null;
  // When the current take started, by the phone's clock (to see how far the engine is behind the recitation)
  private takeStartedAtWallMs = 0;
  // When a word was last followed (or the take started), whether a voice has been heard since, and the take's sounds
  private lastWordAtWallMs = 0;
  private voiceSinceLastWord = false;
  // When that voice began: "I can't follow yet" counts from it, not from the mic opening (owner's clips, 2026-11-30: it
  // showed before the Bismillah was over when the learner waited a few seconds before starting)
  private voiceStartedAtWallMs = 0;
  private takeHeard: number[] = [];
  private loggedBehind = false;
  private playbackEpoch = 0;
  // The hint ladder runs only while the words are hidden (the screen's Hide words button)
  private wordsHidden = false;
  // When the first take started, by the phone's clock (null before any), for the progress history
  private firstTakeAtWallMs: number | null = null;
  // The time the microphone was listening in the takes already ended, and when the open take started (null: none open)
  private recitedMs = 0;
  private openTakeSinceWallMs: number | null = null;
  // Changes when a luqma starts or the session is left, so a luqma still playing knows it is no longer wanted
  private luqmaRun = 0;

  // Builds the session's words from the model's reference units and our text, over the whole surah or a range; with the
  // words hidden from the start, in the hifz gate at the learner's level (Easy, Normal, Strict)
  constructor(surah: AppSurah, range?: AyahRange, wordsHidden = false) {
    const model = readyModel();
    const settings = currentSettings();
    this.strictness = settings.strictness;
    this.tempo = settings.tempo;
    this.range = range ?? { from: 1, to: surah.ayahs.length };
    this.vocabulary = model.vocabulary;
    this.wordsHidden = wordsHidden;
    this.gateLevel = wordsHidden ? hifzLevelFor(settings.strictness) : null;
    const ayahs = buildSessionAyahs(model.vocabulary, [{ surah: surah.number, fromAyah: this.range.from, toAyah: this.range.to }], makeLookup(surah, model.vocabulary));
    const gate = this.gateLevel === null ? {} : { gate: { level: this.gateLevel } };
    // The context every take runs in, named so a new config from Quran Lab cannot move the takes to a context the engine
    // does not score them in (MASTER_PLAN #48: c16_l64, the calibration's default, measured best on the owner's takes)
    this.context = model.calibration.defaultContext;
    this.session = new RecitationSession({ vocabulary: model.vocabulary, calibration: model.calibration, context: this.context, strictness: settings.strictness, tempo: settings.tempo, ayahs, ...gate });
    this.view = initialView(ayahs);
    this.view.cursorKey = this.cursorKey();
  }

  // Lets a screen follow the view
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // The current view
  getView = (): RecitationView => this.view;

  // Asks for the microphone if needed, then starts recording; takes and chunks arrive as events. A start that fails
  // (a call holds the microphone, the recorder does not open) ends in the error phase with a reason, never a spinner
  // that never stops (#16)
  async start(): Promise<void> {
    if (this.view.phase === 'reciting' || this.view.phase === 'starting' || this.view.phase === 'complete') return;
    this.update({ phase: 'starting', error: null, micDenied: false, pausedBy: null });
    try {
      const permission = await TajweedSdk.requestMicrophonePermission();
      if (!permission.granted) {
        this.update({ phase: 'error', error: t('mic.neededToFollow'), micDenied: true });
        return;
      }
      this.runId = nextRunId();
      this.listen();
      await activateKeepAwakeAsync('recitation');
      await TajweedSdk.startRecitation({ runId: this.runId, context: this.context, keepReplay: currentSettings().keepReplay, sessionStartMs: this.lastSessionMs === 0 ? 0 : this.lastSessionMs + GAP_BETWEEN_RUNS_MS });
      // A run that already stopped by itself (its stop event came first) keeps the phase that event set
      if (this.getView().phase === 'starting') this.update({ phase: 'reciting' });
    } catch (error) {
      this.failedToStart(error);
    }
  }

  // The microphone did not start: listeners and keep-awake go, and the screen says what to do
  private failedToStart(error: unknown): void {
    this.unlisten();
    deactivateKeepAwake('recitation');
    console.warn(`Starting the recitation failed: ${error instanceof Error ? error.message : String(error)}`);
    const busy = errorCode(error) === 'microphone_busy';
    this.update({ phase: 'error', error: t(busy ? 'mic.callTapAgain' : 'mic.couldNotStart') });
  }

  // "See results so far" after stopping part-way: the session ends here and the summary shows what was recited
  finishEarly(): void {
    if (this.view.phase !== 'idle' || this.view.latestKey === null) return;
    this.update({ phase: 'complete', endedEarly: true, slipNote: false, differentWord: null });
  }

  // When the learner first started reciting in this session, by the phone's clock, or null when they never did
  startedAtMs(): number | null {
    return this.firstTakeAtWallMs;
  }

  // How long the microphone was listening in this session, all takes together: today's minutes count only this, not
  // the time the results stay open (owner, 2026-12-01: "25 of 10 min" after the results stayed open)
  recitedTimeMs(): number {
    return this.recitedMs + (this.openTakeSinceWallMs === null ? 0 : Date.now() - this.openTakeSinceWallMs);
  }

  // True while the words are hidden (memorising), false while they are shown (reading along)
  isHidingWords(): boolean {
    return this.wordsHidden;
  }

  // The screen's Hide words / Show words button: reading along, a pause is just a pause
  setWordsHidden(hidden: boolean): void {
    this.wordsHidden = hidden;
  }

  // Stops recording; the last take is finished and scored
  async stop(): Promise<void> {
    if (this.view.phase !== 'reciting') return;
    this.update({ phase: 'stopping' });
    await TajweedSdk.stopRecitation(this.runId);
  }

  // The Hint button (UI_UX_SPEC §5.4): shows the next hidden word of the surah for a moment, and each further tap while
  // it shows adds the word after it (up to three, like a small luqma). Shown words count as peeked, never as slips
  peek(): void {
    // In the hifz gate the Hint button is a step up the help ladder at the expected word (§11.2)
    if (this.gateLevel !== null) {
      this.apply(this.session.gateHint());
      return;
    }
    const showing = this.view.peekKeys;
    const next = showing.length < MAX_PEEK_WORDS ? this.nextHiddenWordKey(showing[showing.length - 1] ?? null) : null;
    if (next !== null) {
      const word = this.view.words[next] ?? hiddenWord(1);
      this.update({ words: { ...this.view.words, [next]: { ...word, peeked: true } }, peekKeys: [...showing, next] });
    }
    if (this.peekTimer !== null) clearTimeout(this.peekTimer);
    this.peekTimer = setTimeout(() => this.update({ peekKeys: [] }), PEEK_MS);
  }

  // "I said it right" (O6), Easy and Normal, after a wrong try in the hifz gate: the word counts as passed and is shown.
  // Logged, so we learn where the app errs
  saidItRight(): void {
    const fail = this.view.gateFail;
    const events = this.session.saidItRight();
    if (fail !== null) console.log(`I said it right: ${fail.wordKey} after ${fail.triesUsed} wrong ${fail.triesUsed === 1 ? 'try' : 'tries'} (level ${this.gateLevel ?? 'none'})`);
    this.update({ gateFail: null });
    this.apply(events);
  }

  // The first word after `afterKey` (or from the cursor) that is drawn on the page and still hidden. The tracker also
  // follows the isti'adha and the Bismillah (keys with ayah 0), which are never hidden words, so those are passed over
  private nextHiddenWordKey(afterKey: string | null): string | null {
    const words = this.session.tracker.words;
    const afterIndex = afterKey === null ? -1 : words.findIndex((word) => word.wordKey === afterKey);
    const start = afterIndex === -1 ? this.session.tracker.cursor : afterIndex + 1;
    for (let index = start; index < words.length; index++) {
      const key = words[index]?.wordKey;
      if (key !== undefined && key !== afterKey && !isOpeningKey(key) && this.view.words[key]?.mark === 'hidden') return key;
    }
    return null;
  }

  // How long "Listen to yourself" can play: this session's audio kept in memory (at most the last 5 minutes, and only
  // while "Keep my last take" is on)
  replayLengthMs(): number {
    return this.lastSessionMs - Math.max(0, this.lastSessionMs - REPLAY_KEPT_MS);
  }

  // "Listen to yourself" from some milliseconds into the kept audio to its end (the seek bar); returns how long it plays
  // in ms, or 0 when there is nothing to play
  playSessionFrom(offsetMs: number): number {
    this.playbackEpoch++;
    const toMs = this.lastSessionMs;
    const fromMs = Math.min(toMs, Math.max(0, toMs - REPLAY_KEPT_MS) + Math.max(0, offsetMs));
    if (toMs - fromMs <= 0) return 0;
    TajweedSdk.stopReplay();
    return TajweedSdk.playReplay(fromMs, toMs) ? toMs - fromMs : 0;
  }

  // The learner's Save (UI_UX_SPEC §7, owner decision 2026-11-27): the audio "Listen to yourself" plays, as a file in
  // the phone's Music/HifzAI folder; resolves with where it was saved
  async saveRecording(name: string): Promise<string> {
    const times = this.recordingTimes();
    return TajweedSdk.saveRecording(times.fromMs, times.toMs, name);
  }

  // Whether this phone can Save a recording (Android 10 and later); Share works on every phone
  canSaveRecording(): boolean {
    return TajweedSdk.canSaveRecording();
  }

  // The learner's Share: the same audio as a file, handed to the app they pick in Android's share sheet
  async shareRecording(name: string): Promise<void> {
    const times = this.recordingTimes();
    await TajweedSdk.shareRecording(times.fromMs, times.toMs, name);
  }

  // The session times of the audio kept in memory (at most the last 15 minutes of this session)
  private recordingTimes(): { fromMs: number; toMs: number } {
    return { fromMs: Math.max(0, this.lastSessionMs - REPLAY_KEPT_MS), toMs: this.lastSessionMs };
  }

  // Stops "Listen to yourself" or a word's replay
  stopPlayback(): void {
    this.playbackEpoch++;
    TajweedSdk.stopReplay();
  }

  // Changes whenever the learner's recitation starts or stops playing, so "Listen to yourself" can tell that something
  // else (a word's "How you said it", a closed sheet) took over the audio and stop its seek bar
  playbackOwner(): number {
    return this.playbackEpoch;
  }

  // The learner has seen (or acted on) the speed suggestion
  dismissPaceSuggestion(): void {
    this.update({ paceSuggestion: null });
  }

  // Leaves the screen: stops this controller's run (never a newer screen's), forgets the replay audio (it never
  // outlives the session) and drops the listeners
  async dispose(): Promise<void> {
    if (this.peekTimer !== null) clearTimeout(this.peekTimer);
    if (this.slipNoteTimer !== null) clearTimeout(this.slipNoteTimer);
    this.luqmaRun++;
    stopLuqma();
    this.stopScoringTasks();
    this.unlisten();
    deactivateKeepAwake('recitation');
    if (this.runId === 0) return;
    await TajweedSdk.stopRecitation(this.runId);
    TajweedSdk.clearReplay();
  }

  // The sounds the model expects for a word, by name (for showing which letter a slip is about); null for a word the
  // model says in several parts (a disjoint-letter opening such as الٓمٓ)
  wordUnitNames(wordKey: string): string[] | null {
    const parts = this.session.tracker.words.filter((word) => word.wordKey === wordKey);
    if (parts.length !== 1) return null;
    return (parts[0]?.units ?? []).map((unit) => this.vocabulary.names[unit] ?? '');
  }

  // Plays the learner's own audio of a word ("▶ Me"), when replay is on and the word was heard
  playWord(wordKey: string): number {
    const words = this.session.tracker.words;
    const tokens = words.filter((word) => word.wordKey === wordKey).flatMap((word) => word.heard);
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    this.playbackEpoch++;
    if (first !== undefined && last !== undefined) return playClip(first.firstMs - REPLAY_LEAD_MS, last.lastMs + LOG_FRAME_MS + REPLAY_TAIL_MS);
    return this.playSaidInstead(words.findIndex((word) => word.wordKey === wordKey));
  }

  // A word with no sound of its own (it may have been skipped, or another word said instead): plays what the learner
  // said in its place, from the end of the word heard before it to the start of the word heard after it (owner,
  // 2026-11-21: "show what the user said instead")
  private playSaidInstead(index: number): number {
    if (index < 0) return 0;
    const words = this.session.tracker.words;
    const before = words.slice(0, index).reverse().find((word) => word.heard.length > 0)?.heard.at(-1);
    const after = words.slice(index + 1).find((word) => word.heard.length > 0)?.heard[0];
    if (before === undefined && after === undefined) return 0;
    const fromMs = before !== undefined ? before.lastMs : (after?.firstMs ?? 0) - SAID_INSTEAD_MAX_MS;
    const toMs = after !== undefined ? after.firstMs + LOG_FRAME_MS : fromMs + SAID_INSTEAD_MAX_MS;
    return playClip(Math.max(0, fromMs - REPLAY_LEAD_MS), Math.min(toMs, fromMs + SAID_INSTEAD_MAX_MS) + REPLAY_TAIL_MS);
  }

  // Subscribes to the native module's events of this controller's current run (an old take's late events never reach
  // the new take, #13)
  private listen(): void {
    this.unlisten();
    const run = this.runId;
    this.subscriptions = [
      TajweedSdk.addListener('onTakeStarted', (event) => {
        if (event.run === run) this.onTakeStarted(event.sessionStartMs);
      }),
      TajweedSdk.addListener('onChunk', (chunk) => {
        if (chunk.run === run) this.onChunk(chunk);
      }),
      TajweedSdk.addListener('onTakeEnded', (event) => {
        if (event.run === run) this.onTakeEnded();
      }),
      TajweedSdk.addListener('onLevel', (level) => {
        if (level.run !== run) return;
        this.levels.set(level);
        if (!level.quiet) this.noteVoice();
      }),
      TajweedSdk.addListener('onNote', ({ message }) => this.update({ notes: [...this.view.notes, message].slice(-MAX_NOTES) })),
      TajweedSdk.addListener('onStopped', (event) => {
        if (event.run === run) this.onStopped(event.reason, event.error);
      }),
    ];
  }

  // A voice heard: the first since the last word starts the clock for "I can't follow yet"
  private noteVoice(): void {
    if (this.voiceSinceLastWord) return;
    this.voiceSinceLastWord = true;
    this.voiceStartedAtWallMs = Date.now();
  }

  // Removes the native listeners
  private unlisten(): void {
    this.subscriptions.forEach((subscription) => subscription.remove());
    this.subscriptions = [];
  }

  // A new take: fresh growing heads, and the engine told where the take starts on the session clock
  private onTakeStarted(sessionStartMs: number): void {
    const classes = this.vocabulary.names.length;
    this.heads = { logProbs: new GrowingHead(LOG_FRAME_MS, classes), inter1: new GrowingHead(LOG_FRAME_MS, classes), timing: new GrowingHead(TIMING_FRAME_MS, classes) };
    this.takeStartMs = sessionStartMs;
    this.takeStartedAtWallMs = Date.now();
    this.firstTakeAtWallMs = this.firstTakeAtWallMs ?? this.takeStartedAtWallMs;
    this.openTakeSinceWallMs = this.openTakeSinceWallMs ?? this.takeStartedAtWallMs;
    this.loggedBehind = false;
    this.lastWordAtWallMs = this.takeStartedAtWallMs;
    this.voiceSinceLastWord = false;
    this.takeHeard = [];
    this.session.startTake(sessionStartMs, this.heads);
    this.update({ cantFollow: false, stoppedQuiet: false });
  }

  // One chunk: its heads grow the take's heads, its settled tokens go to the engine, settled runs get scored
  private onChunk(chunk: ChunkEvent): void {
    const heads = this.heads;
    if (heads === null) return;
    const startedAt = Date.now();
    this.logIfBehind(chunk.endMs, startedAt);
    if (chunk.heads.log_probs !== undefined) (heads.logProbs as GrowingHead).add(chunk.heads.log_probs);
    if (chunk.heads.inter1_log_probs !== undefined) (heads.inter1 as GrowingHead).add(chunk.heads.inter1_log_probs);
    if (chunk.heads.timing_log_probs !== undefined) (heads.timing as GrowingHead).add(chunk.heads.timing_log_probs);
    this.lastSessionMs = this.takeStartMs + chunk.endMs;
    // Where the tentative tail ends: a pause is measured from the last sound heard, settled or not (#51)
    const tail = chunk.tentativeUntilMs === null ? {} : { tentativeUntilMs: chunk.tentativeUntilMs };
    const events = this.session.pushChunk({ endMs: chunk.endMs, settledTokens: chunk.tokens, isFinal: chunk.isFinal, ...tail });
    events.push(...this.session.scoreSettledRuns(heads, SCORING_PIECES_PER_TASK));
    logIfSlow('a chunk', startedAt);
    if (this.takeHeard.length < LOG_HEARD_MAX_SOUNDS) this.takeHeard.push(...chunk.tokens.map((token) => token.id));
    this.apply(events);
    this.scheduleScoring();
    this.watchProgress();
  }

  // While listening with no word followed: after NUDGE_AFTER_MS with a voice heard, the screen asks for a louder
  // recitation closer to the phone; after AUTO_STOP_AFTER_MS the microphone stops, and the mic carries on from there
  private watchProgress(): void {
    if (this.view.phase !== 'reciting') return;
    const sinceWordMs = Date.now() - this.lastWordAtWallMs;
    if (sinceWordMs >= AUTO_STOP_AFTER_MS) {
      this.update({ cantFollow: false, stoppedQuiet: true });
      void this.stop();
      return;
    }
    const sinceVoiceMs = Date.now() - Math.max(this.lastWordAtWallMs, this.voiceStartedAtWallMs);
    const cantFollow = this.voiceSinceLastWord && sinceVoiceMs >= NUDGE_AFTER_MS;
    if (cantFollow !== this.view.cantFollow) this.update({ cantFollow });
  }

  // Logs once per take when the chunk being handled is more than LOG_BEHIND_MS behind the recitation it belongs to
  private logIfBehind(chunkEndMs: number, nowWallMs: number): void {
    const behindMs = nowWallMs - this.takeStartedAtWallMs - chunkEndMs;
    if (this.loggedBehind || behindMs < LOG_BEHIND_MS) return;
    this.loggedBehind = true;
    console.warn(`Recitation engine is ${(behindMs / 1000).toFixed(1)} s behind the recitation (at ${(chunkEndMs / 1000).toFixed(1)} s of the take)`);
  }

  // Scores what is still waiting a piece at a time, each piece in its own task, so the screen draws and taps are
  // answered between pieces
  private scheduleScoring(): void {
    if (this.scoringTimer !== null || !this.session.hasPendingScoring()) return;
    this.scoringTimer = setTimeout(() => {
      this.scoringTimer = null;
      if (this.heads === null) return;
      const startedAt = Date.now();
      const events = this.session.scoreSettledRuns(this.heads, SCORING_PIECES_PER_TASK);
      logIfSlow('a scoring piece', startedAt);
      this.apply(events);
      this.scheduleScoring();
    }, 0);
  }

  // Cancels a scoring task still waiting (the take ended and scores everything itself, or the screen closed)
  private stopScoringTasks(): void {
    if (this.scoringTimer !== null) clearTimeout(this.scoringTimer);
    this.scoringTimer = null;
  }

  // The take ended (stop, renewal, background): what is left gets settled and scored
  private onTakeEnded(): void {
    if (this.heads === null) return;
    console.log(`Take heard ${this.takeHeard.length} sounds: ${this.takeHeard.map((id) => this.vocabulary.names[id] ?? '?').join(' ')}`);
    this.stopScoringTasks();
    this.apply(this.session.finishTake(this.heads));
    this.heads = null;
  }

  // The recording stopped; a finished session stays complete. A pause the learner did not ask for (the app went to the
  // background, a call) is said on the paused panel (#38). A luqma still playing stops with it
  private onStopped(reason: string, error: string | null): void {
    deactivateKeepAwake('recitation');
    if (this.openTakeSinceWallMs !== null) this.recitedMs += Date.now() - this.openTakeSinceWallMs;
    this.openTakeSinceWallMs = null;
    this.levels.set(null);
    this.luqmaRun++;
    stopLuqma();
    if (this.view.phase === 'complete') return;
    if (error !== null) {
      this.update({ phase: 'error', error: t('mic.recordingStopped', { error }), luqmaKeys: [] });
      return;
    }
    const pausedBy = reason === 'background' ? 'background' : reason === 'interrupted' ? 'call' : null;
    this.update({ phase: 'idle', pausedBy, luqmaKeys: [], notes: reason === 'stopped' ? this.view.notes : [...this.view.notes, t('mic.paused', { reason })].slice(-MAX_NOTES) });
  }

  // Applies the engine's events to the words, then buzzes for a possible slip (or a wrong try in the hifz gate). Scores
  // come last, once every word's mark is known: in the gate a score applies only to a word recited and passed (a failed
  // try's score is the note's; a word shown by the ladder or a luqma needed help, so it has no verdict). A luqma's words
  // stay hidden here and appear one by one as they are recited
  private apply(events: WordEvent[]): void {
    if (events.length === 0) return;
    const words = { ...this.view.words };
    const addedAfter = { ...this.view.addedAfter };
    let { stuckKey, stuckLevel, harakaMs, paceSuggestion, bismillahNotHeard, phase, latestKey, gateFail, needsPractice, hintNote } = this.view;
    const luqma = events.find((event) => event.type === 'luqma');
    const luqmaKeys = new Set(luqma?.wordKeys ?? []);
    for (const event of events) {
      if (event.type === 'scored' || ('wordKey' in event && luqmaKeys.has(event.wordKey) && event.type === 'revealed')) continue;
      if (event.type === 'paceMismatch') paceSuggestion = event.suggested;
      if (event.type === 'revealed') words[event.wordKey] = revealPart(words[event.wordKey], event.part, event.corrected);
      if (event.type === 'tentative') words[event.wordKey] = revealPart(words[event.wordKey], event.part, false);
      if ((event.type === 'revealed' && !event.corrected) || event.type === 'tentative') latestKey = event.wordKey;
      if (event.type === 'skipped' || event.type === 'wrong') words[event.wordKey] = markWord(words[event.wordKey], event.type);
      // A different word said where this word is expected, the learner stopped: red at once, the cursor stays on it
      if (event.type === 'differentSaid') words[event.wordKey] = markWord(words[event.wordKey], 'wrong');
      if (event.type === 'gateTry') gateFail = event.verdict === 'pass' ? null : this.gateFailOf(event, gateFail);
      if (event.type === 'gateShown') words[event.wordKey] = markWord(words[event.wordKey], 'hinted');
      if (event.type === 'gateShown' || event.type === 'gateOverride') gateFail = null;
      if (event.type === 'needsPractice') needsPractice = true;
      // The help ladder (2026-11-29): a nudge shows the hidden word's first letter, the word shown stays in the helped look
      // while the learner says it, and Strict's note asks to tap Hint
      if (event.type === 'gateHelp' && event.step === 'nudge') {
        stuckKey = event.wordKey;
        stuckLevel = 2;
        // Counted as a small help (peeked) in the summary and in the Tutor's grade, never as a slip
        words[event.wordKey] = { ...(words[event.wordKey] ?? hiddenWord(1)), peeked: true };
      }
      if (event.type === 'gateHelp' && event.step === 'show') words[event.wordKey] = helpedWord(words[event.wordKey]);
      if (event.type === 'gateHelp' && event.step === 'note') hintNote = true;
      if (event.type === 'revealed' || event.type === 'gateTry') hintNote = false;
      if (event.type === 'added' && event.afterWordKey !== null) addedAfter[event.afterWordKey] = (addedAfter[event.afterWordKey] ?? 0) + 1;
      if (event.type === 'addedCleared') delete addedAfter[event.afterWordKey];
      if (event.type === 'prefixSkipped') bismillahNotHeard = true;
      if (event.type === 'paceUpdate') harakaMs = event.harakaMs;
      if (event.type === 'sessionComplete') phase = 'complete';
      // The hint ladder helps only when the words are hidden; reading along, a pause is just a pause
      if (event.type === 'stuck' && this.wordsHidden) {
        stuckKey = event.wordKey;
        stuckLevel = event.level;
        if (event.level >= 3) words[event.wordKey] = markWord(words[event.wordKey], 'hinted');
        // The whole word shown by the hint counts as needing help in the hifz gate, as the Hint button does (§11.2)
      }
      if (event.type === 'revealed' || event.type === 'tentative' || event.type === 'skipped' || event.type === 'wrong' || event.type === 'differentSaid' || event.type === 'gateTry') {
        stuckLevel = 0;
        this.lastWordAtWallMs = Date.now();
        this.voiceSinceLastWord = false;
      }
    }
    for (const event of events) {
      logTrackerMark(event);
      if (event.type !== 'scored') continue;
      logVerdict(event);
      if (this.gateLevel !== null && words[event.wordKey]?.mark !== 'revealed') continue;
      words[event.wordKey] = event.corrected === true ? correctWord(words[event.wordKey], event.verdict, event.shown, event.redAt) : scoreWord(words[event.wordKey], event.verdict, event.shown, event.redAt);
    }
    const cantFollow = this.view.cantFollow && Date.now() - Math.max(this.lastWordAtWallMs, this.voiceStartedAtWallMs) >= NUDGE_AFTER_MS;
    this.update({ words, addedAfter, stuckKey, stuckLevel, harakaMs, paceSuggestion, bismillahNotHeard, phase, latestKey, cantFollow, gateFail, needsPractice, hintNote, cursorKey: this.cursorKey() });
    if (phase === 'complete') void TajweedSdk.stopRecitation(this.runId);
    // A luqma plays even when it ends the session (Strict), so the learner hears the word before the practice screen
    if (luqma !== undefined) void this.runLuqma(luqma.wordKeys, phase !== 'complete');
    if (this.gateLevel !== null) {
      vibrateForGate(events);
      return;
    }
    vibrateFor(events);
    this.noteSlips(events);
  }

  // The note after a wrong try in the hifz gate: how many tries are used of how many, and whether "I said it right" is
  // offered (Easy and Normal, while the word is still being tried)
  private gateFailOf(event: Extract<WordEvent, { type: 'gateTry' }>, previous: RecitationView['gateFail']): RecitationView['gateFail'] {
    const level = this.gateLevel ?? 'normal';
    const triesLeft = event.triesLeft ?? 0;
    return { wordKey: event.wordKey, triesUsed: event.tryNumber, triesAllowed: TRIES_BEFORE_LUQMA, canOverride: level !== 'strict', count: (previous?.count ?? 0) + 1 };
  }

  // A luqma (O4): the microphone muted, each word shown as needing help while its recording plays, then the microphone
  // back; a luqma cut short (Stop, leaving the screen) shows its remaining words at once
  private async runLuqma(wordKeys: string[], micOn = true): Promise<void> {
    const run = ++this.luqmaRun;
    this.update({ luqmaKeys: wordKeys, gateFail: null });
    await playLuqma(wordKeys, (wordKey) => this.showHelpedWords([wordKey]), () => run === this.luqmaRun, micOn);
    this.showHelpedWords(wordKeys);
    if (run === this.luqmaRun) this.update({ luqmaKeys: [] });
  }

  // Shows words as needing help (a luqma's), the last of them as the word just heard
  private showHelpedWords(wordKeys: string[]): void {
    const words = { ...this.view.words };
    const hidden = wordKeys.filter((wordKey) => words[wordKey]?.mark === 'hidden');
    if (hidden.length === 0) return;
    for (const wordKey of hidden) words[wordKey] = helpedWord(words[wordKey]);
    this.update({ words, latestKey: hidden[hidden.length - 1] ?? this.view.latestKey });
  }

  // After a possible slip, shows for a few seconds that saying the ayah again fixes it; a correction hides the note
  private noteSlips(events: WordEvent[]): void {
    const corrected = events.some((event) => (event.type === 'scored' && event.corrected === true) || (event.type === 'revealed' && event.corrected));
    if (corrected) {
      this.update({ slipNote: false, differentWord: null });
      return;
    }
    if (!events.some(isSlipEvent)) return;
    const wrong = events.find((event) => event.type === 'wrong' || event.type === 'differentSaid');
    const differentWord = wrong === undefined ? this.view.differentWord : { wordKey: wrong.wordKey, retryKeys: wordsBefore(wrong.wordKey, RETRY_FROM_WORDS), count: (this.view.differentWord?.count ?? 0) + 1 };
    this.update({ slipNote: true, differentWord });
    if (this.slipNoteTimer !== null) clearTimeout(this.slipNoteTimer);
    this.slipNoteTimer = setTimeout(() => this.update({ slipNote: false, differentWord: null }), SLIP_NOTE_MS);
  }

  // The word key at the Tracker's cursor
  private cursorKey(): string | null {
    const tracker = this.session.tracker;
    return tracker.words[tracker.cursor]?.wordKey ?? null;
  }

  // Replaces part of the view and tells the screen
  private update(change: Partial<RecitationView>): void {
    this.view = { ...this.view, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

// Writes each word's verdict to the phone's log (word, colour, corrected, score; never audio), so a word that behaves
// oddly on the phone can be traced afterwards over USB
function logVerdict(event: Extract<WordEvent, { type: 'scored' }>): void {
  const corrected = event.corrected === true ? ' corrected' : '';
  console.log(`Word ${event.wordKey}/${event.part}: ${event.verdict}${corrected} (score ${event.wordScore.toFixed(2)})`);
}

// Writes the Tracker's word marks to the phone's log as logVerdict does for scores: a skipped or different word, words
// added after a word and their clearing, and restarts (a red mark that is not a score was missing from the log, 2026-11-30)
function logTrackerMark(event: WordEvent): void {
  if (event.type === 'skipped' || event.type === 'wrong' || event.type === 'differentSaid') console.log(`Word ${event.wordKey}/${event.part}: ${event.type}`);
  if (event.type === 'added') console.log(`Added after ${event.afterWordKey ?? 'the start'} (${event.units.length} sounds)`);
  if (event.type === 'addedCleared') console.log(`Added after ${event.afterWordKey}: cleared`);
  if (event.type === 'restart') console.log(`Restart at ${event.atWordKey}`);
}

// Logs one engine task that took longer than LOG_SLOW_TASK_MS
function logIfSlow(what: string, startedAtMs: number): void {
  const tookMs = Date.now() - startedAtMs;
  if (tookMs > LOG_SLOW_TASK_MS) console.warn(`Recitation engine: ${what} took ${tookMs} ms`);
}

// True for the isti'adha (0:0:n) and Bismillah (s:0:n) keys the tracker follows before ayah 1
function isOpeningKey(wordKey: string): boolean {
  return wordKey.split(':')[1] === '0';
}

// True for an event that marks a possible slip: a skipped or different word, or a red score that is not a correction
function isSlipEvent(event: WordEvent): boolean {
  return event.type === 'skipped' || event.type === 'wrong' || event.type === 'differentSaid' || (event.type === 'scored' && event.verdict === 'red' && event.corrected !== true);
}

// Plays a stretch of the kept recitation; returns how long it plays in ms (0 when none of it is held)
function playClip(fromMs: number, toMs: number): number {
  return TajweedSdk.playReplay(fromMs, toMs) ? Math.max(0, toMs - fromMs) : 0;
}

// One buzz when this batch of events marked a possible slip: the strong one for a different word
function vibrateFor(events: WordEvent[]): void {
  if (events.some((event) => event.type === 'wrong' || event.type === 'differentSaid')) buzzForDifferentWord();
  else if (events.some(isSlipEvent)) buzzForSlip();
}

// In the hifz gate: the strong buzz at a wrong try (O3), and nothing else (the word stays hidden, so there is no mark)
function vibrateForGate(events: WordEvent[]): void {
  if (events.some((event) => event.type === 'gateTry' && event.verdict === 'fail')) buzzForDifferentWord();
}

// Up to `count` words of the same ayah just before a word ("Try again from …"), never the Bismillah's
function wordsBefore(wordKey: string, count: number): string[] {
  const [surah, ayah, word] = wordKey.split(':').map(Number);
  if (surah === undefined || ayah === undefined || word === undefined || ayah === 0) return [];
  const keys: string[] = [];
  for (let position = Math.max(1, word - count); position < word; position++) keys.push(`${surah}:${ayah}:${position}`);
  return keys;
}

// A word with every part hidden
function hiddenWord(partCount: number): WordView {
  return { mark: 'hidden', verdict: null, corrected: false, findings: [], revealedParts: [], partCount, peeked: false, redAt: [] };
}

// The starting view: every word of the session hidden (a disjoint-letter word has one part per letter)
function initialView(ayahs: SessionAyahInput[]): RecitationView {
  const words: Record<string, WordView> = {};
  for (const ayah of ayahs) {
    for (const word of ayah.words) words[word.wordKey] = hiddenWord(word.partCount);
  }
  return { phase: 'idle', error: null, micDenied: false, words, cursorKey: null, latestKey: null, stuckKey: null, stuckLevel: 0, addedAfter: {}, harakaMs: null, paceSuggestion: null, peekKeys: [], slipNote: false, differentWord: null, bismillahNotHeard: false, endedEarly: false, cantFollow: false, stoppedQuiet: false, pausedBy: null, gateFail: null, luqmaKeys: [], needsPractice: false, hintNote: false, notes: [] };
}

// One part of a word heard (previewed or committed); the word shows once every part is (a hinted word stays hinted)
function revealPart(word: WordView | undefined, part: number, corrected: boolean): WordView {
  const current = word ?? hiddenWord(1);
  const revealedParts = current.revealedParts.includes(part) ? current.revealedParts : [...current.revealedParts, part];
  const complete = revealedParts.length >= current.partCount || corrected;
  const mark: WordMark = current.mark === 'hinted' ? 'hinted' : complete ? 'revealed' : current.mark;
  return { ...current, revealedParts, mark, corrected: current.corrected || corrected };
}

// A word marked skipped, wrong or hinted
function markWord(word: WordView | undefined, mark: WordMark): WordView {
  return { ...(word ?? hiddenWord(1)), mark };
}

// A word shown because the learner needed help (a luqma's): every part shown, in the hinted look, with no verdict
function helpedWord(word: WordView | undefined): WordView {
  const current = word ?? hiddenWord(1);
  return { ...current, mark: 'hinted', verdict: null, revealedParts: Array.from({ length: current.partCount }, (_unused, index) => index + 1) };
}

// A word marked red and then said again better: the new verdict replaces the red one, and the word shows as corrected
function correctWord(word: WordView | undefined, verdict: WordVerdict, shown: SiteFinding[], redAt: Strictness[]): WordView {
  return { ...(word ?? hiddenWord(1)), verdict, findings: shown, redAt, corrected: true };
}

// A word's verdict after scoring; a word in parts keeps its worst verdict
function scoreWord(word: WordView | undefined, verdict: WordVerdict, shown: SiteFinding[], redAt: Strictness[]): WordView {
  const current = word ?? hiddenWord(1);
  const rank: Record<WordVerdict, number> = { clean: 0, unclear: 1, amber: 2, red: 3 };
  const keep = current.verdict !== null && rank[current.verdict] > rank[verdict];
  return { ...current, verdict: keep ? current.verdict : verdict, findings: keep ? current.findings : shown, redAt: keep ? current.redAt : redAt };
}

// The engine's view of the reference: the model's units for each ayah (through the native module), grouped into
// words at the word bar and linked to our words (two rules for disjoint letters and written spaces, MUSHAF_DATA §5.1),
// and each word's Quran-wide look-alikes from the built-in list (#52)
function makeLookup(surah: AppSurah, vocabulary: Vocabulary): ReferenceLookup {
  const cache = new Map<string, ReferenceAyahInput>();
  const hamzatWasl = new Map<string, boolean>();
  for (const ayah of surah.ayahs) for (const word of ayah.words) hamzatWasl.set(word.key, word.startsWithHamzatWasl);
  const opening: AppAyah = { key: '1:1', ayah: 1, end: null, words: bismillahWords() };
  // Each word's Uthmani text, so the engine builds stopping and joined forms from the written word (ALIGNMENT_ENGINE §6.3)
  const texts = new Map<string, string>();
  for (const ayah of [opening, ...surah.ayahs]) for (const word of ayah.words) texts.set(word.key, word.textUthmani);
  const lookalikeStems = lookalikeStemsFor(vocabulary);
  return {
    ...(lookalikeStems === undefined ? {} : { lookalikeStems }),
    ayah: (key) => {
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const appAyah = key === '1:1' ? opening : surah.ayahs.find((candidate) => candidate.key === key);
      if (appAyah === undefined) return undefined;
      const linked = linkReferenceAyah(appAyah, vocabulary);
      cache.set(key, linked);
      return linked;
    },
    startsWithHamzatWasl: (wordKey) => hamzatWasl.get(wordKey) ?? false,
    wordText: (wordKey) => texts.get(wordKey),
  };
}

// Links one ayah's reference units to our words, or throws naming the ayah
function linkReferenceAyah(appAyah: AppAyah, vocabulary: Vocabulary): ReferenceAyahInput {
  const [surah, ayah] = appAyah.key.split(':').map(Number);
  const units = TajweedSdk.getReferenceUnits(surah ?? 0, ayah ?? 0);
  const result = linkAyahToReference(toQuranAyah(appAyah), splitAtWordBars(units, vocabulary.wordBar));
  if (!result.ok) throw new Error(`Ayah ${result.ayahKey} could not be linked to the model's reference: ${result.reason}`);
  return result.ayah;
}

// Splits the reference's unit ids into words at each word bar (a bar belongs to the word before it)
function splitAtWordBars(units: number[], wordBar: number): number[][] {
  const words: number[][] = [];
  let current: number[] = [];
  for (const unit of units) {
    if (unit !== wordBar) {
      current.push(unit);
      continue;
    }
    if (current.length > 0) words.push(current);
    current = [];
  }
  if (current.length > 0) words.push(current);
  return words;
}

// The fields the linker reads, from the bundled ayah
function toQuranAyah(appAyah: AppAyah): QuranAyah {
  const [surah, ayah] = appAyah.key.split(':').map(Number);
  return {
    key: appAyah.key,
    surah: surah ?? 0,
    ayah: ayah ?? 0,
    end: null,
    words: appAyah.words.map((word: AppWord) => ({
      key: word.key,
      surah: surah ?? 0,
      ayah: ayah ?? 0,
      word: word.word,
      textUthmani: word.textUthmani,
      textMatch: word.textMatch,
      textMatchAlef: word.textMatch,
      textTashkeel: word.textUthmani,
      codeV1: null,
      page: word.page,
      line: word.line,
      isAyahEnd: false,
      startsWithHamzatWasl: word.startsWithHamzatWasl,
    })),
  };
}
