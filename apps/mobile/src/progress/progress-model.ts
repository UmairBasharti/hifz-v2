// The learner's progress, kept on the phone (MASTER_PLAN Stage 3 step 7; screens in Stage 4: Home's streak and revision
// card 4.2, bookmarks 4.4, Progress 4.9): every recitation session with its marks, each word's mark history for the
// heatmap and revision, the days practised for streaks, and bookmarks. Never any audio (AGENTS.md rule 9). The saved form
// has a version, and an older one is upgraded when it is read. Accounts (Stage 6) will upload it as it is: every record
// has an id. Pure, so the tests can run it; store.ts keeps it in a file
import type { Strictness } from '@hifzai/engine';
import type { WordView } from '../recitation/controller';
import type { MushafStyle } from '../recitation/settings-schema.ts';
import { ayahGrades, withGrades } from './tutor.ts';
import type { AyahMemory } from './tutor.ts';

export const PROGRESS_VERSION = 2;
// Sessions kept in full; older ones are dropped, but their words' history and their days stay (a year of three
// sessions a day is about 1,000)
export const MAX_SESSIONS = 1000;

// The marks a session ended with, counted as the summary counts them
export type SessionMarks = { red: number; amber: number; unclear: number; hinted: number };

// One recitation session, finished or left part-way
export type SessionRecord = {
  id: string;
  // When reciting started and when the session ended, by the phone's clock (ms since 1970)
  startedAt: number;
  endedAt: number;
  // The learner's own calendar day when it ended ("2026-11-28"), which streaks count
  day: string;
  surah: number;
  fromAyah: number;
  toAyah: number;
  // Words hidden (memorising) or shown (reading along) at the end
  wordsHidden: boolean;
  strictness: Strictness;
  mushaf: MushafStyle;
  // Words in the range, and how many of them were heard
  wordCount: number;
  recited: number;
  marks: SessionMarks;
  // The words marked red or amber, by key (s:a:w)
  mistakes: { key: string; verdict: 'red' | 'amber' }[];
  endedEarly: boolean;
};

// How often a word was marked, over every session ever recorded
export type WordHistory = { red: number; amber: number; lastMarkedAt: number };

// A saved ayah ("2:255"); an ayah is the same in both Mushafs, so a bookmark follows the Mushaf chosen
export type Bookmark = { id: string; ayah: string; createdAt: number };

export type Progress = {
  version: number;
  // Oldest first
  sessions: SessionRecord[];
  words: Record<string, WordHistory>;
  // Every day with a session, in order, each once
  days: string[];
  // Newest first
  bookmarks: Bookmark[];
  // The Tutor's memory of every ayah recited with the words hidden, by key ("78:5"), since version 2
  memory: Record<string, AyahMemory>;
};

// What a finished session's screen knows, for its record
export type SessionInput = {
  id: string;
  startedAt: number;
  endedAt: number;
  surah: number;
  fromAyah: number;
  toAyah: number;
  wordsHidden: boolean;
  strictness: Strictness;
  mushaf: MushafStyle;
  // Every word's look at the end, by key (with the Bismillah and the isti'ādha, which are not counted)
  words: Record<string, Pick<WordView, 'mark' | 'verdict' | 'peeked'>>;
  // Words added after a word, by that word's key
  addedAfter: Record<string, number>;
  endedEarly: boolean;
};

// One upgrade per older version, turning that version's saved form into the next one's (none yet)
const UPGRADES: Record<number, (saved: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 2 adds the Tutor's memory of every ayah, empty at first
  1: (saved) => ({ ...saved, memory: {} }),
};

// Progress with nothing in it yet
export function emptyProgress(): Progress {
  return { version: PROGRESS_VERSION, sessions: [], words: {}, days: [], bookmarks: [], memory: {} };
}

// Reads a saved copy, upgrading an older version; null when it cannot be read (the store then keeps the file aside
// instead of overwriting it)
export function readProgress(saved: unknown): Progress | null {
  if (!isRecord(saved) || typeof saved['version'] !== 'number' || saved['version'] > PROGRESS_VERSION) return null;
  let current: Record<string, unknown> = saved;
  for (let version = saved['version']; version < PROGRESS_VERSION; version++) {
    const upgrade = UPGRADES[version];
    if (upgrade !== undefined) current = upgrade(current);
  }
  const lists = [current['sessions'], current['days'], current['bookmarks']];
  if (!lists.every(Array.isArray) || !isRecord(current['words']) || !isRecord(current['memory'])) return null;
  return { ...(current as Progress), version: PROGRESS_VERSION };
}

// A session's record, counted as its summary counts it: red for a skipped, different or red word and for each added
// word; amber and unclear by verdict; hinted for a word shown by the hint or peeked at
export function sessionRecord(input: SessionInput): SessionRecord {
  const words = Object.entries(input.words).filter(([key]) => isSurahWord(key));
  const added = Object.values(input.addedAfter).reduce((sum, count) => sum + count, 0);
  const mistakes = words.flatMap(([key, word]) => mistakeOf(key, word));
  const marks = {
    red: mistakes.filter((mistake) => mistake.verdict === 'red').length + added,
    amber: mistakes.filter((mistake) => mistake.verdict === 'amber').length,
    unclear: words.filter(([, word]) => word.verdict === 'unclear').length,
    hinted: words.filter(([, word]) => word.mark === 'hinted' || word.peeked).length,
  };
  const recited = words.filter(([, word]) => word.mark === 'revealed' || word.mark === 'wrong').length;
  return {
    id: input.id,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    day: localDay(input.endedAt),
    surah: input.surah,
    fromAyah: input.fromAyah,
    toAyah: input.toAyah,
    wordsHidden: input.wordsHidden,
    strictness: input.strictness,
    mushaf: input.mushaf,
    wordCount: words.length,
    recited,
    marks,
    mistakes,
    endedEarly: input.endedEarly,
  };
}

// A word's mark for the history: red for a skipped, different or red word, amber for an amber one, none otherwise
function mistakeOf(key: string, word: Pick<WordView, 'mark' | 'verdict'>): SessionRecord['mistakes'] {
  if (word.mark === 'skipped' || word.mark === 'wrong' || word.verdict === 'red') return [{ key, verdict: 'red' }];
  return word.verdict === 'amber' ? [{ key, verdict: 'amber' }] : [];
}

// True for a word of the surah itself ("2:255:3"), not the Bismillah ("2:0:1") or the isti'ādha ("0:0:1")
function isSurahWord(key: string): boolean {
  const [surah, ayah] = key.split(':').map(Number);
  return (surah ?? 0) > 0 && (ayah ?? 0) > 0;
}

// The progress with one more session: its marked words added to their history, its day to the days practised, and the
// oldest sessions dropped past MAX_SESSIONS
export function withSession(progress: Progress, session: SessionRecord): Progress {
  const words = { ...progress.words };
  for (const mistake of session.mistakes) words[mistake.key] = withMark(words[mistake.key], mistake.verdict, session.endedAt);
  const days = progress.days.includes(session.day) ? progress.days : [...progress.days, session.day].sort();
  return { ...progress, sessions: [...progress.sessions, session].slice(-MAX_SESSIONS), words, days };
}

// The progress with the Tutor's memory graded by a session with the words hidden (reading along grades nothing: the words
// were in front of the learner)
export function withSessionMemory(progress: Progress, input: SessionInput): Progress {
  if (!input.wordsHidden) return progress;
  const grades = ayahGrades(input.words, input.surah, input.fromAyah, input.toAyah);
  return { ...progress, memory: withGrades(progress.memory, input.surah, grades, localDay(input.endedAt)) };
}

// A word's history with one more mark
function withMark(history: WordHistory | undefined, verdict: 'red' | 'amber', at: number): WordHistory {
  const current = history ?? { red: 0, amber: 0, lastMarkedAt: 0 };
  return { red: current.red + (verdict === 'red' ? 1 : 0), amber: current.amber + (verdict === 'amber' ? 1 : 0), lastMarkedAt: at };
}

// The days in a row with a session, up to today; a streak still counts when the last session was yesterday, so it is
// never shown broken before the day is over
export function currentStreak(days: readonly string[], today: string): number {
  const practised = new Set(days);
  let day = practised.has(today) ? today : previousDay(today);
  let streak = 0;
  while (practised.has(day)) {
    streak++;
    day = previousDay(day);
  }
  return streak;
}

// The most days in a row ever practised
export function longestStreak(days: readonly string[]): number {
  let longest = 0;
  let run = 0;
  days.forEach((day, index) => {
    run = index > 0 && previousDay(day) === days[index - 1] ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return longest;
}

// Ayahs to practise again: the red-marked ayahs of one surah, from the first to the last, with how many red words they
// had and whether the words were hidden then (so the practice is the same kind)
export type PractiseAgain = { surah: number; from: number; to: number; redWords: number; wordsHidden: boolean };

// Home's "Practise again" card (step 4.2, until the full revision plan of step 4.9): the newest session with red words
// in ayahs that no later finished session recited without red. A session left part-way clears nothing, since it is not
// known how far it got. Null when there is nothing to practise again
export function practiseAgain(sessions: readonly SessionRecord[]): PractiseAgain | null {
  const cleared = new Map<number, Set<number>>();
  for (let index = sessions.length - 1; index >= 0; index--) {
    const session = sessions[index];
    if (session === undefined) continue;
    const clearedHere = cleared.get(session.surah) ?? new Set<number>();
    const redAyahs = redWordsByAyah(session);
    const due = [...redAyahs.keys()].filter((ayah) => !clearedHere.has(ayah)).sort((first, second) => first - second);
    if (due.length > 0) return { surah: session.surah, from: due[0] ?? 1, to: due[due.length - 1] ?? 1, redWords: due.reduce((sum, ayah) => sum + (redAyahs.get(ayah) ?? 0), 0), wordsHidden: session.wordsHidden };
    if (!session.endedEarly) cleared.set(session.surah, withCleanAyahs(clearedHere, session, redAyahs));
  }
  return null;
}

// How many red words each ayah of a session had
function redWordsByAyah(session: SessionRecord): Map<number, number> {
  const counts = new Map<number, number>();
  for (const mistake of session.mistakes) {
    if (mistake.verdict !== 'red') continue;
    const ayah = Number(mistake.key.split(':')[1]);
    counts.set(ayah, (counts.get(ayah) ?? 0) + 1);
  }
  return counts;
}

// The ayahs already cleared, with those a finished session recited without red added
function withCleanAyahs(cleared: Set<number>, session: SessionRecord, redAyahs: Map<number, number>): Set<number> {
  const next = new Set(cleared);
  for (let ayah = session.fromAyah; ayah <= session.toAyah; ayah++) {
    if (!redAyahs.has(ayah)) next.add(ayah);
  }
  return next;
}

// The surahs recited at least once from their first ayah to their last in one finished session (Home's tick)
export function wholeSurahsRecited(sessions: readonly SessionRecord[], ayahCountOf: (surah: number) => number): Set<number> {
  const recited = new Set<number>();
  for (const session of sessions) {
    if (!session.endedEarly && session.fromAyah === 1 && session.toAyah === ayahCountOf(session.surah)) recited.add(session.surah);
  }
  return recited;
}

// A part memorised: a surah's ayahs recited with the words hidden, when that was first done and when last
export type RevisionPart = { surah: number; fromAyah: number; toAyah: number; firstAt: number; lastAt: number };

// Today's revision as hifz is taught (E2): sabaq, the next new part; sabqi, the parts memorised in the last week, not
// yet revised today; manzil, one older part, the one that has waited longest
export type RevisionPlan = { sabaq: { surah: number; fromAyah: number } | null; sabqi: RevisionPart[]; manzil: RevisionPart | null };

// A part memorised this many days ago or less is sabqi; older is manzil
const SABQI_DAYS = 7;
const MAX_SABQI = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// Today's revision from the sessions recited with the words hidden. Sabaq carries on after the newest one (from the
// next ayah, or the next surah after a surah's last ayah; a session left part-way is taken again from its start)
export function revisionPlan(sessions: readonly SessionRecord[], now: number, ayahCountOf: (surah: number) => number): RevisionPlan {
  const hidden = sessions.filter((session) => session.wordsHidden);
  const today = localDay(now);
  const parts = memorisedParts(hidden);
  const notToday = parts.filter((part) => localDay(part.lastAt) !== today);
  const sabqi = notToday.filter((part) => now - part.firstAt <= SABQI_DAYS * DAY_MS).sort((first, second) => second.firstAt - first.firstAt).slice(0, MAX_SABQI);
  const older = notToday.filter((part) => now - part.firstAt > SABQI_DAYS * DAY_MS).sort((first, second) => first.lastAt - second.lastAt);
  return { sabaq: sabaqAfter(hidden[hidden.length - 1], ayahCountOf), sabqi, manzil: older[0] ?? null };
}

// Each surah and ayahs recited with the words hidden, once, with when it was first and last recited
function memorisedParts(hidden: readonly SessionRecord[]): RevisionPart[] {
  const parts = new Map<string, RevisionPart>();
  for (const session of hidden) {
    const key = `${session.surah}:${session.fromAyah}-${session.toAyah}`;
    const known = parts.get(key);
    parts.set(key, { surah: session.surah, fromAyah: session.fromAyah, toAyah: session.toAyah, firstAt: Math.min(known?.firstAt ?? session.endedAt, session.endedAt), lastAt: Math.max(known?.lastAt ?? 0, session.endedAt) });
  }
  return [...parts.values()];
}

// Where the next new part starts after a session: its next ayah, the next surah after a surah's end, or its own start
// when it was left part-way; null before the first session or after the Quran's end
function sabaqAfter(last: SessionRecord | undefined, ayahCountOf: (surah: number) => number): { surah: number; fromAyah: number } | null {
  if (last === undefined) return null;
  if (last.endedEarly) return { surah: last.surah, fromAyah: last.fromAyah };
  if (last.toAyah < ayahCountOf(last.surah)) return { surah: last.surah, fromAyah: last.toAyah + 1 };
  return last.surah < 114 ? { surah: last.surah + 1, fromAyah: 1 } : null;
}

// How each surah went the last time it was recited: clean (no red), or with possible slips; a surah never recited is
// left out (the Progress map)
export function surahStatuses(sessions: readonly SessionRecord[]): Map<number, 'clean' | 'slips'> {
  const statuses = new Map<number, 'clean' | 'slips'>();
  for (const session of sessions) statuses.set(session.surah, session.marks.red === 0 ? 'clean' : 'slips');
  return statuses;
}

// Minutes spent reciting on a calendar day
export function minutesOn(sessions: readonly SessionRecord[], day: string): number {
  const milliseconds = sessions.filter((session) => session.day === day).reduce((total, session) => total + Math.max(0, session.endedAt - session.startedAt), 0);
  return Math.round(milliseconds / 60000);
}

// The words marked red most often (most first, then most recent), up to `limit`
export function wordsToPractise(words: Readonly<Record<string, WordHistory>>, limit: number): { key: string; red: number }[] {
  return Object.entries(words)
    .filter(([, history]) => history.red > 0)
    .sort(([, first], [, second]) => second.red - first.red || second.lastMarkedAt - first.lastMarkedAt)
    .slice(0, limit)
    .map(([key, history]) => ({ key, red: history.red }));
}

// The last `count` calendar days up to today, oldest first, each with whether it was practised (the Progress calendar)
export function recentDays(days: readonly string[], today: string, count: number): { day: string; practised: boolean }[] {
  const practised = new Set(days);
  const result: { day: string; practised: boolean }[] = [];
  let day = today;
  for (let index = 0; index < count; index++) {
    result.unshift({ day, practised: practised.has(day) });
    day = previousDay(day);
  }
  return result;
}

// The progress with an ayah bookmarked (once: bookmarking it again changes nothing)
export function withBookmark(progress: Progress, ayah: string, now: number, id: string): Progress {
  if (progress.bookmarks.some((bookmark) => bookmark.ayah === ayah)) return progress;
  return { ...progress, bookmarks: [{ id, ayah, createdAt: now }, ...progress.bookmarks] };
}

// The progress without one bookmark
export function withoutBookmark(progress: Progress, id: string): Progress {
  return { ...progress, bookmarks: progress.bookmarks.filter((bookmark) => bookmark.id !== id) };
}

// The learner's calendar day of a moment, in the phone's own time zone ("2026-11-28")
export function localDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

// The calendar day before a day ("2026-03-01" → "2026-02-28"), worked out at noon so a clock change cannot skip a day
function previousDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return localDay(new Date(year ?? 1970, (month ?? 1) - 1, (date ?? 1) - 1, 12).getTime());
}

// 7 → "07"
function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

// True for a plain object
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
