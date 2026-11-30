// Vowel names (O12, #36): the Arabic names with the Madani Mushaf, zabar, zer, pesh (jazm, tashdīd, do zabar) with the
// Indo-Pak Mushaf; letters keep their own name
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markName, namingFor, soundName } from '../src/recitation/harakat.ts';

test('the Indo-Pak Mushaf names the vowels zabar, zer and pesh; the Madani Mushaf fatḥa, kasra and ḍamma', () => {
  const indoPak = namingFor('indopak');
  const madani = namingFor('madani');
  assert.deepEqual(['a', 'i', 'u'].map((unit) => soundName(unit, indoPak)), ['ـَ zabar', 'ـِ zer', 'ـُ pesh']);
  assert.deepEqual(['a', 'i', 'u'].map((unit) => soundName(unit, madani)), ['ـَ fatḥa', 'ـِ kasra', 'ـُ ḍamma']);
  assert.equal(soundName('aa', indoPak), 'ā (long zabar)');
});

test('sukūn, shadda and tanwīn have their Indo-Pak names too', () => {
  assert.equal(markName('sukun', 'indopak'), 'ـْ jazm (no vowel)');
  assert.equal(markName('shadda', 'indopak'), 'ـّ tashdīd');
  assert.equal(markName('tanwinFath', 'indopak'), 'ـً do zabar');
  assert.equal(markName('sukun', 'arabic'), 'ـْ sukūn (no vowel)');
});

test('a letter keeps its own name in both namings', () => {
  assert.equal(soundName('ق', 'indopak'), 'ق');
  assert.equal(soundName('ق', 'arabic'), 'ق');
});
