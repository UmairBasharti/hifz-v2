// Today's plan on the phone (docs/TUTOR_PROPOSAL.md §3): the Tutor's plan from the saved memory, the learner's goal and
// today's recitations, for Home, Progress, the results after a recitation and the daily reminder
import { juzsOfPage, surahInfo } from '../data/quran';
import { appSearchData } from '../data/search-data';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import type { RecitationSettings } from '../recitation/settings-schema';
import { localDay } from './progress-model';
import type { Progress } from './progress-model';
import { ayahGrades, todayPlan, withGrades } from './tutor';
import type { PlanPart, QuranShape, TodayPlan } from './tutor';

// A recitation just finished and not saved yet (it is saved when its screen closes), so the results can count it
export type JustRecited = { surah: number; fromAyah: number; toAyah: number; wordsHidden: boolean; endedEarly: boolean; words: Parameters<typeof ayahGrades>[0] };

let madaniPages: Map<string, number> | null = null;

// The Quran's shape for the Tutor: each surah's ayahs, and each ayah's Madani page and juz (from the built-in index)
export function tutorShape(): QuranShape {
  return {
    ayahCountOf: (surah) => surahInfo(surah)?.ayahCount ?? 0,
    pageOf: (surah, ayah) => pageMap().get(`${surah}:${ayah}`) ?? 1,
    juzOf: (surah, ayah) => juzsOfPage(pageMap().get(`${surah}:${ayah}`) ?? 1)[0] ?? 1,
  };
}

// Each ayah's Madani page, read once from the built-in index
function pageMap(): Map<string, number> {
  if (madaniPages === null) madaniPages = new Map(appSearchData('madani').rows().map((row) => [`${row[0]}:${row[1]}`, row[2]]));
  return madaniPages;
}

// Today's plan, counting a recitation just finished when there is one
export function planFor(progress: Progress, settings: RecitationSettings, justRecited: JustRecited | null = null): TodayPlan {
  const today = localDay(Date.now());
  const doneToday = progress.sessions.filter((session) => session.day === today).map((session) => ({ surah: session.surah, fromAyah: session.fromAyah, toAyah: session.toAyah, wordsHidden: session.wordsHidden, endedEarly: session.endedEarly }));
  let memory = progress.memory;
  if (justRecited !== null) {
    doneToday.push(justRecited);
    if (justRecited.wordsHidden) memory = withGrades(memory, justRecited.surah, ayahGrades(justRecited.words, justRecited.surah, justRecited.fromAyah, justRecited.toAyah), today);
  }
  return todayPlan({ goal: settings.tutorGoal, pace: settings.tutorPace, revision: settings.tutorRevision, memory, doneToday, today, shape: tutorShape() });
}

// The words for each kind of part: in plain words, the word huffaz use, and what it is in a few words
export const PART_WORDS: Record<PlanPart['kind'], { plain: PlainKey; term: PlainKey; note: PlainKey }> = {
  sabaq: { plain: 'progress.sabaqPlain', term: 'progress.sabaq', note: 'progress.sabaqNote' },
  sabqi: { plain: 'progress.sabqiPlain', term: 'progress.sabqi', note: 'progress.sabqiNote' },
  manzil: { plain: 'progress.manzilPlain', term: 'progress.manzil', note: 'progress.manzilNote' },
};

// The plan's parts in the order they are recited: the sabaq, then the sabqi, then the manzil
export function planParts(plan: TodayPlan): PlanPart[] {
  return [...(plan.sabaq === null ? [] : [plan.sabaq]), ...plan.sabqi, ...plan.manzil];
}

// The recitation of a part of the plan, with the words hidden. A Start button starts the microphone at once (one tap);
// the daily reminder only opens the part, ready to recite
export function partLink(part: PlanPart, { startNow = true }: { startNow?: boolean } = {}): string {
  const link = `/recite/${part.surah}?from=${part.fromAyah}&to=${part.toAyah}&hidden=1`;
  return startNow ? `${link}&start=1` : link;
}

// A part in a few words: "Al-Mulk 1–5" or "An-Nas 3"
export function partPlace(part: PlanPart): string {
  const name = surahInfo(part.surah)?.nameSimple ?? String(part.surah);
  return part.fromAyah === part.toAyah ? t('tutor.placeOne', { surah: name, ayah: part.fromAyah }) : t('tutor.placeMany', { surah: name, from: part.fromAyah, to: part.toAyah });
}
