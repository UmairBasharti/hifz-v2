// Every word of an ayah gets a time in Listen, even when quran.com's timings leave words out (owner, 2026-11-30:
// Abdul Basit's 1:4 is one entry, its third word for the whole ayah, so مٰلِكِ and يَوْمِ were never lit)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wordTimesForAyah } from '../src/recitation/word-times.ts';

// 1:4 مٰلِكِ يَوْمِ الدِّيْنِ, weighed by letters
const MALIKI = [
  { position: 1, weight: 4 },
  { position: 2, weight: 4 },
  { position: 3, weight: 6 },
];

test('words with their own times keep them', () => {
  const times = wordTimesForAyah(MALIKI, [[0, 1, 100, 900], [1, 2, 900, 1700], [2, 3, 1700, 3000]], 3000);
  assert.deepEqual(times, [
    { position: 1, start: 100, end: 900 },
    { position: 2, start: 900, end: 1700 },
    { position: 3, start: 1700, end: 3000 },
  ]);
});

test('one entry for the whole ayah is shared by the words it swallowed, by their letters', () => {
  const times = wordTimesForAyah(MALIKI, [[0, 3, 0, 2800]], 2800);
  assert.deepEqual(times, [
    { position: 1, start: 0, end: 800 },
    { position: 2, start: 800, end: 1600 },
    { position: 3, start: 1600, end: 2800 },
  ]);
});

test('a word left out in the middle shares the gap with the timed word after it', () => {
  const times = wordTimesForAyah(MALIKI, [[0, 1, 0, 1000], [1, 3, 1500, 3000]], 3000);
  assert.deepEqual(times, [
    { position: 1, start: 0, end: 1000 },
    { position: 2, start: 1000, end: 1800 },
    { position: 3, start: 1800, end: 3000 },
  ]);
});

test('words left out at the end share the time up to the end of the ayah', () => {
  const times = wordTimesForAyah(MALIKI, [[0, 1, 0, 1000]], 2000);
  assert.deepEqual(times.map((time) => time.position), [1, 2, 3]);
  assert.equal(times[2]?.end, 2000);
  assert.ok((times[1]?.start ?? 0) >= 1000);
});

test('an ayah with no timings at all is spread over its length', () => {
  const times = wordTimesForAyah(MALIKI, [], 1400);
  assert.deepEqual(times.map((time) => [time.start, time.end]), [[0, 400], [400, 800], [800, 1400]]);
});
