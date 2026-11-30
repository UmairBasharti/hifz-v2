// Policy (ALIGNMENT_ENGINE §8.0, owner decisions O1 and O2, 2026-11-26): what the learner sees. Four marks: red for a
// big mistake, amber for a possible small slip, grey when the word could not be heard clearly, and nothing (the word
// was said). Red is used only when Quran Lab's strictest threshold is passed, so it is the same at every level; the
// learner's level decides how much amber shows.
import { VERY_SURE_SITE_PRESET, VERY_SURE_WORD_PRESET, VOWEL_RED_WORD_PRESET, wordPresetFor } from './calibration.ts';
import type { Calibration } from './calibration.ts';
import type { SiteClass, SiteFinding, Strictness, WordVerdict } from './types.ts';

// Letter and vowel classes that are red when validated
const RED_CLASSES: ReadonlySet<SiteClass> = new Set(['cons_sub', 'cons_del', 'vowel_sub', 'vowel_del', 'vowel_ins', 'insertion']);

// Below this mean token confidence the audio is unclear: a grey dot, never red. An engine constant, not a Quran Lab
// threshold (ALIGNMENT_ENGINE §8.3); measured on the Stage 5 corpus
export const MIN_WORD_CONFIDENCE = 0.5;
const MAX_SHOWN_FINDINGS = 2;

// Letter pairs the model does not yet tell apart reliably in many South Asian voices: the owner's letter-pair list
// (ROADMAP D1), with ض/ظ added in Stage 1 (MASTER_PLAN #4). Until the letter-pair test shows a pair is reliable, a slip
// between them is amber ("check this letter"), never red (owner decision 2026-11-21). Not a threshold: which slips may
// be red
const HARD_LETTER_PAIRS: readonly (readonly [string, string])[] = [
  ['ق', 'ك'], ['ع', 'ء'], ['ح', 'ه'], ['ص', 'س'], ['ط', 'ت'], ['ض', 'د'], ['ض', 'ز'], ['د', 'ز'],
  ['ظ', 'ذ'], ['ظ', 'ز'], ['ذ', 'ز'], ['ث', 'س'], ['خ', 'ح'], ['غ', 'خ'], ['ض', 'ظ'],
];
// Letters often said weakly or dropped in Indo-Pak voices: a missing one is amber, never red (MASTER_PLAN #4)
const WEAK_LETTERS: readonly string[] = ['ع', 'ء'];

// True when an expected letter and the one heard instead form one of the hard pairs, in either order
export function isHardLetterPair(expected: string, heard: string): boolean {
  return HARD_LETTER_PAIRS.some(([first, second]) => (expected === first && heard === second) || (expected === second && heard === first));
}

// What the Policy needs about one scored word
export interface PolicyInput {
  calibration: Calibration;
  context: string;
  strictness: Strictness;
  // The largest fused LLR over the word's single-unit edits (−∞ when the word could not be scored)
  wordScore: number;
  // Every site finding above the learner's site threshold
  findings: readonly SiteFinding[];
  meanConfidence: number;
  // The model's token names, to tell a hard letter pair; without them no slip counts as one
  tokenNames?: readonly string[];
  // The fused LLR of the word's best look-alike (§5.4), when it has any
  lookalikeScore?: number;
  // The timing head heard one of the word's first ONSET_UNITS sounds just before its first decoded one: the start was
  // said but not decoded (§8.3)
  startHeardUndecoded?: boolean;
  // Units of the word the timing head held inside the word although the decoder left them out (§8.3): their deletion is
  // no evidence either
  heardUndecodedUnits?: readonly number[];
}

// How many of a word's first units count as its start (its first consonant and vowel)
export const ONSET_UNITS = 2;

// The verdict for a word, the findings to show (at most two, red first, then by margin), and whether a look-alike word
// decided it
export interface PolicyDecision {
  verdict: WordVerdict;
  shown: SiteFinding[];
  differentWord: boolean;
}

// Decides how a scored word is shown (§8.0)
export function decideWord(input: PolicyInput): PolicyDecision {
  const decision = decideAtLevel(input);
  // Lenient shows clear mistakes only: red and grey, never an amber tip (engine 0.3.0; it shares Standard's preset)
  if (input.strictness === 'lenient' && decision.verdict === 'amber') return { verdict: 'clean', shown: [], differentWord: false };
  return decision;
}

// The verdict at the learner's level, before Lenient leaves out the amber tips
function decideAtLevel(input: PolicyInput): PolicyDecision {
  if (input.meanConfidence < MIN_WORD_CONFIDENCE || !Number.isFinite(input.wordScore)) return { verdict: 'unclear', shown: [], differentWord: false };
  const doubts = input.findings.filter((finding) => isHeardDeletion(input, finding));
  if (doubts.length > 0) return decideWithoutDoubts(input, doubts);
  return decideHeardWord(input);
}

// True for a deletion of a sound the timing head heard: one of the word's first sounds just before it (the start said
// but not decoded), or any of its sounds held inside the word (heardUndecodedUnits)
function isHeardDeletion(input: PolicyInput, finding: SiteFinding): boolean {
  if (finding.siteClass !== 'cons_del' && finding.siteClass !== 'vowel_del') return false;
  if (input.startHeardUndecoded === true && isStartDeletion(finding)) return true;
  return input.heardUndecodedUnits?.includes(finding.unitIndex) === true;
}

// Decides a word whose sounds were all decoded (§8.0)
function decideHeardWord(input: PolicyInput): PolicyDecision {
  const visible = input.findings.filter((finding) => colourOf(input, finding.siteClass) !== 'hidden');
  const red = visible.filter((finding) => isVerySureSlip(input, finding));
  const lookalikeScore = input.lookalikeScore ?? -Infinity;
  const lookalikeIsRed = lookalikeScore >= lookalikeRedTau(input);
  if (red.length > 0 || lookalikeIsRed) {
    const others = visible.filter((finding) => !red.includes(finding));
    // A different word when the look-alike explains the word at least as well as its strongest slip
    const differentWord = lookalikeIsRed && red.every((finding) => lookalikeScore >= finding.llr);
    return { verdict: 'red', shown: [...red, ...others].slice(0, MAX_SHOWN_FINDINGS), differentWord };
  }
  const amber = amberFindings(input, visible);
  const lookalikeAmber = (input.lookalikeScore ?? -Infinity) >= learnerWordTau(input);
  if (amber.length > 0 || lookalikeAmber) return { verdict: 'amber', shown: amber.slice(0, MAX_SHOWN_FINDINGS), differentWord: false };
  return { verdict: 'clean', shown: [], differentWord: false };
}

// True for a finding that says one of the word's first sounds was left out
function isStartDeletion(finding: SiteFinding): boolean {
  return (finding.siteClass === 'cons_del' || finding.siteClass === 'vowel_del') && finding.unitIndex < ONSET_UNITS;
}

// The word's start was said but not decoded (§8.3): deletions of its first sounds are no evidence. A word they would not
// mark keeps its verdict; otherwise it is decided on its other findings (its score then their strongest), and is grey,
// never red or amber for its start, when nothing else is found. The owner's يَـٰٓأَيُّهَا at 62:9 after a pause was red
// for a missing "yā" the timing head had heard
function decideWithoutDoubts(input: PolicyInput, doubts: readonly SiteFinding[]): PolicyDecision {
  const asHeard = decideHeardWord(input);
  if (asHeard.verdict === 'clean' || asHeard.verdict === 'unclear') return asHeard;
  const others = input.findings.filter((finding) => !doubts.includes(finding));
  const othersScore = Math.max(-Infinity, ...others.map((finding) => finding.llr));
  const decision = decideWord({ ...input, findings: others, wordScore: othersScore, startHeardUndecoded: false, heardUndecodedUnits: [] });
  return decision.verdict === 'clean' ? { verdict: 'unclear', shown: [], differentWord: false } : decision;
}

// A letter or vowel slip that passes Quran Lab's strictest threshold (O1): a validated red class, not a hard letter
// pair, above the class's `strict` site threshold and at or above the `strict` word tau
function isVerySureSlip(input: PolicyInput, finding: SiteFinding): boolean {
  if (colourOf(input, finding.siteClass) !== 'red' || isHardSlip(input, finding)) return false;
  const siteThreshold = input.calibration.siteThreshold(input.context, finding.siteClass, VERY_SURE_SITE_PRESET);
  return finding.llr > siteThreshold && finding.llr >= verySureWordTau(input, finding.siteClass);
}

const VOWEL_CLASSES = ['vowel_sub', 'vowel_del', 'vowel_ins'];

// The strict word tau a slip must also reach, or −∞ when the calibration's word score is not validated (the strict site
// threshold alone then decides)
function verySureWordTau(input: PolicyInput, siteClass: string): number {
  if (input.calibration.wordStatus(input.context) !== 'validated') return -Infinity;
  return input.calibration.wordTau(input.context, VOWEL_CLASSES.includes(siteClass) ? VOWEL_RED_WORD_PRESET : VERY_SURE_WORD_PRESET);
}

// The strict word tau a look-alike must reach to be a different word; ∞ (never) without a validated word score, which
// is the only scale a whole-word LLR can be held to
function lookalikeRedTau(input: PolicyInput): number {
  if (input.calibration.wordStatus(input.context) !== 'validated') return Infinity;
  return input.calibration.wordTau(input.context, VERY_SURE_WORD_PRESET);
}

// The word tau of the learner's level; ∞ when the calibration's word score is not validated
function learnerWordTau(input: PolicyInput): number {
  if (input.calibration.wordStatus(input.context) !== 'validated') return Infinity;
  return input.calibration.wordTau(input.context, wordPresetFor(input.strictness));
}

// The findings shown in amber. With a validated word score every one needs the learner's word gate (the word score at
// the level's word tau), vowel-length findings too (owner, 2026-11-27: no false flags). At `balanced` a vowel-length
// site threshold is below zero, so on its own it flagged words whose evidence favoured what was said (فِى at −0.8 and
// لَهْوًا at −0.77 in the owner's correct Al-Jumuʿah; 23 amber in correct Al-Kahf 1–20). Without a validated word score:
// the length findings, and the red-class ones when any is visible
function amberFindings(input: PolicyInput, visible: readonly SiteFinding[]): SiteFinding[] {
  if (input.calibration.wordStatus(input.context) === 'validated') return input.wordScore >= learnerWordTau(input) ? [...visible] : [];
  const anyRedClass = input.findings.some((finding) => colourOf(input, finding.siteClass) === 'red');
  return visible.filter((finding) => colourOf(input, finding.siteClass) === 'amber' || anyRedClass);
}

// True for a slip the Policy keeps amber whatever its strength: a hard letter pair swapped, or a weak letter dropped
function isHardSlip(input: PolicyInput, finding: SiteFinding): boolean {
  const names = input.tokenNames;
  if (names === undefined) return false;
  const expected = names[finding.expected] ?? '';
  if (finding.siteClass === 'cons_sub') return isHardLetterPair(expected, names[finding.alternative] ?? '');
  return finding.siteClass === 'cons_del' && WEAK_LETTERS.includes(expected);
}

// The colour a class may take (§8.1): validated red classes are red; validated length classes amber; experimental
// classes amber beta in Strict only; off classes never
export function colourOf(input: Pick<PolicyInput, 'calibration' | 'context' | 'strictness'>, siteClass: SiteClass): 'red' | 'amber' | 'hidden' {
  const status = input.calibration.siteStatus(input.context, siteClass);
  if (status === 'off') return 'hidden';
  if (status === 'experimental') return input.strictness === 'strict' ? 'amber' : 'hidden';
  return RED_CLASSES.has(siteClass) ? 'red' : 'amber';
}

const STRICTNESS_LEVELS: readonly Strictness[] = ['lenient', 'standard', 'strict'];

// The strictness levels at which this word would be red. Since O1 red is the same at every level, this is all three or
// none; the summary keeps using it to compare levels
export function redLevels(input: Omit<PolicyInput, 'strictness'>): Strictness[] {
  return STRICTNESS_LEVELS.filter((strictness) => decideWord({ ...input, strictness }).verdict === 'red');
}
