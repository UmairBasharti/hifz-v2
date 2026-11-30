import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bismillahWordKey, formatAyahKey, formatWordKey, parseWordKey, surahHasBismillahPrefix } from '../src/keys.ts';

test('word and ayah keys format as s:a:w and s:a', () => {
  assert.equal(formatWordKey(2, 255, 3), '2:255:3');
  assert.equal(formatAyahKey(2, 255), '2:255');
  assert.deepEqual(parseWordKey('2:255:3'), { surah: 2, ayah: 255, word: 3 });
});

test('parseWordKey rejects anything that is not three whole numbers', () => {
  assert.throws(() => parseWordKey('2:255'), /Not a word key/);
  assert.throws(() => parseWordKey('2:x:3'), /Not a word key/);
  assert.throws(() => parseWordKey('2:255:3:1'), /Not a word key/);
});

test('the Bismillah prefix uses pseudo-ayah 0, and surahs 1 and 9 have no prefix', () => {
  assert.equal(bismillahWordKey(112, 1), '112:0:1');
  assert.equal(surahHasBismillahPrefix(1), false);
  assert.equal(surahHasBismillahPrefix(9), false);
  assert.equal(surahHasBismillahPrefix(112), true);
});
