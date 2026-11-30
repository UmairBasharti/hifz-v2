// Replays every take listed in corpus.json through the engine and checks what must stay true: correct takes get no
// more reds than their baseline, seeded mistakes are red, correct words around them are not, and the engine keeps up
// with the audio. The saved takes stay on this machine (out/runs); the list of takes and their expectations is in git.
import fs from 'node:fs';
import path from 'node:path';
import type { Strictness } from '@hifzai/engine';
import { HARNESS_DIR } from '../files.ts';
import { HarnessSetupError } from '../sdk.ts';
import { evaluateTake } from './evaluate.ts';
import type { TakeEvaluation } from './evaluate.ts';

const CORPUS_PATH = path.join(HARNESS_DIR, 'corpus.json');
const RUNS_DIR = path.join(HARNESS_DIR, 'out', 'runs');

// One take of the corpus and what it must show
interface CorpusTake {
  run: string;
  range: string;
  note?: string;
  maxRedPer100?: Partial<Record<Strictness, number>>;
  maxWrong?: number;
  maxSkipped?: number;
  maxAdded?: number;
  mustBeRed?: string[];
  mustNotBeRed?: string[];
  // Seeded swaps: these words are expected as their look-alike, so the correct recitation is a swap to mark
  swap?: string[];
  // Amber marks allowed per level on a correct take (the owner's rule, 2026-11-27: no false flags, amber included)
  maxAmber?: Partial<Record<Strictness, number>>;
  // Words the hifz gate (Normal) must pass on the first try: correct stops, held sounds and starts it once failed
  gateMustPass?: string[];
  // Real slips the hifz gate (Normal) must fail at least once (a skipped ayah, a word cut short)
  gateMustFail?: string[];
  // Words marked and then said again correctly: as the app scores, they must end clean (owner, 2026-11-27: a correct
  // repeat fixes the word)
  liveMustBeClean?: string[];
}

// The outcome of one take: each failed expectation, in words
interface TakeOutcome {
  take: CorpusTake;
  failures: string[];
  speedLine: string;
  skipped: boolean;
}

// Runs every take of the corpus and prints a pass/fail line for each; exit code 1 when any expectation fails
export async function runRegress(): Promise<number> {
  const takes = readCorpus();
  const outcomes = takes.map(checkTake);
  printOutcomes(outcomes);
  const failed = outcomes.filter((outcome) => outcome.failures.length > 0).length;
  return failed === 0 ? 0 : 1;
}

// The takes listed in corpus.json
function readCorpus(): CorpusTake[] {
  if (!fs.existsSync(CORPUS_PATH)) throw new HarnessSetupError(`Missing ${CORPUS_PATH}`);
  const corpus = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8')) as { takes?: CorpusTake[] };
  return corpus.takes ?? [];
}

// Replays one take and compares it with its expectations; a take not saved on this machine is skipped, not failed
function checkTake(take: CorpusTake): TakeOutcome {
  if (!fs.existsSync(path.join(RUNS_DIR, `${take.run}.json`))) {
    return { take, failures: [], speedLine: '', skipped: true };
  }
  const gate = take.gateMustPass === undefined && take.gateMustFail === undefined ? {} : { gate: 'normal' as const };
  const evaluation = evaluateTake({ runName: take.run, range: take.range, ...(take.swap === undefined ? {} : { swap: take.swap }), ...gate });
  const failures = [...redFailures(take, evaluation), ...amberFailures(take, evaluation), ...trackerFailures(take, evaluation), ...wordFailures(take, evaluation), ...gateFailures(take, evaluation), ...repeatFailures(take, evaluation)];
  const speed = evaluation.live.speed;
  if (!speed.passes) failures.push(`engine too slow: p95 ${speed.p95Ms.toFixed(1)} ms, longest ${speed.longestMs.toFixed(0)} ms, behind ${(speed.backlogMs / 1000).toFixed(2)} s`);
  const speedLine = `p95 ${speed.p95Ms.toFixed(1)} ms · longest ${speed.longestMs.toFixed(0)} ms`;
  return { take, failures, speedLine, skipped: false };
}

// Reds per 100 words above the take's baseline, per strictness
function redFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const failures: string[] = [];
  for (const report of evaluation.reports) {
    const limit = take.maxRedPer100?.[report.strictness];
    if (limit !== undefined && report.redPer100Words > limit) {
      failures.push(`${report.strictness}: ${report.redPer100Words} red per 100 words (baseline ${limit}): ${report.redWords.map((word) => word.wordKey).join(', ')}`);
    }
  }
  return failures;
}

// More amber marks than the take allows, per strictness
function amberFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const failures: string[] = [];
  for (const report of evaluation.reports) {
    const limit = take.maxAmber?.[report.strictness];
    if (limit !== undefined && report.amber > limit) failures.push(`${report.strictness}: ${report.amber} amber (allowed ${limit}): ${report.amberWords.map((word) => word.wordKey).join(', ')}`);
  }
  return failures;
}

// Words said again correctly that still show a mark, as the app scores the take
function repeatFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const stillMarked = (take.liveMustBeClean ?? []).filter((wordKey) => evaluation.live.liveVerdicts[wordKey] !== 'clean');
  return stillMarked.length === 0 ? [] : [`said again correctly, still marked: ${stillMarked.map((wordKey) => `${wordKey} (${evaluation.live.liveVerdicts[wordKey] ?? 'not scored'})`).join(', ')}`];
}

// Words the hifz gate failed before passing them, though the take says them correctly, and real slips it let through
function gateFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const failed = new Set((evaluation.gate?.failed ?? []).map((entry) => entry.split(' ')[0]));
  const wrong = (take.gateMustPass ?? []).filter((wordKey) => failed.has(wordKey));
  const letThrough = (take.gateMustFail ?? []).filter((wordKey) => !failed.has(wordKey));
  const failures: string[] = [];
  if (wrong.length > 0) failures.push(`hifz gate failed a correct word: ${wrong.join(', ')}`);
  if (letThrough.length > 0) failures.push(`hifz gate let a real slip through: ${letThrough.join(', ')}`);
  return failures;
}

// More different-word, skipped or added-word marks than the take's baseline
function trackerFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const failures: string[] = [];
  const wrong = evaluation.tracker['wrong'];
  const skipped = evaluation.tracker['skipped'];
  const added = evaluation.tracker['added'];
  if (take.maxAdded !== undefined && Array.isArray(added) && added.length > take.maxAdded) failures.push(`added word ${added.length} (baseline ${take.maxAdded}): ${added.join(', ')}`);
  if (take.maxWrong !== undefined && Array.isArray(wrong) && wrong.length > take.maxWrong) failures.push(`different word ${wrong.length} (baseline ${take.maxWrong}): ${wrong.join(', ')}`);
  if (take.maxSkipped !== undefined && Array.isArray(skipped) && skipped.length > take.maxSkipped) failures.push(`skipped ${skipped.length} (baseline ${take.maxSkipped}): ${skipped.join(', ')}`);
  return failures;
}

// Seeded mistakes that were not marked, and correct words that were, at Standard
function wordFailures(take: CorpusTake, evaluation: TakeEvaluation): string[] {
  const standard = evaluation.reports.find((report) => report.strictness === 'standard');
  const marked = new Set([...(standard?.redWords.map((word) => word.wordKey) ?? []), ...wordMarks(evaluation)]);
  const missed = (take.mustBeRed ?? []).filter((wordKey) => !marked.has(wordKey));
  const falselyMarked = (take.mustNotBeRed ?? []).filter((wordKey) => marked.has(wordKey));
  const failures: string[] = [];
  if (missed.length > 0) failures.push(`mistake not marked: ${missed.join(', ')}`);
  if (falselyMarked.length > 0) failures.push(`correct word marked: ${falselyMarked.join(', ')}`);
  return failures;
}

// The words the tracker marked as a different word or skipped
function wordMarks(evaluation: TakeEvaluation): string[] {
  const wrong = evaluation.tracker['wrong'];
  const skipped = evaluation.tracker['skipped'];
  return [...(Array.isArray(wrong) ? wrong : []), ...(Array.isArray(skipped) ? skipped : [])];
}

// One line per take, then the failures under it
function printOutcomes(outcomes: TakeOutcome[]): void {
  console.log('');
  for (const outcome of outcomes) {
    const label = `${outcome.take.run} (${outcome.take.range}${outcome.take.swap === undefined ? '' : `, swapped ${outcome.take.swap.join(' ')}`})`;
    if (outcome.skipped) {
      console.log(`SKIP  ${label}: not saved on this machine`);
      continue;
    }
    console.log(`${outcome.failures.length === 0 ? 'PASS' : 'FAIL'}  ${label} · ${outcome.speedLine}`);
    for (const failure of outcome.failures) console.log(`        ${failure}`);
  }
  const failed = outcomes.filter((outcome) => outcome.failures.length > 0).length;
  const ran = outcomes.filter((outcome) => !outcome.skipped).length;
  console.log(`\n${ran - failed} of ${ran} takes pass${outcomes.length > ran ? ` (${outcomes.length - ran} not on this machine)` : ''}`);
}
