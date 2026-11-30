// "Which ayah is this?" (PRODUCT_PLAN #3, UI_UX_SPEC §3): listens to a short recitation and finds the ayahs it most
// likely comes from (the engine's ayah search over all 6,236 ayahs). It stops by itself once one ayah is clearly ahead,
// after MAX_LISTEN_MS, or when the learner taps Stop. The take's audio is not kept (AGENTS.md rule 9). It runs as its
// own native run, so its stop (the time limit, leaving the screen) can never stop a recitation started after it (#17)
import { buildAyahIndex, findAyahs } from '@hifzai/engine';
import type { AyahIndex, AyahMatch } from '@hifzai/engine';
import { errorCode, nextRunId, TajweedSdk } from 'tajweed-sdk';
import type { ChunkEvent } from 'tajweed-sdk';
import { allSurahs } from '../data/quran';
import { t } from '../i18n';
import { LevelStore } from './level';
import { readyModel } from './model';

export type VoiceSearchPhase = 'idle' | 'starting' | 'listening' | 'done' | 'error';

export type VoiceSearchView = { phase: VoiceSearchPhase; matches: AyahMatch[]; error: string | null; micDenied: boolean };

// The longest it listens; a few seconds of recitation are usually enough
const MAX_LISTEN_MS = 15000;
// It searches once this many units are heard, and stops early when the best ayah scores this well and this far ahead
const SEARCH_FROM_UNITS = 24;
const SURE_SCORE = 0.8;
const SURE_LEAD = 0.25;
// Matches below this score are not shown (other surahs score up to about 0.33 on the owner's recordings, noise 0.11), nor
// those well behind the best (the owner saw unrelated ayahs listed, 2026-11-21); ayahs with the same words score the same
const SHOWN_SCORE = 0.4;
const SHOWN_SHARE_OF_BEST = 0.85;

let ayahIndex: AyahIndex | null = null;

// Every ayah's reference units (word bars left out), indexed once per app run
function indexOfAllAyahs(): AyahIndex {
  if (ayahIndex !== null) return ayahIndex;
  const wordBar = readyModel().vocabulary.wordBar;
  const ayahs = allSurahs().flatMap((surah) =>
    Array.from({ length: surah.ayahCount }, (_unused, index) => ({
      key: `${surah.number}:${index + 1}`,
      units: TajweedSdk.getReferenceUnits(surah.number, index + 1).filter((unit) => unit !== wordBar),
    })),
  );
  ayahIndex = buildAyahIndex(ayahs);
  return ayahIndex;
}

// One search: start, the units heard so far, and the ayahs they match
export class VoiceSearch {
  // The microphone level, apart from the view so only the mic button follows it
  readonly levels = new LevelStore();
  private view: VoiceSearchView = { phase: 'idle', matches: [], error: null, micDenied: false };
  private readonly listeners = new Set<() => void>();
  private heard: number[] = [];
  private subscriptions: { remove: () => void }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private runId = 0;

  // Lets a screen follow the search
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // The current view
  getView = (): VoiceSearchView => this.view;

  // Asks for the microphone if needed, then listens; a start that fails says why
  async start(): Promise<void> {
    if (this.view.phase === 'starting' || this.view.phase === 'listening') return;
    this.heard = [];
    this.update({ phase: 'starting', matches: [], error: null, micDenied: false });
    try {
      const permission = await TajweedSdk.requestMicrophonePermission();
      if (!permission.granted) {
        this.update({ phase: 'error', error: t('mic.neededToFind'), micDenied: true });
        return;
      }
      await this.listen();
    } catch (error) {
      this.release();
      console.warn(`Starting voice search failed: ${error instanceof Error ? error.message : String(error)}`);
      const busy = errorCode(error) === 'microphone_busy';
      this.update({ phase: 'error', error: t(busy ? 'mic.callTryAgain' : 'mic.couldNotStart') });
    }
  }

  // Starts this search's own run and listens to its events only, for at most MAX_LISTEN_MS
  private async listen(): Promise<void> {
    const wordBar = readyModel().vocabulary.wordBar;
    const run = nextRunId();
    this.runId = run;
    this.subscriptions = [
      TajweedSdk.addListener('onChunk', (chunk) => {
        if (chunk.run === run) this.onChunk(chunk, wordBar);
      }),
      TajweedSdk.addListener('onLevel', (level) => {
        if (level.run === run) this.levels.set(level);
      }),
    ];
    await TajweedSdk.startRecitation({ runId: run, context: readyModel().calibration.defaultContext, keepReplay: false });
    indexOfAllAyahs();
    this.timer = setTimeout(() => void this.stop(), MAX_LISTEN_MS);
    if (this.view.phase === 'starting') this.update({ phase: 'listening' });
  }

  // Stops listening and shows what was found
  async stop(): Promise<void> {
    if (this.view.phase !== 'listening' && this.view.phase !== 'starting') return;
    this.release();
    await TajweedSdk.stopRecitation(this.runId);
    this.update({ phase: 'done', matches: this.search() });
  }

  // Stops this search's run when the screen closes or another screen covers it; coming back shows what was found
  dispose(): void {
    const wasListening = this.view.phase === 'listening' || this.view.phase === 'starting';
    this.release();
    if (wasListening) {
      void TajweedSdk.stopRecitation(this.runId);
      this.update({ phase: 'done', matches: this.search() });
    }
  }

  // Adds a chunk's settled units; stops early once one ayah is clearly the one
  private onChunk(chunk: ChunkEvent, wordBar: number): void {
    for (const token of chunk.tokens) if (token.id !== wordBar) this.heard.push(token.id);
    if (this.heard.length < SEARCH_FROM_UNITS) return;
    const matches = this.search();
    this.update({ matches });
    if (isSure(matches)) void this.stop();
  }

  // The ayahs the units heard so far match, good enough and close enough to the best to show
  private search(): AyahMatch[] {
    if (ayahIndex === null) return [];
    const matches = findAyahs(ayahIndex, this.heard);
    const floor = Math.max(SHOWN_SCORE, (matches[0]?.score ?? 0) * SHOWN_SHARE_OF_BEST);
    return matches.filter((match) => match.score >= floor);
  }

  // Removes the chunk listener and the time limit
  private release(): void {
    for (const subscription of this.subscriptions) subscription.remove();
    this.subscriptions = [];
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.levels.set(null);
  }

  // Changes the view and tells the screen
  private update(change: Partial<VoiceSearchView>): void {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }
}

// True when the best ayah scores well and well ahead of the next
function isSure(matches: AyahMatch[]): boolean {
  const best = matches[0];
  if (best === undefined || best.score < SURE_SCORE) return false;
  return best.score - (matches[1]?.score ?? 0) >= SURE_LEAD;
}
