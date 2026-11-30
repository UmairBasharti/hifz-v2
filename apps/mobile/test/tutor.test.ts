// The Tutor (docs/TUTOR_PROPOSAL.md): ayah grades from a recitation with the words hidden, spaced repetition, the goals'
// order, today's plan (sabaq kept until passed, sabqi, manzil by style) and fluency
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ayahGrades, fluencyOf, goalOrder, goalProgress, masteryOf, nextMemory, nextPart, todayPlan, withGrades } from '../src/progress/tutor.ts';
import type { AyahMemory, QuranShape } from '../src/progress/tutor.ts';

// A small Quran: every surah has 5 ayahs, ten ayahs a page, juz by tens of surahs
const SHAPE: QuranShape = { ayahCountOf: () => 5, pageOf: (surah, ayah) => Math.floor(((surah - 1) * 5 + ayah - 1) / 10) + 1, juzOf: (surah) => Math.ceil(surah / 10) };
const TODAY = '2026-11-29';

// A word's look at the end of a recitation
function look(mark: 'revealed' | 'hidden' | 'hinted' | 'wrong' | 'skipped', extra: { verdict?: 'red' | 'amber' | null; peeked?: boolean } = {}) {
  return { mark, verdict: extra.verdict ?? null, peeked: extra.peeked ?? false };
}

// A memory passed on a day, with a number of good reviews and days to the next
function passed(day: string, intervalDays = 1, reviews = 1): AyahMemory {
  return { reviews, intervalDays, due: day, lastGrade: 5, lastDay: day, passedOn: day };
}

test('each ayah is graded from its words: 5 clean, 4 a nudge or amber, 2 a word given, 1 wrong or skipped; left part-way, none', () => {
  const words = {
    '114:1:1': look('revealed'), '114:1:2': look('revealed'),
    '114:2:1': look('revealed', { peeked: true }), '114:2:2': look('revealed'),
    '114:3:1': look('hinted'), '114:3:2': look('revealed'),
    '114:4:1': look('skipped'), '114:4:2': look('revealed'),
    '114:5:1': look('revealed'), '114:5:2': look('hidden'),
  };
  assert.deepEqual([...ayahGrades(words, 114, 1, 5)], [[1, 5], [2, 4], [3, 2], [4, 1]]);
});

test('spaced repetition: good grades push the next review out (1, 3, then growing), a forgotten ayah returns tomorrow', () => {
  const first = nextMemory(undefined, 5, '2026-11-01');
  assert.deepEqual([first.intervalDays, first.due, first.passedOn], [1, '2026-11-02', '2026-11-01']);
  const second = nextMemory(first, 5, '2026-11-02');
  const third = nextMemory(second, 5, '2026-11-05');
  assert.deepEqual([second.intervalDays, third.intervalDays], [3, 8]);
  const forgotten = nextMemory(third, 2, '2026-11-13');
  assert.deepEqual([forgotten.reviews, forgotten.due, forgotten.passedOn], [0, '2026-11-14', '2026-11-01'], 'passed once stays memorised');
});

test('one grade a day counts: a second good recitation does not grow the interval again; a worse one keeps the lower grade', () => {
  const once = nextMemory(undefined, 5, TODAY);
  assert.deepEqual(nextMemory(once, 5, TODAY), once);
  assert.equal(nextMemory(once, 4, TODAY).lastGrade, 4);
  assert.equal(nextMemory(once, 1, TODAY).reviews, 0);
});

test('mastery: New until passed, then Learning, Strong from a week, Mastered from three weeks', () => {
  assert.deepEqual([undefined, passed(TODAY, 1), passed(TODAY, 8), passed(TODAY, 25)].map(masteryOf), ['new', 'learning', 'strong', 'mastered']);
  assert.equal(masteryOf({ ...passed(TODAY), passedOn: null }), 'new');
});

test('the goals: Juz Amma from An-Nas back; the Sunnah surahs from Al-Mulk; the whole Quran Juz Amma first', () => {
  assert.deepEqual(goalOrder('juzAmma', SHAPE).slice(0, 2), [{ surah: 114, ayah: 1 }, { surah: 114, ayah: 2 }]);
  assert.equal(goalOrder('juzAmma', SHAPE).at(-1)?.surah, 78);
  assert.equal(goalOrder('sunnah', SHAPE)[0]?.surah, 67);
  assert.deepEqual([goalOrder('quran', SHAPE)[0]?.surah, goalOrder('quran', SHAPE)[37 * 5]?.surah], [114, 1]);
});

test("the sabaq is the goal's next ayahs at the pace, kept until passed, and shown done on the day it is passed", () => {
  const plan = (memory: Record<string, AyahMemory>, pace: 'ayahs3' | 'page' = 'ayahs3') => todayPlan({ goal: 'juzAmma', pace, revision: 'smart', memory, doneToday: [], today: TODAY, shape: SHAPE });
  assert.deepEqual(plan({}).sabaq, { kind: 'sabaq', surah: 114, fromAyah: 1, toAyah: 3, done: false });
  const halfLearned = { '114:1': passed('2026-11-20') };
  assert.deepEqual([plan(halfLearned).sabaq?.fromAyah, plan(halfLearned).sabaq?.toAyah], [2, 4]);
  const passedToday = { '114:1': passed(TODAY), '114:2': passed(TODAY), '114:3': passed(TODAY) };
  assert.deepEqual([plan(passedToday).sabaq?.fromAyah, plan(passedToday).sabaq?.done], [1, true]);
  assert.equal(plan({}, 'page').sabaq?.toAyah, 5, 'a page never runs past its surah');
});

test('sabqi takes the last week\'s lessons still Learning; manzil (smart) the memorised ayahs that are due', () => {
  const memory = { '114:1': passed('2026-11-26'), '114:2': passed('2026-11-26'), '113:1': { ...passed('2026-10-01', 10, 4), due: '2026-11-28' }, '113:2': { ...passed('2026-10-01', 30, 6), due: '2026-12-20' } };
  const plan = todayPlan({ goal: 'juzAmma', pace: 'ayahs3', revision: 'smart', memory, doneToday: [], today: TODAY, shape: SHAPE });
  assert.deepEqual(plan.sabqi.map((part) => [part.surah, part.fromAyah, part.toAyah]), [[114, 1, 2]]);
  assert.deepEqual(plan.manzil.map((part) => [part.surah, part.fromAyah, part.toAyah]), [[113, 1, 1]]);
  assert.deepEqual([plan.sabaq?.surah, plan.sabaq?.fromAyah], [114, 3]);
});

test('a part is done when a finished recitation today with the words hidden covered it; Next is the first not done', () => {
  const memory = { '114:1': passed('2026-11-26'), '114:2': passed('2026-11-26') };
  const doneToday = [{ surah: 114, fromAyah: 1, toAyah: 5, wordsHidden: true, endedEarly: false }];
  const plan = todayPlan({ goal: 'juzAmma', pace: 'ayahs3', revision: 'smart', memory, doneToday, today: TODAY, shape: SHAPE });
  assert.equal(plan.sabqi[0]?.done, true);
  assert.equal(nextPart(plan)?.kind, 'sabaq');
  const readAlong = todayPlan({ goal: 'juzAmma', pace: 'ayahs3', revision: 'smart', memory, doneToday: [{ ...doneToday[0]!, wordsHidden: false }], today: TODAY, shape: SHAPE });
  assert.equal(readAlong.sabqi[0]?.done, false, 'reading along does not count as revision');
});

test('the seven-day manzil revises the memorised ayahs of the day\'s manzil only', () => {
  const memory = { '1:1': passed('2026-01-01', 40, 8), '60:1': passed('2026-01-01', 40, 8) };
  const plan = todayPlan({ goal: 'quran', pace: 'ayahs3', revision: 'sevenDays', memory, doneToday: [], today: TODAY, shape: SHAPE });
  const surahs = plan.manzil.map((part) => part.surah);
  assert.ok(surahs.length <= 1 && surahs.every((surah) => surah === 1 || surah === 60), surahs.join(','));
});

test('goal progress counts memorised, strong and mastered ayahs and the days left at the pace', () => {
  const memory = withGrades({}, 114, new Map([[1, 5], [2, 5], [3, 2]]), TODAY);
  const progress = goalProgress('juzAmma', 'ayahs5', memory, SHAPE);
  assert.deepEqual([progress.total, progress.memorised, progress.daysLeft], [185, 2, 37]);
});

test('fluency is the share of the words reached said with no help and no mark', () => {
  const words = { '114:1:1': look('revealed'), '114:1:2': look('revealed', { verdict: 'amber' }), '114:1:3': look('hinted'), '114:1:4': look('revealed'), '114:2:1': look('hidden'), '114:0:1': look('revealed') };
  assert.equal(fluencyOf(words), 0.5);
  assert.equal(fluencyOf({}), null);
});

test('saved progress from before the Tutor gains an empty memory; only recitations with the words hidden are graded', async () => {
  const { emptyProgress, readProgress, withSessionMemory } = await import('../src/progress/progress-model.ts');
  assert.deepEqual(readProgress({ version: 1, sessions: [], words: {}, days: [], bookmarks: [] })?.memory, {});
  const session = { id: 'a', startedAt: 0, endedAt: Date.UTC(2026, 10, 29, 12), surah: 114, fromAyah: 1, toAyah: 1, strictness: 'standard' as const, mushaf: 'madani' as const, words: { '114:1:1': look('revealed') }, addedAfter: {}, endedEarly: false };
  assert.deepEqual(Object.keys(withSessionMemory(emptyProgress(), { ...session, wordsHidden: true }).memory), ['114:1']);
  assert.deepEqual(withSessionMemory(emptyProgress(), { ...session, wordsHidden: false }).memory, {});
});
