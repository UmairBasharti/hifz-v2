// Listen (PRODUCT_PLAN #10, owner 2026-11-21): a qari recites the chosen ayahs while the page fills in word by word. Every
// word starts dim, turns dark once the qari has said it, and the word he is on is green, so the eye never loses him.
// The qari plays ayah by ayah from quran.com's per-ayah files (verses.quran.com), the next ayah loaded ahead so there is
// no gap, and each ayah's word times come from quran.com's API when Listen opens, with the audio. A whole-surah file
// is not used: Abdul Basit's are variable-bitrate, and in a long one (Al-Baqarah, 2 h 24 min) Android can only guess
// where an ayah starts, so 2:285 played another ayah (owner, 2026-11-21). The ayahs can be repeated, slowed or sped
// up, and the seek bar moves through them; the repeats go over all the chosen ayahs together, or over each ayah before
// the next (B6, for memorising). The microphone is never on while the qari plays, so his voice is never taken for the
// learner's recitation. He keeps playing with the screen off, with play / pause on the lock screen (O11: Android stops
// background audio after a few minutes unless the player playing is the lock screen's). The qari, speed and repeats
// chosen are remembered (Settings shows them too). Every player holds an Android media session for as long as it
// exists, and a Bluetooth headset connecting presses Play on the last one (owner, 2026-11-29: al-Minshawi started in
// his earphones when he had started nothing), so the players are freed whenever the qari rests: paused for a while,
// paused with the app in the background or his screen out of sight, or finished. Play starts him again where he was
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import type { AudioPlayer, AudioStatus } from 'expo-audio';
import { AppState } from 'react-native';
import type { NativeEventSubscription } from 'react-native';
import { indoPakSurah } from '../data/indopak';
import { surahByNumber, surahInfo } from '../data/quran';
import type { AppAyah } from '../data/quran';
import { t } from '../i18n';
import type { AyahRange, WordView } from './controller';
import { RECITERS } from './listen-options';
import type { Reciter } from './listen-options';
import { audioUrl, NotForThisSurah, onSavedAudioChange, savedTimings, surahTimings } from './qari-audio';
import type { ApiAyahAudio } from './qari-audio';
import { currentSettings, updateSettings } from './settings';
import { wordTimesForAyah } from './word-times';
import type { WordTime } from './word-times';

export { PAUSES, RECITERS, REPEATS, SPEEDS } from './listen-options';
export type { ListenPause, Reciter } from './listen-options';
import type { ListenPause } from './listen-options';

// One word of the qari's recitation, with when he says it (ms from the start of the chosen ayahs)
type TimedWord = { key: string; start: number; end: number };

// One chosen ayah: its file, where it starts in that file (0 for an ayah's own file; its place in the surah's file for
// a qari who comes as one file per surah), and where it sits in the chosen ayahs (approximate: the API rounds the
// duration)
type AyahAudio = { ayah: number; url: string; fileStartMs: number; offset: number; length: number };

// Where to start after loading: a word (the one the last qari was on), else the start of an ayah (0: the first chosen)
type StartPoint = { ayah: number; wordKey: string | null };

export type ListenView = {
  open: boolean;
  playing: boolean;
  loading: boolean;
  reciter: Reciter;
  repeats: number;
  // The repeats are of each ayah in turn (B6), not of all the chosen ayahs together
  repeatEach: boolean;
  speed: number;
  // The pause after each ayah, and whether the qari is in it now
  pause: ListenPause;
  waiting: boolean;
  // The pass (1 to repeats: through all the ayahs, or of the ayah playing when each repeats), the ayah the qari is on,
  // and where in them he is, in ms from their start
  pass: number;
  ayah: number;
  positionMs: number;
  lengthMs: number;
  // The page's look: the words he has said (dark) and the one he is on (green)
  words: Record<string, WordView>;
  wordKey: string | null;
  error: string | null;
};

const SAID: WordView = { mark: 'revealed', verdict: null, corrected: false, findings: [], revealedParts: [], partCount: 1, peeked: false, redAt: [] };
const NOT_YET: WordView = { mark: 'hidden', verdict: null, corrected: false, findings: [], revealedParts: [], partCount: 1, peeked: false, redAt: [] };
const UPDATE_MS = 100;
// "Previous ayah" this far into an ayah goes back to its start; sooner, to the ayah before
const RESTART_AYAH_MS = 1500;
// A moment of quiet kept after an ayah's last word when its length is estimated
const AYAH_TAIL_MS = 300;
// Everything in a word's Uthmani text that is not a letter (marks, signs), dropped to weigh a word by its letters
const ARABIC_NON_LETTERS = /[^\u0621-\u064A\u0671]/g;
// In a surah's file, an ayah that starts within this of the last one's end follows straight on (no seek, no gap)
const FOLLOWS_ON_MS = 80;
// After a seek, the player counts as there once it reports within this of the target, or after SEEK_WAIT_MS anyway
const SEEK_LANDED_MS = 1000;
const SEEK_WAIT_MS = 2500;
// The short pause after an ayah, and what is added to the ayah's own length for the learner to say it after the qari
const SHORT_PAUSE_MS = 3000;
const REPEAT_PAUSE_EXTRA_MS = 1000;
// Paused this long on his screen, the qari rests (his players freed)
const PAUSED_REST_MS = 2 * 60 * 1000;
// A player stopped this long by itself was paused from outside (the lock screen, a headset, a call); it is not counted
// in the first moments after this screen plays or pauses it
const PLAY_SETTLE_MS = 1500;

// The qari reciting one surah's chosen ayahs, for one recite screen
export class ListenController {
  private view: ListenView;
  private readonly listeners = new Set<() => void>();
  private ayahs: AyahAudio[] = [];
  private timeline: TimedWord[] = [];
  private notYet: Record<string, WordView> = {};
  // Every word of the chosen ayahs in reading order, and each one's place in it: a word the qari's timings leave out is
  // still grey until he passes it (owner, 2026-11-30: مٰلِكِ يَوْمِ stayed black with Abdul Basit, its timing missing)
  private readingOrder: string[] = [];
  private placeInOrder = new Map<string, number>();
  private saidUpTo = -1;
  // The ayah playing (index in ayahs) and its player, and the next ayah's player, loaded ahead
  private current = 0;
  private player: AudioPlayer | null = null;
  private upcoming: { index: number; player: AudioPlayer } | null = null;
  // The two players this screen reuses for every ayah (Android allows an app only a few)
  private pool: AudioPlayer[] = [];
  // Each load gets a number, so a slow fetch for a qari no longer chosen is ignored
  private loadNumber = 0;
  // Where the player was last sent in its file, and when: until it gets there, its reports still give the old place
  // (in a surah's file the ayah would seem to end again and again, and each ayah's repeats were used up at once)
  private seekLanding: { targetMs: number; sentAt: number } | null = null;
  // The pause after an ayah: its timer, and the ayah it follows (kept when the learner pauses during it, so Play goes on)
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private pausedAfter: AyahAudio | null = null;
  // When the qari rests while paused; when the player was last told to play or pause here; since when it has been
  // stopped by itself
  private restTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPlayAt = 0;
  private lastPauseAt = 0;
  private stoppedSince: number | null = null;
  private outsideCheck: ReturnType<typeof setTimeout> | null = null;
  private readonly appState: NativeEventSubscription;
  private readonly stopFollowingSaved: () => void;

  // repeatsAtStart: how many times to recite this time, without changing the learner's choice (Repeat this ayah)
  constructor(readonly surah: number, private readonly range: AyahRange, repeatsAtStart?: number) {
    const saved = currentSettings();
    const reciter = RECITERS.find((candidate) => candidate.id === saved.reciter) ?? (RECITERS[0] as Reciter);
    this.view = { open: false, playing: false, loading: false, reciter, repeats: repeatsAtStart ?? saved.listenRepeats, repeatEach: saved.listenRepeatEach, speed: saved.listenSpeed, pause: saved.listenPause, waiting: false, pass: 1, ayah: range.from, positionMs: 0, lengthMs: 0, words: {}, wordKey: null, error: null };
    // The app leaving the screen (Home, the screen turned off) while he is paused: he rests at once. Coming back, the
    // screen catches up with a pause made on the lock screen while it was away
    this.appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') this.restIfPaused();
      if (state === 'active' && this.player !== null) this.followOutside(this.player.currentStatus);
    });
    this.stopFollowingSaved = onSavedAudioChange(() => void this.followSavedFiles());
  }

  // Lets the screen follow the qari
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // The current view
  getView = (): ListenView => this.view;

  // Opens Listen and starts the qari from the first chosen ayah, or from the ayah given
  async open(fromAyah = 0): Promise<void> {
    this.update({ open: true, playing: true });
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
    await this.load(this.view.reciter, { ayah: fromAyah, wordKey: null });
  }

  // Plays from the start of an ayah (its listen button in the ayah view), opening Listen there when it is closed
  playFromAyah(ayah: number): void {
    const audio = this.ayahs.find((entry) => entry.ayah === ayah);
    if (!this.view.open || audio === undefined) {
      void this.open(ayah);
      return;
    }
    this.update({ playing: true });
    this.seek(audio.offset);
  }

  // Whether an ayah is among the chosen ones (the qari can play it here)
  hasAyah(ayah: number): boolean {
    return ayah >= this.range.from && ayah <= this.range.to;
  }

  // Stops the qari and closes Listen
  close(): void {
    this.endPause();
    this.loadNumber++;
    this.release();
    this.update({ open: false, playing: false, loading: false, words: {}, wordKey: null, positionMs: 0, pass: 1 });
  }

  // Plays from where the qari is (from the start again once he has finished); tries loading again after a failure
  play(): void {
    if (this.player === null && this.ayahs.length > 0) {
      this.wakeUp();
      return;
    }
    const after = this.pausedAfter;
    if (after !== null) {
      this.endPause();
      this.update({ playing: true });
      this.goOnAfter(after, true);
      return;
    }
    if (this.ayahs.length === 0) {
      this.update({ playing: true });
      void this.load(this.view.reciter, { ayah: 0, wordKey: null });
      return;
    }
    if (this.view.positionMs >= this.view.lengthMs) {
      this.update({ pass: 1 });
      this.seek(0);
    }
    this.update({ playing: true });
    this.startPlayer();
  }

  // Pauses the qari (he rests after a while)
  pause(): void {
    if (this.pauseTimer !== null) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.player?.pause();
    this.lastPauseAt = Date.now();
    this.update({ playing: false, waiting: false });
    this.restLater(PAUSED_REST_MS);
  }

  // Frees the players while the qari is paused or finished, so nothing of his is on the lock screen or left for a
  // headset to start; the screen calls it when it goes out of sight
  restIfPaused(): void {
    this.cancelRest();
    if (this.view.playing || this.player === null) return;
    this.release();
  }

  // Moves to a point in the chosen ayahs (ms from their start)
  seek(positionMs: number): void {
    if (this.ayahs.length === 0) return;
    this.endPause();
    const clamped = Math.max(0, Math.min(positionMs, this.view.lengthMs - 1));
    const index = this.ayahIndexAt(clamped);
    const ayah = this.ayahs[index] as AyahAudio;
    if (index !== this.current || this.player === null) this.switchTo(index);
    this.seekFileTo(ayah.fileStartMs + clamped - ayah.offset);
    if (this.view.playing) this.startPlayer();
    this.showPosition(clamped);
  }

  // Plays from a word the learner tapped on the page (quran.com does the same)
  playFromWord(wordKey: string): void {
    const word = this.timeline.find((entry) => entry.key === wordKey);
    if (word === undefined) return;
    this.update({ playing: true });
    this.seek(word.start);
  }

  // Goes back to the start of this ayah, or to the ayah before when already at its start
  previousAyah(): void {
    const ayah = this.ayahs[this.current];
    if (ayah === undefined) return;
    const target = this.view.positionMs - ayah.offset > RESTART_AYAH_MS ? this.current : Math.max(0, this.current - 1);
    this.seek(this.ayahs[target]?.offset ?? 0);
  }

  // Moves on to the next ayah (nothing after the last)
  nextAyah(): void {
    const next = this.ayahs[this.current + 1];
    if (next !== undefined) this.seek(next.offset);
  }

  // Switches qari mid-recitation: the new qari carries on from the word the last one was on (owner, 2026-11-21), and is
  // remembered as the favourite
  chooseReciter(reciter: Reciter): void {
    updateSettings({ reciter: reciter.id });
    if (reciter.id === this.view.reciter.id) return;
    void this.load(reciter, { ayah: this.view.ayah, wordKey: this.view.wordKey });
  }

  // How many times the chosen ayahs are recited
  chooseRepeats(repeats: number): void {
    updateSettings({ listenRepeats: repeats });
    this.update({ repeats, pass: Math.min(this.view.pass, repeats) });
    this.loadAhead();
  }

  // Repeats all the chosen ayahs together, or each ayah before the next (B6); the count starts again
  chooseRepeatEach(repeatEach: boolean): void {
    updateSettings({ listenRepeatEach: repeatEach });
    this.update({ repeatEach, pass: 1 });
    this.dropUpcoming();
    this.loadAhead();
  }

  // The pause after each ayah (none, short, or long enough to say it after the qari)
  choosePause(pause: ListenPause): void {
    updateSettings({ listenPause: pause });
    this.update({ pause });
  }

  // How fast the qari recites (0.75, 1 or 1.25)
  chooseSpeed(speed: number): void {
    updateSettings({ listenSpeed: speed });
    this.player?.setPlaybackRate(speed);
    this.upcoming?.player.setPlaybackRate(speed);
    this.update({ speed });
  }

  // Stops everything when the screen closes
  dispose(): void {
    this.endPause();
    this.loadNumber++;
    this.release();
    if (this.outsideCheck !== null) clearTimeout(this.outsideCheck);
    this.appState.remove();
    this.stopFollowingSaved();
  }

  // A download or delete of this qari's surah while Listen is open: he is loaded again at his place, playing on if he
  // was, from the phone from now on (Download for offline, then airplane mode, tried to stream and stopped) or from
  // quran.com again once deleted. A whole-surah file would otherwise stream on to its end
  private async followSavedFiles(): Promise<void> {
    if (!this.view.open || this.ayahs.length === 0) return;
    const saved = await savedTimings(this.view.reciter.id, this.surah);
    const playingSaved = this.ayahs.every((ayah) => ayah.url.startsWith('file:'));
    if ((saved !== null) === playingSaved) return;
    void this.load(this.view.reciter, { ayah: this.view.ayah, wordKey: this.view.wordKey });
  }

  // Play after resting: new players, from where he was (from the start once he had finished)
  private wakeUp(): void {
    this.endPause();
    const finished = this.view.positionMs >= this.view.lengthMs;
    this.update({ playing: true, ...(finished ? { pass: 1 } : {}) });
    this.seek(finished ? 0 : this.view.positionMs);
  }

  // Rests the qari after a delay, unless he plays again first
  private restLater(delayMs: number): void {
    this.cancelRest();
    this.restTimer = setTimeout(() => this.restIfPaused(), delayMs);
  }

  // Forgets a rest still to come
  private cancelRest(): void {
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.restTimer = null;
  }

  // Fetches a qari's timings for the surah and gets the chosen ayahs ready, then goes to the start point
  private async load(reciter: Reciter, startAt: StartPoint): Promise<void> {
    const loadNumber = ++this.loadNumber;
    this.release();
    this.update({ reciter, loading: true, error: null });
    let apiAyahs: ApiAyahAudio[];
    try {
      apiAyahs = await surahTimings(reciter, this.surah);
    } catch (error) {
      if (loadNumber !== this.loadNumber) return;
      console.warn(`Loading the timings of qari ${reciter.id} for surah ${this.surah} failed: ${error instanceof Error ? error.message : String(error)}`);
      this.update({ loading: false, playing: false, error: t(error instanceof NotForThisSurah ? 'listen.notForThisSurah' : 'listen.loadFailed') });
      return;
    }
    if (loadNumber !== this.loadNumber) return;
    this.prepare(apiAyahs);
    const word = this.timeline.find((entry) => entry.key === startAt.wordKey);
    this.seek(word?.start ?? this.ayahs.find((ayah) => ayah.ayah === startAt.ayah)?.offset ?? 0);
  }

  // Lays the chosen ayahs end to end: each one's place, and every word's time on that line
  private prepare(apiAyahs: ApiAyahAudio[]): void {
    const chosen = apiAyahs.filter((audio) => {
      const ayah = ayahOfKey(audio.verse_key);
      return ayah >= this.range.from && ayah <= this.range.to;
    });
    let offset = 0;
    this.ayahs = [];
    this.timeline = [];
    // The Madani words once their juz is downloaded, otherwise the built-in Indo-Pak words (the same words and keys): on a
    // fresh install Madani's juz 1 is not there, so Abdul Basit's 1:4 had only الدِّيْنِ again (owner, Build 16)
    const surahText = surahByNumber(this.surah) ?? indoPakSurah(this.surah);
    const chosenAyahs = (surahText?.ayahs ?? []).filter((entry) => entry.ayah >= this.range.from && entry.ayah <= this.range.to);
    for (const audio of chosen) {
      const ayah = ayahOfKey(audio.verse_key);
      const words = audio.segments.filter((segment) => segment.length >= 4);
      const lastEnd = Math.max(0, ...words.map((segment) => segment[3] ?? 0));
      // In a surah's file the ayah's span is exact; an ayah's own file is as long as its rounded duration, or its words
      const length = audio.fromMs !== undefined && audio.toMs !== undefined ? audio.toMs - audio.fromMs : Math.max(audio.duration * 1000, lastEnd + AYAH_TAIL_MS);
      this.ayahs.push({ ayah, url: audioUrl(audio.url), fileStartMs: audio.fromMs ?? 0, offset, length });
      for (const time of this.wordTimes(chosenAyahs.find((entry) => entry.ayah === ayah), words, lastEnd > 0 ? lastEnd : Math.max(0, length - AYAH_TAIL_MS))) {
        this.timeline.push({ key: `${this.surah}:${ayah}:${time.position}`, start: offset + time.start, end: offset + time.end });
      }
      offset += length;
    }
    this.readingOrder = chosenAyahs.length > 0 ? chosenAyahs.flatMap((entry) => entry.words.map((word) => word.key)) : this.timeline.map((word) => word.key);
    this.placeInOrder = new Map(this.readingOrder.map((key, place) => [key, place]));
    this.notYet = Object.fromEntries([...this.readingOrder, ...this.timeline.map((word) => word.key)].map((key) => [key, NOT_YET]));
    this.saidUpTo = -1;
    this.update({ lengthMs: offset, positionMs: 0, words: { ...this.notYet }, wordKey: null });
  }

  // Every word of an ayah with its time in the ayah's audio: the qari's own, or a share of the span that left it out
  // (word-times.ts). Without the ayah's text (neither Mushaf has it), the qari's timed words only
  private wordTimes(ayahText: AppAyah | undefined, segments: number[][], endMs: number): WordTime[] {
    if (ayahText === undefined) return segments.map((segment) => ({ position: segment[1] ?? 0, start: segment[2] ?? 0, end: segment[3] ?? 0 }));
    const weights = ayahText.words.map((word) => ({ position: word.word, weight: word.textUthmani.replace(ARABIC_NON_LETTERS, '').length }));
    return wordTimesForAyah(weights, segments, endMs);
  }

  // Makes an ayah the one playing: its player (the one loaded ahead when it is that ayah), and loads the next ahead. In
  // a surah's file the same player just moves to the ayah
  private switchTo(index: number): void {
    const target = this.ayahs[index];
    if (this.player !== null && target !== undefined && target.url === this.ayahs[this.current]?.url) {
      this.seekFileTo(target.fileStartMs);
      this.current = index;
      return;
    }
    this.player?.pause();
    if (this.upcoming !== null && this.upcoming.index === index) {
      this.player = this.upcoming.player;
      this.upcoming = null;
    } else {
      this.dropUpcoming();
      this.player = null;
      this.player = this.makePlayer(index);
    }
    this.current = index;
    this.loadAhead();
  }

  // Loads the ayah after this one (the first again when another pass follows), so it starts without a gap. When each
  // ayah repeats, the ayah playing simply starts again, so only the next ayah is loaded
  private loadAhead(): void {
    if (this.player === null) return;
    const anotherPass = !this.view.repeatEach && this.view.pass < this.view.repeats;
    const next = this.current + 1 < this.ayahs.length ? this.current + 1 : anotherPass ? 0 : null;
    if (next === null || this.upcoming?.index === next || this.ayahs[next]?.url === this.ayahs[this.current]?.url) return;
    this.dropUpcoming();
    this.upcoming = { index: next, player: this.makePlayer(next) };
  }

  // A player for one chosen ayah: a free one of the screen's two, given that ayah's file. Each reports to this
  // controller only while it is the one playing
  private makePlayer(index: number): AudioPlayer {
    const busy = new Set([this.player, this.upcoming?.player]);
    let player = this.pool.find((candidate) => !busy.has(candidate));
    if (player === undefined) {
      const created = createAudioPlayer(null, { updateInterval: UPDATE_MS });
      created.addListener('playbackStatusUpdate', (status) => {
        if (created === this.player) this.onStatus(status);
      });
      this.pool.push(created);
      player = created;
    }
    player.replace((this.ayahs[index] as AyahAudio).url);
    player.setPlaybackRate(this.view.speed);
    return player;
  }

  // Starts the current player at the chosen speed (set again after play, since Android can reset it), as the lock
  // screen's player
  private startPlayer(): void {
    this.cancelRest();
    this.lastPlayAt = Date.now();
    this.player?.play();
    this.player?.setPlaybackRate(this.view.speed);
    this.showOnLockScreen();
  }

  // Makes the player playing the lock screen's (the surah and ayah, the qari's name, play / pause), and no other
  private showOnLockScreen(): void {
    const playing = this.player;
    if (playing === null) return;
    const title = t('listen.lockScreenTitle', { surah: surahInfo(this.surah)?.nameSimple ?? '', ayah: this.ayahs[this.current]?.ayah ?? this.range.from });
    try {
      for (const other of this.pool) if (other !== playing) other.setActiveForLockScreen(false);
      playing.setActiveForLockScreen(true, { title, artist: this.view.reciter.name }, { showSeekForward: false, showSeekBackward: false });
    } catch (error) {
      console.warn(`Showing the qari on the lock screen failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Sends the player to a moment of its file, remembering it until the player reports being there
  private seekFileTo(fileMs: number): void {
    this.seekLanding = { targetMs: fileMs, sentAt: Date.now() };
    void this.player?.seekTo(fileMs / 1000);
  }

  // True once the player is where it was last sent (or after SEEK_WAIT_MS, should it land a little off)
  private seekLanded(nowFileMs: number): boolean {
    const landing = this.seekLanding;
    if (landing === null) return true;
    if (Math.abs(nowFileMs - landing.targetMs) > SEEK_LANDED_MS && Date.now() - landing.sentAt < SEEK_WAIT_MS) return false;
    this.seekLanding = null;
    return true;
  }

  // Follows the ayah playing: its words as he says them, then at its end (the end of its own file, or of its span in
  // the surah's file) the same ayah again (each ayah repeating), the next ayah, another pass, or the end
  private onStatus(status: AudioStatus): void {
    const ayah = this.ayahs[this.current];
    if (ayah === undefined) return;
    if (this.view.loading && status.isLoaded) this.update({ loading: false });
    this.followOutside(status);
    if (!this.view.playing || this.pauseTimer !== null || !this.seekLanded(status.currentTime * 1000)) return;
    const withinMs = status.currentTime * 1000 - ayah.fileStartMs;
    const sharedFile = ayah.fileStartMs > 0 || this.ayahs.some((other) => other !== ayah && other.url === ayah.url);
    if (!status.didJustFinish && !(sharedFile && withinMs >= ayah.length)) {
      this.showPosition(ayah.offset + Math.max(0, Math.min(withinMs, ayah.length - 1)));
      return;
    }
    this.ayahEnded(ayah);
  }

  // The screen follows the player when something else plays or pauses it: Play on the lock screen or a headset (or the
  // qari carrying on after a notification's sound), and a pause there or by a call that lasts (a moment's silence for a
  // notification is not one). Paused like that, he rests after a while as after a pause here
  private followOutside(status: AudioStatus): void {
    const now = Date.now();
    if (status.playing) {
      this.stoppedSince = null;
      if (!this.view.playing && now - this.lastPauseAt > PLAY_SETTLE_MS) {
        this.cancelRest();
        this.update({ playing: true });
      }
      return;
    }
    if (!this.stoppedByItself(status, now)) {
      this.stoppedSince = null;
      return;
    }
    this.stoppedSince ??= now;
    if (now - this.stoppedSince < PLAY_SETTLE_MS) {
      this.checkOutsideLater();
      return;
    }
    this.stoppedSince = null;
    this.update({ playing: false });
    this.restLater(PAUSED_REST_MS);
  }

  // Looks at the player again once a pause has lasted: a paused player sends no more updates, so without this a pause
  // from the lock screen never reached the screen (owner, 2026-11-30)
  private checkOutsideLater(): void {
    if (this.outsideCheck !== null) return;
    this.outsideCheck = setTimeout(() => {
      this.outsideCheck = null;
      if (this.player !== null) this.followOutside(this.player.currentStatus);
    }, PLAY_SETTLE_MS);
  }

  // True when the player is stopped while the qari should be playing, and not for a reason of ours: loading, a seek, the
  // end of a file, the pause after an ayah, or the first moments after Play
  private stoppedByItself(status: AudioStatus, now: number): boolean {
    if (!this.view.playing || this.view.waiting || this.pauseTimer !== null || this.seekLanding !== null) return false;
    if (!status.isLoaded || status.isBuffering || status.didJustFinish) return false;
    return now - this.lastPlayAt > PLAY_SETTLE_MS;
  }

  // The ayah playing has ended: the pause after it, when one is chosen and more follows; then whatever comes next
  private ayahEnded(ayah: AyahAudio): void {
    const pauseMs = this.pauseAfter(ayah);
    if (pauseMs === 0 || this.isLastOfAll()) {
      this.goOnAfter(ayah, false);
      return;
    }
    this.player?.pause();
    this.pausedAfter = ayah;
    this.update({ waiting: true });
    this.pauseTimer = setTimeout(() => {
      this.endPause();
      this.goOnAfter(ayah, true);
    }, pauseMs);
  }

  // How long the pause after an ayah lasts: none, the short pause, or the ayah's own length at this speed and a moment
  private pauseAfter(ayah: AyahAudio): number {
    if (this.view.pause === 'short') return SHORT_PAUSE_MS;
    if (this.view.pause === 'repeat') return ayah.length / this.view.speed + REPEAT_PAUSE_EXTRA_MS;
    return 0;
  }

  // True when nothing follows the ayah playing: the last ayah, its last time through
  private isLastOfAll(): boolean {
    return this.ayahs[this.current + 1] === undefined && this.view.pass >= this.view.repeats;
  }

  // Ends a pause after an ayah (its timer, and what Play would go on to)
  private endPause(): void {
    if (this.pauseTimer !== null) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.pausedAfter = null;
    if (this.view.waiting) this.update({ waiting: false });
  }

  // After an ayah: the same ayah again, the next ayah (in a surah's file the next ayah usually follows straight on, so
  // the player carries on; after a pause it starts again), another pass, or the end
  private goOnAfter(ayah: AyahAudio, afterPause: boolean): void {
    if (this.view.repeatEach && this.view.pass < this.view.repeats) {
      this.update({ pass: this.view.pass + 1 });
      this.seekFileTo(ayah.fileStartMs);
      this.startPlayer();
      return;
    }
    if (this.view.repeatEach) this.update({ pass: 1 });
    const next = this.ayahs[this.current + 1];
    if (next !== undefined && next.url === ayah.url && Math.abs(next.fileStartMs - (ayah.fileStartMs + ayah.length)) < FOLLOWS_ON_MS) {
      this.current++;
      if (afterPause) this.startPlayer();
      else this.showOnLockScreen();
      return;
    }
    if (next !== undefined) {
      this.switchTo(this.current + 1);
      this.startPlayer();
      return;
    }
    if (!this.view.repeatEach && this.view.pass < this.view.repeats) {
      this.update({ pass: this.view.pass + 1 });
      this.switchTo(0);
      this.startPlayer();
      return;
    }
    // A surah's file goes on past the chosen ayahs, so the player is stopped here; then he rests (out of this player's
    // own report), so a Bluetooth headset connecting later cannot start him again
    this.player?.pause();
    this.showPosition(this.view.lengthMs);
    this.update({ playing: false, wordKey: null, positionMs: this.view.lengthMs });
    this.restLater(0);
  }

  // Shows the qari at a point in the chosen ayahs: the words before it said (in reading order, those without a timing
  // too), the word he is on green. The green word stays only inside the ayah playing, so once the next ayah begins the
  // player's "Ayah N" and the green word never disagree (owner, 2026-11-30: "Ayah 4" showed with ayah 3's word green)
  private showPosition(nowMs: number): void {
    const index = lastStartedBefore(this.timeline, nowMs);
    if (index !== this.saidUpTo) {
      const words = { ...this.notYet };
      for (let position = 0; position <= index; position++) words[(this.timeline[position] as TimedWord).key] = SAID;
      const reached = index >= 0 ? (this.placeInOrder.get((this.timeline[index] as TimedWord).key) ?? -1) : -1;
      for (let place = 0; place <= reached; place++) words[this.readingOrder[place] ?? ''] = SAID;
      this.saidUpTo = index;
      this.update({ words });
    }
    const ayah = this.ayahs[this.ayahIndexAt(nowMs)]?.ayah ?? this.range.from;
    const latest = index >= 0 ? (this.timeline[index] as TimedWord).key : null;
    const wordKey = latest !== null && ayahOfKey(latest) === ayah ? latest : null;
    this.update({ ayah, wordKey, positionMs: Math.max(0, Math.min(nowMs, this.view.lengthMs)) });
  }

  // The chosen ayah (its index) at a point in the chosen ayahs
  private ayahIndexAt(nowMs: number): number {
    let found = 0;
    this.ayahs.forEach((ayah, index) => {
      if (ayah.offset <= nowMs) found = index;
    });
    return found;
  }

  // Forgets the ayah loaded ahead (its player is reused)
  private dropUpcoming(): void {
    this.upcoming?.player.pause();
    this.upcoming = null;
  }

  // Stops and frees the screen's players, and takes the qari off the lock screen
  private release(): void {
    this.cancelRest();
    for (const player of this.pool) {
      player.pause();
      clearLockScreen(player);
      freePlayer(player);
    }
    this.pool = [];
    this.player = null;
    this.upcoming = null;
  }

  // Changes the view and tells the screen
  private update(change: Partial<ListenView>): void {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }
}

// Frees a player and its Android media session at once. expo-audio's remove() only forgets the player; the native one
// and its session, which a Bluetooth headset's Play reaches, go only with release() (or when the garbage collector gets
// to it), so the players of every screen used to stay
function freePlayer(player: AudioPlayer): void {
  try {
    player.remove();
    player.release();
  } catch (error) {
    console.warn(`Freeing a player failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Takes a player off the lock screen; a player that never was on it has nothing to clear
function clearLockScreen(player: AudioPlayer): void {
  try {
    player.clearLockScreenControls();
  } catch (error) {
    console.warn(`Clearing the lock screen failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// One word's clear recording for the word sheet ("Correct pronunciation", owner 2026-11-21): quran.com's word-by-word
// audio, one small file per word (wbw/SSS_AAA_WWW.mp3). One player serves the whole app and only its file changes:
// Android allows an app only a few audio players, and a new one per tap ran out ("Cannot create AudioTrack", words
// fell silent). A new tap, a tap while playing, or closing the sheet stops the word; each play gets a number, so a
// play still loading when it is stopped never starts. A while after the last word the player is freed, so it leaves no
// media session for a Bluetooth headset to press Play on
const WORD_AUDIO_HOST = 'https://audio.qurancdn.com/wbw/';
const WORD_LOAD_LIMIT_MS = 8000;
let wordPlayer: AudioPlayer | null = null;
let wordRequest = 0;
let wordHeard = false;
let endWordPlay: (() => void) | null = null;
let wordPlayerRest: ReturnType<typeof setTimeout> | null = null;
// How long the word player is kept after a word, for the next tap
const WORD_PLAYER_KEEP_MS = 30 * 1000;

// The app's one word player, made on first use (and again after it was freed)
function sharedWordPlayer(): AudioPlayer {
  if (wordPlayerRest !== null) clearTimeout(wordPlayerRest);
  wordPlayerRest = null;
  if (wordPlayer !== null) return wordPlayer;
  const player = createAudioPlayer(null, { updateInterval: 100 });
  player.addListener('playbackStatusUpdate', (status) => {
    if (status.playing) wordHeard = true;
    if (status.didJustFinish) finishWordPlay();
  });
  wordPlayer = player;
  return player;
}

// Plays one word's clear recording; resolves when it has finished or was stopped, throws when it could not load.
// alongsideMic: a luqma, the recitation's microphone muted but still open, so the word plays without taking the phone's
// audio focus: the recorder takes a loss of focus for a call and pauses, which cut every luqma off (owner, 2026-11-30)
export async function playWordAudio(wordKey: string, alongsideMic = false): Promise<void> {
  stopWordAudio();
  const request = wordRequest;
  await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: alongsideMic ? 'mixWithOthers' : 'doNotMix' });
  if (request !== wordRequest) return;
  const player = sharedWordPlayer();
  wordHeard = false;
  await new Promise<void>((resolve, reject) => {
    endWordPlay = resolve;
    player.replace(wordAudioUrl(wordKey));
    player.play();
    setTimeout(() => {
      if (request !== wordRequest || wordHeard) return;
      stopWordAudio();
      reject(new Error(`the recording of ${wordKey} did not start in ${WORD_LOAD_LIMIT_MS / 1000} s`));
    }, WORD_LOAD_LIMIT_MS);
  });
}

// Stops the word playing or loading
export function stopWordAudio(): void {
  wordRequest++;
  wordPlayer?.pause();
  finishWordPlay();
}

// Tells the waiting button that the word is over, and frees the player if no other word follows soon
function finishWordPlay(): void {
  const end = endWordPlay;
  endWordPlay = null;
  end?.();
  if (wordPlayer === null) return;
  if (wordPlayerRest !== null) clearTimeout(wordPlayerRest);
  wordPlayerRest = setTimeout(freeWordPlayer, WORD_PLAYER_KEEP_MS);
}

// Frees the word player (a word playing keeps it)
function freeWordPlayer(): void {
  wordPlayerRest = null;
  if (wordPlayer === null || endWordPlay !== null) return;
  freePlayer(wordPlayer);
  wordPlayer = null;
}

// The clear recording of a word; a Bismillah word (ayah 0) uses Al-Fātiḥah's first ayah, which is the Bismillah
function wordAudioUrl(wordKey: string): string {
  const [surah = 1, ayah = 1, word = 1] = wordKey.split(':').map(Number);
  const [fileSurah, fileAyah] = ayah === 0 ? [1, 1] : [surah, ayah];
  const three = (value: number) => String(value).padStart(3, '0');
  return `${WORD_AUDIO_HOST}${three(fileSurah)}_${three(fileAyah)}_${three(word)}.mp3`;
}

// The ayah number of a key like "2:285"
function ayahOfKey(verseKey: string): number {
  return Number(verseKey.split(':')[1]);
}

// The last word that has started by a moment (-1 before the first)
function lastStartedBefore(timeline: TimedWord[], nowMs: number): number {
  let low = 0;
  let high = timeline.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if ((timeline[middle] as TimedWord).start <= nowMs) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

// "1:05", or "1:15:03" from an hour on: a duration in hours, minutes and seconds (owner, 2026-12-01: an hour long
// surah showed "75:03" in the play bar)
export function clockOf(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
