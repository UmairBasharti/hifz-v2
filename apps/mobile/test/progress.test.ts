// The progress store's rules (Stage 3 step 7): a session's record counted as its summary counts it, each word's mark
// history, the days practised and streaks, bookmarks, and reading a saved copy back
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentStreak, emptyProgress, localDay, longestStreak, MAX_SESSIONS, minutesOn, practiseAgain, readProgress, recentDays, revisionPlan, sessionRecord, surahStatuses, wholeSurahsRecited, withBookmark, withoutBookmark, wordsToPractise, withSession } from '../src/progress/progress-model.ts';
import type { SessionInput } from '../src/progress/progress-model.ts';

const NOON = new Date(2026, 10, 28, 12).getTime();

// A session over Al-Ikhlas with some marks
function ikhlas(overrides: Partial<SessionInput> = {}): SessionInput {
  return {
    id: 'a',
    startedAt: NOON - 60_000,
    endedAt: NOON,
    surah: 112,
    fromAyah: 1,
    toAyah: 4,
    wordsHidden: true,
    strictness: 'standard',
    mushaf: 'madani',
    words: {
      '112:0:1': { mark: 'revealed', verdict: 'clean', peeked: false },
      '112:1:1': { mark: 'revealed', verdict: 'clean', peeked: false },
      '112:1:2': { mark: 'revealed', verdict: 'red', peeked: false },
      '112:1:3': { mark: 'revealed', verdict: 'amber', peeked: false },
      '112:1:4': { mark: 'skipped', verdict: null, peeked: false },
      '112:2:1': { mark: 'hinted', verdict: null, peeked: false },
      '112:2:2': { mark: 'revealed', verdict: 'unclear', peeked: true },
      '112:3:1': { mark: 'hidden', verdict: null, peeked: false },
    },
    addedAfter: { '112:1:1': 1 },
    endedEarly: true,
    ...overrides,
  };
}

test('a session is counted as its summary counts it, without the Bismillah', () => {
  const record = sessionRecord(ikhlas());
  assert.equal(record.day, '2026-11-28');
  assert.equal(record.wordCount, 7);
  assert.equal(record.recited, 4);
  assert.deepEqual(record.marks, { red: 3, amber: 1, unclear: 1, hinted: 2 });
  assert.deepEqual(record.mistakes, [{ key: '112:1:2', verdict: 'red' }, { key: '112:1:3', verdict: 'amber' }, { key: '112:1:4', verdict: 'red' }]);
});

test('each session adds to its words\' history and to the days practised, once per day', () => {
  let progress = withSession(emptyProgress(), sessionRecord(ikhlas()));
  progress = withSession(progress, sessionRecord(ikhlas({ id: 'b', endedAt: NOON + 1000 })));
  assert.equal(progress.sessions.length, 2);
  assert.deepEqual(progress.days, ['2026-11-28']);
  assert.deepEqual(progress.words['112:1:2'], { red: 2, amber: 0, lastMarkedAt: NOON + 1000 });
  assert.equal(progress.words['112:1:1'], undefined);
});

test('old sessions are dropped past the limit, but their words and days stay', () => {
  let progress = withSession(emptyProgress(), sessionRecord(ikhlas({ endedAt: NOON - 400 * 86_400_000 })));
  for (let index = 0; index < MAX_SESSIONS; index++) progress = withSession(progress, sessionRecord(ikhlas({ id: `s${index}`, words: {}, addedAfter: {} })));
  assert.equal(progress.sessions.length, MAX_SESSIONS);
  assert.equal(progress.words['112:1:2']?.red, 1);
  assert.equal(progress.days.length, 2);
});

test('a streak counts the days in a row up to today, and is not broken before today is over', () => {
  const days = ['2026-11-20', '2026-11-25', '2026-11-26', '2026-11-27'];
  assert.equal(currentStreak(days, '2026-11-27'), 3);
  assert.equal(currentStreak(days, '2026-11-28'), 3);
  assert.equal(currentStreak(days, '2026-11-29'), 0);
  assert.equal(currentStreak(['2026-02-28', '2026-03-01'], '2026-03-01'), 2);
  assert.equal(longestStreak(days), 3);
  assert.equal(longestStreak([]), 0);
});

test('an ayah is bookmarked once, and a bookmark can be removed', () => {
  let progress = withBookmark(emptyProgress(), '2:255', NOON, 'x');
  progress = withBookmark(progress, '2:255', NOON + 1, 'y');
  assert.deepEqual(progress.bookmarks, [{ id: 'x', ayah: '2:255', createdAt: NOON }]);
  assert.deepEqual(withoutBookmark(progress, 'x').bookmarks, []);
});

test('a saved copy is read back; one from a newer app or not progress at all is refused', () => {
  const saved = JSON.parse(JSON.stringify(withSession(emptyProgress(), sessionRecord(ikhlas()))));
  assert.equal(readProgress(saved)?.sessions.length, 1);
  assert.equal(readProgress({ ...saved, version: 99 }), null);
  assert.equal(readProgress({ version: 1, sessions: 'none' }), null);
  assert.equal(readProgress(null), null);
});

test('a day is the phone\'s own calendar day', () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59).getTime()), '2026-01-05');
});

// A finished session over Al-Ikhlas with no marks at all
function cleanIkhlas(id: string, endedAt: number): SessionInput {
  return ikhlas({ id, endedAt, endedEarly: false, words: { '112:1:1': { mark: 'revealed', verdict: 'clean', peeked: false } }, addedAfter: {} });
}

test('practise again: the red ayahs of the newest session with red, until a finished session recites them clean', () => {
  const marked = sessionRecord(ikhlas());
  assert.deepEqual(practiseAgain([marked]), { surah: 112, from: 1, to: 1, redWords: 2, wordsHidden: true });
  const partWay = sessionRecord(ikhlas({ id: 'b', endedAt: NOON + 1000, words: {}, addedAfter: {} }));
  assert.notEqual(practiseAgain([marked, partWay]), null, 'a session left part-way clears nothing');
  assert.equal(practiseAgain([marked, sessionRecord(cleanIkhlas('c', NOON + 2000))]), null);
  assert.equal(practiseAgain([]), null);
});

test('a surah counts as recited only when one finished session went from its first ayah to its last', () => {
  const ayahCountOf = (surah: number) => (surah === 112 ? 4 : 7);
  assert.deepEqual([...wholeSurahsRecited([sessionRecord(ikhlas())], ayahCountOf)], []);
  assert.deepEqual([...wholeSurahsRecited([sessionRecord(cleanIkhlas('c', NOON))], ayahCountOf)], [112]);
  assert.deepEqual([...wholeSurahsRecited([sessionRecord(cleanIkhlas('d', NOON)), sessionRecord({ ...cleanIkhlas('e', NOON), fromAyah: 2 })], ayahCountOf)], [112]);
});

// A finished session with the words hidden over some ayahs of a surah, ending at a given time
function memorised(surah: number, fromAyah: number, toAyah: number, endedAt: number, endedEarly = false): SessionInput {
  return { ...cleanIkhlas(`m${surah}-${fromAyah}-${endedAt}`, endedAt), surah, fromAyah, toAyah, wordsHidden: true, endedEarly };
}

const DAY = 24 * 60 * 60 * 1000;
const COUNTS: Record<number, number> = { 67: 30, 78: 40, 112: 4 };
const countOf = (surah: number) => COUNTS[surah] ?? 7;

test('revision: sabaq carries on after the newest memorised part, sabqi is the last week, manzil the oldest waiting', () => {
  const sessions = [memorised(78, 1, 10, NOON - 20 * DAY), memorised(67, 1, 5, NOON - 3 * DAY), memorised(67, 6, 10, NOON - DAY)].map(sessionRecord);
  const plan = revisionPlan(sessions, NOON, countOf);
  assert.deepEqual(plan.sabaq, { surah: 67, fromAyah: 11 });
  assert.deepEqual(plan.sabqi.map((part) => `${part.surah}:${part.fromAyah}`), ['67:6', '67:1']);
  assert.equal(plan.manzil?.surah, 78);
});

test('revision: a part revised today waits until tomorrow; a surah finished moves sabaq to the next surah', () => {
  const sessions = [memorised(112, 1, 4, NOON - 2 * DAY), memorised(112, 1, 4, NOON - 60_000)].map(sessionRecord);
  const plan = revisionPlan(sessions, NOON, countOf);
  assert.deepEqual(plan.sabqi, []);
  assert.deepEqual(plan.sabaq, { surah: 113, fromAyah: 1 });
  assert.deepEqual(revisionPlan([], NOON, countOf), { sabaq: null, sabqi: [], manzil: null });
});

test('progress numbers: minutes on a day, the words to practise, the recent days', () => {
  const progress = withSession(withSession(emptyProgress(), sessionRecord(ikhlas())), sessionRecord(ikhlas({ id: 'b', endedAt: NOON + 1000 })));
  assert.equal(minutesOn(progress.sessions, '2026-11-28'), 2);
  assert.deepEqual(wordsToPractise(progress.words, 5)[0], { key: '112:1:2', red: 2 });
  assert.deepEqual(recentDays(['2026-11-27', '2026-11-28'], '2026-11-28', 3).map((entry) => entry.practised), [false, true, true]);
  assert.equal(surahStatuses(progress.sessions).get(112), 'slips');
});
