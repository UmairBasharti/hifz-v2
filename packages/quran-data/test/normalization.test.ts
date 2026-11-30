import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeForMatch, normalizeForMatchAlef, normalizeForTashkeel } from '../src/normalization.ts';

test('normalizeForMatch strips tashkeel and folds alef wasla, as v1 did', () => {
  assert.equal(normalizeForMatch('ٱلرَّحْمَـٰنِ'), 'الرحمن');
  assert.equal(normalizeForMatch('بِسْمِ'), 'بسم');
  assert.equal(normalizeForMatch('ٱللَّهِ'), 'الله');
});

test('normalizeForMatch folds hamza forms, tāʾ marbūṭa and alef maqṣūra', () => {
  assert.equal(normalizeForMatch('أَحَدٌ'), 'احد');
  assert.equal(normalizeForMatch('إِنَّا'), 'انا');
  assert.equal(normalizeForMatch('ءَامَنُوا۟'), 'ءامنوا');
  assert.equal(normalizeForMatch('ٱلصَّلَوٰةَ'), 'الصلوه');
  assert.equal(normalizeForMatch('عَلَىٰ'), 'علي');
});

test('normalizeForMatch drops Quranic stop signs and collapses spaces', () => {
  assert.equal(normalizeForMatch('الٓر ۚ'), 'الر');
  assert.equal(normalizeForMatch('﻿بَعْدَ   مَا'), 'بعد ما');
});

test('normalizeForMatchAlef writes the dagger alef as a full alef', () => {
  assert.equal(normalizeForMatch('أَعْطَيْنَٰكَ'), 'اعطينك');
  assert.equal(normalizeForMatchAlef('أَعْطَيْنَٰكَ'), 'اعطيناك');
  assert.equal(normalizeForMatchAlef('قُلْ'), 'قل');
});

test('normalizeForTashkeel keeps the diacritics but folds letters', () => {
  assert.equal(normalizeForTashkeel('أَحَدٌ'), 'اَحَدٌ');
  assert.equal(normalizeForTashkeel('ٱللَّهِ'), normalizeForTashkeel('اللَّهِ'));
});
