// The engine's inputs and outputs (ARCHITECTURE §4.2, ALIGNMENT_ENGINE §2)

// One decoded token as the SDK reports it. Times are the start of a 40 ms frame, so a token covers firstMs to lastMs + 40
export interface SdkToken {
  id: number;
  firstMs: number;
  peakMs: number;
  lastMs: number;
  confidence: number;
}

// What the engine needs from one SDK chunk: the tokens newly settled in it (they never change again) and when the
// chunk's audio ends. Tokens after `settled` are a tentative tail and never produce events, so they are not passed
export interface SettledChunk {
  endMs: number;
  settledTokens: SdkToken[];
  isFinal: boolean;
  // Where the chunk's tentative tail ends (lastMs of its last token not yet settled): the reciter is still being heard
  // until then, so a silence is measured from there, not from the last settled token. Absent when there is no tail
  tentativeUntilMs?: number;
}

// One reference word of the model, linked to our word key (part p of n for disjoint letters and written spaces)
export interface ExpectedWordInput {
  wordKey: string;
  part: number;
  partCount: number;
  units: number[];
  // Said with a glottal stop and a vowel only when recitation starts on it (from the text's ٱ)
  startsWithHamzatWasl?: boolean;
  // The word as written (Uthmani), for its stopping and joined forms and its stop sign (ALIGNMENT_ENGINE §6.3); without
  // it the engine falls back to rules on the units alone
  text?: string;
  // Stems of other Quran words this one may be swapped with (two consonants trading places; ALIGNMENT_ENGINE §5.4)
  lookalikes?: number[][];
}

// An ayah, or a prefix said before one, as the session recites it
export interface SessionAyahInput {
  key: string;
  kind: 'ayah' | 'bismillah' | 'istiadha';
  // Optional prefixes are revealed if heard and never marked skipped (ALIGNMENT_ENGINE §7)
  optional: boolean;
  // Scored when heard (a surah's Bismillah); a silently consumed prefix (isti'ādha, Bismillah of surah 9) is not
  scored: boolean;
  words: ExpectedWordInput[];
}

// The learner's settings that change feedback (UI_UX_SPEC; ALIGNMENT_ENGINE §4.1, §8.2)
export type Strictness = 'lenient' | 'standard' | 'strict';
// 'auto' follows the reciter's own pace across the whole range and never suggests another tempo (owner decision 2026-11-20)
export type Tempo = 'auto' | 'hadr' | 'tadwir' | 'tahqiq';

// The calibration classes a single-unit edit can belong to
export type SiteClass = 'vowel_sub' | 'vowel_del' | 'vowel_ins' | 'short_to_long' | 'long_to_short' | 'cons_sub' | 'cons_del' | 'insertion';

// The strongest evidence for one class at one place in a word
export interface SiteFinding {
  siteClass: SiteClass;
  // Index of the unit in the word (for an insertion: the unit the new vowel would follow)
  unitIndex: number;
  expected: number;
  // The alternative token heard instead (−1 for a deletion)
  alternative: number;
  // Fused LLR in nats and how far above the class threshold it is
  llr: number;
  margin: number;
}

// How a word is shown after scoring
export type WordVerdict = 'clean' | 'red' | 'amber' | 'unclear';

// Why a try at the expected word failed in the hifz gate (ALIGNMENT_ENGINE §11.1)
export type GateFailReason = 'differentWord' | 'skipped' | 'slip';

// Everything the engine tells the screen (ARCHITECTURE §4.2)
export type WordEvent =
  | { type: 'revealed'; wordKey: string; part: number; index: number; atMs: number; corrected: boolean }
  // The word at the cursor has been heard in full and matches, before the next word confirms it: shown at once
  | { type: 'tentative'; wordKey: string; part: number; index: number; atMs: number }
  | { type: 'skipped'; wordKey: string; part: number; index: number; atMs: number }
  | { type: 'prefixSkipped'; ayahKey: string; atMs: number }
  | { type: 'wrong'; wordKey: string; part: number; index: number; atMs: number }
  // Reading along, a different word was said where this word is expected and the learner stopped: shown at once (red,
  // a buzz) while the cursor stays; the word said right later is revealed as corrected
  | { type: 'differentSaid'; wordKey: string; part: number; index: number; atMs: number }
  | { type: 'added'; afterWordKey: string | null; units: number[]; atMs: number }
  // The words added after this word are gone: the learner said it again and went straight on to the next word
  | { type: 'addedCleared'; afterWordKey: string; atMs: number }
  | { type: 'ayahSkipped'; fromWordKey: string; toWordKey: string; atMs: number }
  | { type: 'restart'; atWordKey: string; atMs: number }
  | { type: 'stuck'; wordKey: string; level: number; atMs: number }
  | { type: 'ayahComplete'; ayahKey: string; atMs: number }
  | { type: 'sessionComplete'; atMs: number }
  | { type: 'nonQuranSpeech'; fromMs: number; toMs: number }
  | { type: 'paceUpdate'; harakaMs: number; samples: number; atMs: number }
  | { type: 'paceMismatch'; suggested: Tempo; atMs: number }
  // The hifz gate (§11): one try at the expected word; the word shown after the level's wrong tries; a luqma (the qari
  // recites these words, the app listens again after); the gentle end in Strict; "I said it right"
  | { type: 'gateTry'; wordKey: string; part: number; index: number; tryNumber: number; verdict: 'pass' | 'fail'; reason?: GateFailReason; triesLeft?: number; atMs: number }
  | { type: 'gateShown'; wordKey: string; part: number; index: number; atMs: number }
  // A step of the help ladder at the expected word that keeps it waiting: its first letter, the word shown, or (Strict)
  // a note to tap Hint
  | { type: 'gateHelp'; wordKey: string; part: number; index: number; step: 'nudge' | 'show' | 'note'; atMs: number }
  | { type: 'luqma'; wordKeys: string[]; fromIndex: number; toIndex: number; atMs: number }
  | { type: 'needsPractice'; wordKey: string; atMs: number }
  | { type: 'gateOverride'; wordKey: string; part: number; index: number; atMs: number }
  // `corrected`: a word marked red, said again in a restart, now scores better (the new verdict replaces the red one)
  // `redAt`: the strictness levels at which this word would be red (for "Strict would have marked 2 more")
  // `heardInstead`: the units of a look-alike word the learner said instead, when that decided the mark (§5.4)
  | { type: 'scored'; wordKey: string; part: number; index: number; verdict: WordVerdict; wordScore: number; shown: SiteFinding[]; redAt: Strictness[]; atMs: number; corrected?: true; heardInstead?: number[] };
