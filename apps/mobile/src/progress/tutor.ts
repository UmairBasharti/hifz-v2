// The Tutor (docs/TUTOR_PROPOSAL.md, Stage 4c, 2026-11-29): a memory for every ayah, graded by each recitation with the
// words hidden and brought back by spaced repetition; the goals huffaz follow; and today's plan as a teacher runs it:
// sabaq (the new lesson, kept until it is passed), sabqi (the last week's lessons) and manzil (older revision). Pure
// functions over plain data, so node tests them (test/tutor.test.ts)
import type { WordView } from '../recitation/controller';

export type MemoriseGoal = 'juzAmma' | 'sunnah' | 'quran';
export type DailyPace = 'ayahs3' | 'ayahs5' | 'halfPage' | 'page' | 'twoPages';
export type RevisionStyle = 'smart' | 'sevenDays' | 'juzADay';

export const MEMORISE_GOALS: readonly MemoriseGoal[] = ['juzAmma', 'sunnah', 'quran'];
export const DAILY_PACES: readonly DailyPace[] = ['ayahs3', 'ayahs5', 'halfPage', 'page', 'twoPages'];
export const REVISION_STYLES: readonly RevisionStyle[] = ['smart', 'sevenDays', 'juzADay'];

// One ayah's memory: how many good reviews in a row, the days until the next, when it is due, the last grade and day,
// and the day it was first passed (null while New)
export type AyahMemory = { reviews: number; intervalDays: number; due: string; lastGrade: number; lastDay: string; passedOn: string | null };
export type Mastery = 'new' | 'learning' | 'strong' | 'mastered';

// An ayah by its surah and number
export type AyahRef = { surah: number; ayah: number };
// A part of today's plan: which kind, its ayahs, and whether it is done today
export type PlanPart = { kind: 'sabaq' | 'sabqi' | 'manzil'; surah: number; fromAyah: number; toAyah: number; done: boolean };
export type TodayPlan = { sabaq: PlanPart | null; sabqi: PlanPart[]; manzil: PlanPart[] };
// What the plan needs to know about the Quran: each surah's ayahs, and each ayah's Madani page and juz
export type QuranShape = { ayahCountOf: (surah: number) => number; pageOf: (surah: number, ayah: number) => number; juzOf: (surah: number, ayah: number) => number };
// A recitation done today, for "done" ticks: its ayahs, whether the words were hidden, and whether it was finished
export type DoneRecitation = { surah: number; fromAyah: number; toAyah: number; wordsHidden: boolean; endedEarly: boolean };

type WordLook = Pick<WordView, 'mark' | 'verdict' | 'peeked'>;

// The grade that counts as remembered (spaced repetition goes on), and the one a lesson must reach to be passed
const REMEMBERED_GRADE = 3;
const PASS_GRADE = 4;
// Days to the next review after the first and second good reviews, then the growth by grade
const FIRST_INTERVAL = 1;
const SECOND_INTERVAL = 3;
const GROWTH: Readonly<Record<number, number>> = { 3: 1.4, 4: 2, 5: 2.5 };
// Mastery by the days to the next review
const STRONG_DAYS = 7;
const MASTERED_DAYS = 21;
// Sabqi: the lessons of the last week still Learning; at most this many parts a day
const SABQI_DAYS = 7;
const MAX_PARTS = 3;
// Manzil: at most this many ayahs a day
const MANZIL_AYAHS = 40;
// The surahs of each goal, in learning order
const JUZ_AMMA = Array.from({ length: 37 }, (_unused, index) => 114 - index);
const SUNNAH_SURAHS = [67, 18, 36, 56, 55, 32];
const REST_OF_QURAN = Array.from({ length: 77 }, (_unused, index) => index + 1);
// The seven manzils of the weekly round (fami bi shawq), each by its first surah
const MANZIL_STARTS = [1, 5, 10, 17, 26, 37, 50];
// Ayahs a day at each pace, for the finish date (a Madani page holds about 10.3 ayahs: 6,236 over 604)
const AYAHS_PER_DAY: Readonly<Record<DailyPace, number>> = { ayahs3: 3, ayahs5: 5, halfPage: 5.2, page: 10.3, twoPages: 20.6 };

// Each ayah's grade from one recitation with the words hidden, for the ayahs recited to their end (an ayah left
// part-way gets a grade only for a big mistake in it): 5 nothing to note, 4 a nudge or a possible small slip, 2 a word
// shown or said by the qari, 1 a word wrong or skipped
export function ayahGrades(words: Readonly<Record<string, WordLook>>, surah: number, fromAyah: number, toAyah: number): Map<number, number> {
  const grades = new Map<number, number>();
  for (let ayah = fromAyah; ayah <= toAyah; ayah++) {
    const looks = Object.entries(words).filter(([key]) => key.startsWith(`${surah}:${ayah}:`)).map(([, look]) => look);
    const grade = gradeOfAyah(looks);
    if (grade !== null) grades.set(ayah, grade);
  }
  return grades;
}

// One ayah's grade from its words' looks, or null when it was not recited to its end without a big mistake
function gradeOfAyah(looks: WordLook[]): number | null {
  if (looks.length === 0) return null;
  if (looks.some((look) => look.mark === 'wrong' || look.mark === 'skipped' || look.verdict === 'red')) return 1;
  if (looks.some((look) => look.mark === 'hidden')) return null;
  if (looks.some((look) => look.mark === 'hinted')) return 2;
  if (looks.some((look) => look.peeked || look.verdict === 'amber')) return 4;
  return 5;
}

// The memory after a grade today: remembered, the next review moves further away; forgotten, it comes back tomorrow
// and its count starts again. One grade a day counts: a second recitation the same day can only lower it
export function nextMemory(previous: AyahMemory | undefined, grade: number, today: string): AyahMemory {
  const passedOn = previous?.passedOn ?? (grade >= PASS_GRADE ? today : null);
  if (previous !== undefined && previous.lastDay === today && grade >= REMEMBERED_GRADE) {
    return grade >= previous.lastGrade ? { ...previous, passedOn } : { ...previous, lastGrade: grade, passedOn };
  }
  if (grade < REMEMBERED_GRADE) return { reviews: 0, intervalDays: FIRST_INTERVAL, due: addDays(today, FIRST_INTERVAL), lastGrade: grade, lastDay: today, passedOn };
  const reviews = (previous?.reviews ?? 0) + 1;
  const intervalDays = reviews === 1 ? FIRST_INTERVAL : reviews === 2 ? SECOND_INTERVAL : Math.round((previous?.intervalDays ?? SECOND_INTERVAL) * (GROWTH[grade] ?? 2));
  return { reviews, intervalDays, due: addDays(today, intervalDays), lastGrade: grade, lastDay: today, passedOn };
}

// The memory of every ayah after one recitation with the words hidden
export function withGrades(memory: Readonly<Record<string, AyahMemory>>, surah: number, grades: Map<number, number>, today: string): Record<string, AyahMemory> {
  const next = { ...memory };
  for (const [ayah, grade] of grades) next[`${surah}:${ayah}`] = nextMemory(memory[`${surah}:${ayah}`], grade, today);
  return next;
}

// How well an ayah is held: New until passed, then by how far away its next review is
export function masteryOf(memory: AyahMemory | undefined): Mastery {
  if (memory === undefined || memory.passedOn === null) return 'new';
  if (memory.intervalDays >= MASTERED_DAYS) return 'mastered';
  return memory.intervalDays >= STRONG_DAYS ? 'strong' : 'learning';
}

// Every ayah of a goal in the order it is learned
export function goalOrder(goal: MemoriseGoal, shape: QuranShape): AyahRef[] {
  const surahs = goal === 'juzAmma' ? JUZ_AMMA : goal === 'sunnah' ? SUNNAH_SURAHS : [...JUZ_AMMA, ...REST_OF_QURAN];
  return surahs.flatMap((surah) => Array.from({ length: shape.ayahCountOf(surah) }, (_unused, index) => ({ surah, ayah: index + 1 })));
}

// The goal so far: its ayahs, how many are memorised (passed), strong or mastered, and the days left at the pace
export function goalProgress(goal: MemoriseGoal, pace: DailyPace, memory: Readonly<Record<string, AyahMemory>>, shape: QuranShape): { total: number; memorised: number; strong: number; mastered: number; daysLeft: number } {
  const order = goalOrder(goal, shape);
  const masteries = order.map((ref) => masteryOf(memory[keyOf(ref)]));
  const memorised = masteries.filter((mastery) => mastery !== 'new').length;
  const daysLeft = Math.ceil((order.length - memorised) / AYAHS_PER_DAY[pace]);
  return { total: order.length, memorised, strong: masteries.filter((mastery) => mastery === 'strong').length, mastered: masteries.filter((mastery) => mastery === 'mastered').length, daysLeft };
}

type PlanInput = { goal: MemoriseGoal; pace: DailyPace; revision: RevisionStyle; memory: Readonly<Record<string, AyahMemory>>; doneToday: readonly DoneRecitation[]; today: string; shape: QuranShape };

// Today's plan: the sabaq (the goal's next lesson, or today's if passed today), the sabqi and the manzil, each with
// whether it is done today
export function todayPlan(input: PlanInput): TodayPlan {
  const lesson = sabaqLesson(input);
  const taken = new Set(lesson.map(keyOf));
  const sabqiAyahs = memorisedAyahs(input).filter((ref) => !taken.has(keyOf(ref)) && isRecent(input.memory[keyOf(ref)], input.today));
  sabqiAyahs.forEach((ref) => taken.add(keyOf(ref)));
  const manzilAyahs = revisionAyahs(input).filter((ref) => !taken.has(keyOf(ref)));
  const first = lesson[0];
  const last = lesson[lesson.length - 1];
  const sabaq = first === undefined || last === undefined ? null : { kind: 'sabaq' as const, surah: first.surah, fromAyah: first.ayah, toAyah: last.ayah, done: lesson.every((ref) => input.memory[keyOf(ref)]?.passedOn != null) };
  return { sabaq, sabqi: partsOf('sabqi', sabqiAyahs, input.doneToday), manzil: partsOf('manzil', manzilAyahs, input.doneToday) };
}

// The first part of today's plan not done yet, for Start today's plan and Next in today's plan
export function nextPart(plan: TodayPlan): PlanPart | null {
  const parts = [...(plan.sabaq === null ? [] : [plan.sabaq]), ...plan.sabqi, ...plan.manzil];
  return parts.find((part) => !part.done) ?? null;
}

// The new lesson: from the goal's first ayah not passed before today, as many ayahs as the pace gives, within its surah
function sabaqLesson(input: PlanInput): AyahRef[] {
  const order = goalOrder(input.goal, input.shape);
  const start = order.findIndex((ref) => {
    const passedOn = input.memory[keyOf(ref)]?.passedOn ?? null;
    return passedOn === null || passedOn === input.today;
  });
  if (start < 0) return [];
  const sameSurah = order.slice(start).filter((ref, index, all) => ref.surah === all[0]?.surah && (index === 0 || ref.ayah === (all[index - 1]?.ayah ?? 0) + 1));
  return lessonOfPace(sameSurah, input.pace, input.shape);
}

// The ayahs a lesson takes at a pace: a number of ayahs, or the ayahs on half a page, a page or two pages
function lessonOfPace(ayahs: AyahRef[], pace: DailyPace, shape: QuranShape): AyahRef[] {
  if (pace === 'ayahs3') return ayahs.slice(0, 3);
  if (pace === 'ayahs5') return ayahs.slice(0, 5);
  const first = ayahs[0];
  if (first === undefined) return [];
  const firstPage = shape.pageOf(first.surah, first.ayah);
  const lastPage = pace === 'twoPages' ? firstPage + 1 : firstPage;
  const onPages = ayahs.filter((ref) => shape.pageOf(ref.surah, ref.ayah) <= lastPage);
  return pace === 'halfPage' ? onPages.slice(0, Math.max(1, Math.ceil(onPages.length / 2))) : onPages;
}

// The ayahs passed so far, in the goal's order first, then any others memorised outside it
function memorisedAyahs(input: PlanInput): AyahRef[] {
  const inGoal = goalOrder(input.goal, input.shape).filter((ref) => masteryOf(input.memory[keyOf(ref)]) !== 'new');
  const goalKeys = new Set(inGoal.map(keyOf));
  const others = Object.keys(input.memory).filter((key) => !goalKeys.has(key) && masteryOf(input.memory[key]) !== 'new').map(refOfKey).sort(byPlace);
  return [...inGoal, ...others];
}

// True for an ayah first passed in the last week (before today) that is still Learning
function isRecent(memory: AyahMemory | undefined, today: string): boolean {
  if (memory === undefined || memory.passedOn === null || memory.passedOn === today) return false;
  return dayNumber(today) - dayNumber(memory.passedOn) <= SABQI_DAYS && masteryOf(memory) === 'learning';
}

// The manzil's ayahs today by the revision style: those due (smart), the day's manzil of the week, or one juz in turn
function revisionAyahs(input: PlanInput): AyahRef[] {
  const memorised = memorisedAyahs(input);
  if (input.revision === 'smart') return memorised.filter((ref) => (input.memory[keyOf(ref)]?.due ?? input.today) <= input.today).slice(0, MANZIL_AYAHS);
  if (input.revision === 'sevenDays') {
    const index = dayNumber(input.today) % MANZIL_STARTS.length;
    const from = MANZIL_STARTS[index] ?? 1;
    const to = (MANZIL_STARTS[index + 1] ?? 115) - 1;
    return memorised.filter((ref) => ref.surah >= from && ref.surah <= to);
  }
  const juzs = [...new Set(memorised.map((ref) => input.shape.juzOf(ref.surah, ref.ayah)))].sort((left, right) => left - right);
  const juz = juzs[dayNumber(input.today) % Math.max(1, juzs.length)];
  return memorised.filter((ref) => input.shape.juzOf(ref.surah, ref.ayah) === juz);
}

// Ayahs in plan parts: each run of ayahs in a row within a surah is one part, at most MAX_PARTS, each done when a
// recitation today with the words hidden covered it and was finished
function partsOf(kind: 'sabqi' | 'manzil', ayahs: AyahRef[], doneToday: readonly DoneRecitation[]): PlanPart[] {
  const parts: PlanPart[] = [];
  for (const ref of ayahs) {
    const last = parts[parts.length - 1];
    if (last !== undefined && last.surah === ref.surah && last.toAyah + 1 === ref.ayah) last.toAyah = ref.ayah;
    else parts.push({ kind, surah: ref.surah, fromAyah: ref.ayah, toAyah: ref.ayah, done: false });
  }
  return parts.slice(0, MAX_PARTS).map((part) => ({ ...part, done: doneToday.some((recitation) => covers(recitation, part)) }));
}

// True when a finished recitation with the words hidden covered every ayah of a part
function covers(recitation: DoneRecitation, part: PlanPart): boolean {
  return recitation.wordsHidden && !recitation.endedEarly && recitation.surah === part.surah && recitation.fromAyah <= part.fromAyah && recitation.toAyah >= part.toAyah;
}

// The finish date's distance at a pace, for the goal sheet: days to memorise the ayahs not memorised yet
export function daysAtPace(remainingAyahs: number, pace: DailyPace): number {
  return Math.ceil(remainingAyahs / AYAHS_PER_DAY[pace]);
}

// The share of the words reached in a recitation with the words hidden that were said with no help and no mark
export function fluencyOf(words: Readonly<Record<string, WordLook>>): number | null {
  const reached = Object.entries(words).filter(([key, look]) => isSurahWord(key) && look.mark !== 'hidden').map(([, look]) => look);
  if (reached.length === 0) return null;
  const clean = reached.filter((look) => look.mark === 'revealed' && !look.peeked && look.verdict !== 'red' && look.verdict !== 'amber');
  return clean.length / reached.length;
}

// An ayah's key in the memory ("78:5")
export function keyOf(ref: AyahRef): string {
  return `${ref.surah}:${ref.ayah}`;
}

// An ayah from its key
function refOfKey(key: string): AyahRef {
  const [surah = 0, ayah = 0] = key.split(':').map(Number);
  return { surah, ayah };
}

// Ayahs in the Mushaf's order
function byPlace(left: AyahRef, right: AyahRef): number {
  return left.surah - right.surah || left.ayah - right.ayah;
}

// True for a word of a surah itself, not the Bismillah or the isti'adha
function isSurahWord(key: string): boolean {
  const [surah, ayah] = key.split(':').map(Number);
  return (surah ?? 0) > 0 && (ayah ?? 0) > 0;
}

// A calendar day as a count of days, so days can be compared and stepped ("2026-11-29")
function dayNumber(day: string): number {
  const [year = 2000, month = 1, date = 1] = day.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, date) / 86_400_000);
}

// The calendar day some days after another
function addDays(day: string, days: number): string {
  const date = new Date((dayNumber(day) + days) * 86_400_000);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}
