// Pace, Policy, stopping and starting forms, the calibration reader and the alignment costs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignToWindow, buildAlignmentCosts } from '../src/alignment.ts';
import { readCalibration, sitePresetFor, wordPresetFor } from '../src/calibration.ts';
import { PaceEstimator } from '../src/pace.ts';
import { colourOf, decideWord, isHardLetterPair, redLevels } from '../src/policy.ts';
import type { PolicyInput } from '../src/policy.ts';
import type { SiteFinding } from '../src/types.ts';
import { ibtidaVariants, waqfVariants, waslEndVariants, waslStartVariants } from '../src/variants.ts';
import { ids, testCalibration, vocabulary } from './support.ts';

// Variants as space-separated names, for readable assertions
function named(variants: number[][]): string[] {
  return variants.map((variant) => variant.map((id) => vocabulary.names[id]).join(' '));
}

test('Pace starts at the tempo prior, follows the samples and stays inside the band', () => {
  const pace = new PaceEstimator('tadwir');
  assert.equal(pace.harakaMs(), 210);
  for (let index = 0; index < 24; index++) pace.addSample(250, index * 100);
  assert.ok(Math.abs(pace.harakaMs() - (24 * 250 + 8 * 210) / 32) < 1e-9);
  for (let index = 0; index < 24; index++) pace.addSample(1000, 3000 + index * 100);
  assert.equal(pace.harakaMs(), 290, 'clamped to the top of the Tadwīr band');
});

test('the breath pause and stuck time scale with the ḥaraka, with their floors', () => {
  const pace = new PaceEstimator('hadr');
  assert.equal(pace.breathPauseMs(), Math.max(300, 4 * 140));
  assert.equal(pace.stuckMs(), 2500);
  const slow = new PaceEstimator('tahqiq');
  assert.equal(slow.stuckMs(), 12 * 300);
});

test('a reciter outside the tempo band for 30 s gets one tempo suggestion', () => {
  const pace = new PaceEstimator('tadwir');
  const suggestions: string[] = [];
  for (let second = 0; second <= 40; second++) {
    const suggestion = pace.addSample(110, second * 1000);
    if (suggestion !== null) suggestions.push(suggestion);
  }
  assert.deepEqual(suggestions, ['hadr']);
});

test('Auto follows a fast or a slow reciter and never suggests a tempo', () => {
  const pace = new PaceEstimator('auto');
  assert.equal(pace.harakaMs(), 210);
  const suggestions: string[] = [];
  for (let second = 0; second <= 40; second++) {
    const suggestion = pace.addSample(110, second * 1000);
    if (suggestion !== null) suggestions.push(suggestion);
  }
  assert.deepEqual(suggestions, []);
  assert.ok(pace.harakaMs() < 150, 'follows the fast reciter below the Tadwīr band');
  const slow = new PaceEstimator('auto');
  for (let index = 0; index < 40; index++) slow.addSample(400, index * 1000);
  assert.ok(slow.harakaMs() > 290, 'follows the slow reciter above the Tadwīr band');
});

// A finding of a class at an LLR (expected and heard as token names), for Policy tests. The test calibration's site
// thresholds are 1 (strict), −1 (balanced), −3 (sensitive); its word taus 7 (strict), 5 (general), 3 (beginner)
function finding(siteClass: SiteFinding['siteClass'], llr: number, expected = 'ر', heard = 'ل'): SiteFinding {
  return { siteClass, unitIndex: 0, expected: ids(expected)[0] ?? 0, alternative: heard === '' ? -1 : (ids(heard)[0] ?? 0), llr, margin: llr + 1 };
}

// A Policy input with the test calibration and the vocabulary's names
function policyInput(wordScore: number, findings: SiteFinding[], extra: Partial<PolicyInput> = {}): PolicyInput {
  return { calibration: testCalibration(), context: 'c16_l64', strictness: 'standard', wordScore, findings, meanConfidence: 0.9, tokenNames: vocabulary.names, ...extra };
}

test('grey for unclear audio and for a word that could not be scored (#5), never clean', () => {
  assert.equal(decideWord(policyInput(9, [finding('vowel_sub', 9)], { meanConfidence: 0.3 })).verdict, 'unclear');
  assert.equal(decideWord(policyInput(-Infinity, [])).verdict, 'unclear');
});

test('a letter slip is red only past Quran Lab\'s strictest threshold (O1), the same at every level; below it the level shows amber', () => {
  const sure = policyInput(9, [finding('cons_sub', 9)]);
  assert.deepEqual(redLevels(sure), ['lenient', 'standard', 'strict']);
  const possible = policyInput(6, [finding('cons_sub', 6)]);
  assert.deepEqual(redLevels(possible), []);
  assert.equal(decideWord({ ...possible, strictness: 'strict' }).verdict, 'amber', 'Strict: past the general tau (5)');
  assert.equal(decideWord({ ...possible, strictness: 'standard' }).verdict, 'clean', 'Standard follows the strict set of Quran Lab: under its tau (7)');
  assert.equal(decideWord({ ...possible, strictness: 'lenient' }).verdict, 'clean', 'under the strict tau (7)');
  assert.equal(decideWord(policyInput(4, [finding('cons_sub', 4)], { strictness: 'strict' })).verdict, 'clean', 'under the general tau (5)');
});

test('a vowel slip (zabar / zer / pesh) is red from Quran Lab\'s default word preset, at every level (2026-12-01)', () => {
  assert.deepEqual(redLevels(policyInput(6, [finding('vowel_sub', 6)])), ['lenient', 'standard', 'strict'], 'past the general tau (5)');
  assert.deepEqual(redLevels(policyInput(4, [finding('vowel_sub', 4)])), [], 'under the general tau (5)');
});

test('every finding counts: a letter slip is red even when a vowel-length finding is stronger (#3)', () => {
  const decision = decideWord(policyInput(12, [finding('short_to_long', 12, 'u', 'uu'), finding('cons_sub', 8)]));
  assert.equal(decision.verdict, 'red');
  assert.equal(decision.shown[0]?.siteClass, 'cons_sub', 'the red slip is shown first');
  assert.equal(decideWord(policyInput(12, [finding('short_to_long', 12, 'u', 'uu')])).verdict, 'amber', 'length alone is amber');
});

test('hard letter pairs and a dropped ع or ء are amber, never red (#4); other letters are red', () => {
  assert.equal(decideWord(policyInput(9, [finding('cons_sub', 9, 'ص', 'س')])).verdict, 'amber');
  assert.equal(decideWord(policyInput(9, [finding('cons_sub', 9, 'ض', 'ظ')])).verdict, 'amber', 'ض/ظ added in Stage 1');
  assert.equal(decideWord(policyInput(9, [finding('cons_del', 9, 'ع', '')])).verdict, 'amber');
  assert.equal(decideWord(policyInput(9, [finding('cons_sub', 9, 'ر', 'ل')])).verdict, 'red');
  assert.ok(isHardLetterPair('ص', 'س') && isHardLetterPair('س', 'ص') && !isHardLetterPair('ر', 'ل'));
});

test('a look-alike word is red at the strict word tau, amber at the level\'s tau, nothing below (§5.4)', () => {
  const red = decideWord(policyInput(2, [], { lookalikeScore: 8 }));
  assert.equal(red.verdict, 'red');
  assert.equal(red.differentWord, true);
  assert.equal(decideWord(policyInput(2, [], { lookalikeScore: 6, strictness: 'strict' })).verdict, 'amber', 'Strict: past the general tau (5)');
  assert.equal(decideWord(policyInput(2, [], { lookalikeScore: 6 })).verdict, 'clean', 'Standard: under the strict tau (7)');
  assert.equal(decideWord(policyInput(2, [], { lookalikeScore: 2 })).verdict, 'clean');
});

test('an experimental class is amber in Strict only; an off class is never shown', () => {
  const calibration = testCalibration({ consSubStatus: 'experimental' });
  assert.equal(colourOf({ calibration, context: 'c16_l64', strictness: 'standard' }, 'cons_sub'), 'hidden');
  assert.equal(colourOf({ calibration, context: 'c16_l64', strictness: 'strict' }, 'cons_sub'), 'amber');
  assert.equal(colourOf({ calibration, context: 'c16_l64', strictness: 'strict' }, 'insertion'), 'hidden');
});

test('learner settings map to Quran Lab presets the right way round', () => {
  assert.equal(sitePresetFor('lenient'), 'strict');
  assert.equal(sitePresetFor('standard'), 'strict');
  assert.equal(sitePresetFor('strict'), 'balanced');
  assert.equal(wordPresetFor('standard'), 'strict');
  assert.equal(wordPresetFor('strict'), 'general');
});

test('the calibration reader refuses another format and names a missing field', () => {
  assert.throws(() => readCalibration({ format: 'something/2' }), /Unsupported calibration format/);
  const calibration = testCalibration();
  assert.equal(calibration.siteThreshold('c16_l64', 'vowel_sub', 'balanced'), -1);
  assert.equal(calibration.wordTau('c16_l64', 'general'), 5);
  assert.throws(() => calibration.siteThreshold('c99', 'vowel_sub', 'balanced'), /calibration context "c99"/);
});

test('waqf forms: final vowel to sukūn, tanwīn dropped, tanwīn fatḥ to ā, tāʾ marbūṭa to h', () => {
  assert.ok(named(waqfVariants(vocabulary, ids('ء a ح a د u ن'))).includes('ء a ح a د'));
  assert.ok(named(waqfVariants(vocabulary, ids('ر a ب i'))).includes('ر a ب'));
  assert.ok(named(waqfVariants(vocabulary, ids('ح u ك م a ن'))).includes('ح u ك م aa'));
  assert.ok(named(waqfVariants(vocabulary, ids('ق aa ر i ع a ت u'))).includes('ق aa ر i ع a ه'));
});

test('ibtidāʾ forms add the glottal stop and a vowel only for hamzat al-waṣl words', () => {
  assert.deepEqual(named(ibtidaVariants(vocabulary, ids('ل ح a م د u'), true)), ['ء a ل ح a م د u', 'ء i ل ح a م د u', 'ء u ل ح a م د u']);
  assert.deepEqual(ibtidaVariants(vocabulary, ids('ر a ب i'), false), []);
});

test('waṣl forms bring back a final vowel or tanwīn, and drop hamzat al-waṣl at an ayah start', () => {
  assert.ok(named(waslEndVariants(vocabulary, ids('ء a ح a د'))).includes('ء a ح a د u ن'));
  assert.ok(named(waslEndVariants(vocabulary, ids('ع a ه'))).includes('ع a ت u'));
  assert.deepEqual(named(waslStartVariants(vocabulary, ids('ء a ل ح a م د u'), true)), ['ل ح a م د u']);
});

test('alignment: confusable pairs cost half, and the caller prices where the path may start', () => {
  const costs = buildAlignmentCosts(vocabulary);
  const heard = (names: string) => ids(names).map((token) => ({ token, confidence: 1 }));
  assert.equal(costs.substitute(ids('ق')[0] ?? 0, heard('ك')[0] ?? { token: 0, confidence: 1 }), 0.5);
  assert.equal(costs.substitute(ids('u')[0] ?? 0, heard('uu')[0] ?? { token: 0, confidence: 1 }), 0.5);
  const expected = ids('ق u ل ه u').map((token, index) => ({ token, wordSlot: index < 3 ? 0 : 1 }));
  const fromSecondWord = alignToWindow(expected, heard('ه u'), costs, (index) => (index === 3 ? 0 : 5));
  assert.equal(fromSecondWord.cost, 0);
  assert.equal(fromSecondWord.startIndex, 3);
  assert.equal(fromSecondWord.endIndex, 5);
});

test('amber needs the level\'s word tau too: a vowel-length finding alone no longer marks a word (no false flags, 2026-11-27)', () => {
  assert.equal(decideWord(policyInput(-0.8, [finding('short_to_long', -0.8, 'i', 'ii')])).verdict, 'clean', 'evidence for what was said, as the owner\'s فِى');
  assert.equal(decideWord(policyInput(4, [finding('long_to_short', 4, 'aa', 'a')])).verdict, 'clean', 'under the general tau (5)');
  assert.equal(decideWord(policyInput(6, [finding('long_to_short', 6, 'aa', 'a')], { strictness: 'strict' })).verdict, 'amber', 'Strict: past the general tau (5)');
  assert.equal(decideWord(policyInput(6, [finding('long_to_short', 6, 'aa', 'a')])).verdict, 'clean', 'Standard: under the strict tau (7)');
  assert.equal(decideWord(policyInput(8, [finding('long_to_short', 8, 'aa', 'a')])).verdict, 'amber', 'Standard: past it');
  assert.equal(decideWord(policyInput(8, [finding('long_to_short', 8, 'aa', 'a')], { strictness: 'lenient' })).verdict, 'clean', 'Lenient shows no amber tips');
});

test('a sound the timing head held inside the word but no head decoded is no evidence: grey, never red (يسٓ, 2026-11-27)', () => {
  const missingNun = { ...finding('cons_del', 9.7, 'ن', ''), unitIndex: 3 };
  assert.equal(decideWord(policyInput(9.7, [missingNun])).verdict, 'red', 'when the timing head did not hear it');
  assert.equal(decideWord(policyInput(9.7, [missingNun], { heardUndecodedUnits: [3] })).verdict, 'unclear');
  assert.equal(decideWord(policyInput(9.7, [missingNun, finding('cons_sub', 9)], { heardUndecodedUnits: [3] })).verdict, 'red', 'a real slip elsewhere still counts');
  assert.equal(decideWord(policyInput(9.7, [missingNun], { heardUndecodedUnits: [1] })).verdict, 'red', 'only the units it held');
});

test('a start said but not decoded: its missing first sound is grey, never red; other slips still count (يَـٰٓأَيُّهَا, 2026-11-27)', () => {
  const missingStart = (unitIndex: number, llr: number): SiteFinding => ({ ...finding('cons_del', llr, 'ي', ''), unitIndex });
  assert.equal(decideWord(policyInput(10.5, [missingStart(0, 10.5)])).verdict, 'red', 'when nothing says the start was said');
  assert.equal(decideWord(policyInput(10.5, [missingStart(0, 10.5)], { startHeardUndecoded: true })).verdict, 'unclear');
  assert.equal(decideWord(policyInput(2, [missingStart(0, 2)], { startHeardUndecoded: true })).verdict, 'clean', 'a word it would not mark stays clean');
  assert.equal(decideWord(policyInput(10.5, [missingStart(0, 10.5), finding('cons_sub', 9)], { startHeardUndecoded: true })).verdict, 'red', 'a real slip elsewhere');
  assert.equal(decideWord(policyInput(10.5, [missingStart(3, 10.5)], { startHeardUndecoded: true })).verdict, 'red', 'only the first sounds');
});
