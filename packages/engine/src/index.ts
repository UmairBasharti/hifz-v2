export { buildAyahIndex, findAyahs, MIN_HEARD_UNITS } from './ayah-search.ts';
export type { AyahIndex, AyahMatch, AyahUnits } from './ayah-search.ts';
export { alignToWindow, buildAlignmentCosts } from './alignment.ts';
export type { Alignment, AlignmentCosts, AlignmentStep, ExpectedUnit, HeardUnit } from './alignment.ts';
export { CALIBRATION_FORMAT, fusionWeightFor, readCalibration, sitePresetFor, VERY_SURE_SITE_PRESET, VERY_SURE_WORD_PRESET, wordPresetFor } from './calibration.ts';
export type { Calibration, ClassStatus, Fusion, MaddCalibration, MaddCuts, QalqalahCalibration } from './calibration.ts';
export { computeCtcTables, deletionLogP, insertionLogP, logAdd, prepareCtcFrames, replacementLogP, sequenceLogP, substitutionLogP } from './ctc.ts';
export type { CtcFrames, CtcHead, CtcTables, FrameWindow } from './ctc.ts';
export { HifzLadder, hifzLevelFor, LUQMA_EXTRA_WORDS, TRIES_BEFORE_LUQMA } from './gate.ts';
export type { HelpStep } from './gate.ts';
export type { FailOutcome, HifzLevel } from './gate.ts';
export { LOOKALIKE_MIN_STEM_UNITS, nearbyLookalike, withOwnEnding, wordStem } from './lookalikes.ts';
export { wordEdits } from './edits.ts';
export type { UnitEdit } from './edits.ts';
export { PaceEstimator, TEMPO_BANDS, tempoFor } from './pace.ts';
export type { TempoBand } from './pace.ts';
export { colourOf, decideWord, isHardLetterPair, redLevels, MIN_WORD_CONFIDENCE } from './policy.ts';
export type { PolicyDecision, PolicyInput } from './policy.ts';
export { buildSessionAyahs } from './prefixes.ts';
export type { RecitationRange, ReferenceAyahInput, ReferenceLookup } from './prefixes.ts';
export { fuse, prepareHeads, replacementGain, scoreSegment, wordSites } from './scorer.ts';
export type { HeadTables, ScoredWordSpan, ScoreSegmentInput, ScoringHeads, SiteEvidence, WordEvidence } from './scorer.ts';
export { latestSayingOutcome, retakeOutcome, RecitationSession } from './session.ts';
export type { SessionConfig, TakeHeads, WordResult } from './session.ts';
export { forcedAlignSpans, wordChainSpans } from './timing.ts';
export type { ChainSpan, UnitSpan } from './timing.ts';
export { readMadd } from './madd.ts';
export type { Lengthening, MaddInput, MaddReading } from './madd.ts';
export { readQalqalah } from './qalqalah.ts';
export type { QalqalahInput, QalqalahReading } from './qalqalah.ts';
export { ibtidaTokensFor, Tracker } from './tracker.ts';
export type { HeardToken, IbtidaTokens, TrackedWord, TrackerGate, TrackerTiming, WordState } from './tracker.ts';
export type {
  ExpectedWordInput,
  GateFailReason,
  SdkToken,
  SessionAyahInput,
  SettledChunk,
  SiteClass,
  SiteFinding,
  Strictness,
  Tempo,
  WordEvent,
  WordVerdict,
} from './types.ts';
export { ibtidaVariants, waqfVariants, waslEndVariants, waslStartVariants, writtenJoinedEndings, writtenStopForm } from './variants.ts';
export type { FollowingWord } from './variants.ts';
export { readWrittenEnding } from './written.ts';
export type { EndingKind, StopSign, WrittenEnding } from './written.ts';
export { buildVocabulary, idsFromNames, isConsonantLike, isLongVowel, isRecitationUnit, isShortVowel, isVowel } from './vocabulary.ts';
export type { TokenKind, Vocabulary } from './vocabulary.ts';
