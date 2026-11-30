// The i18n layer (#39): messages by key, placeholders filled by name, the plural form chosen by the number, and every
// message well formed
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../src/i18n/en.ts';
import { currentLanguage, t, tn } from '../src/i18n/index.ts';

test('a message is found by its key, with its placeholders filled', () => {
  assert.equal(currentLanguage(), 'en');
  assert.equal(t('common.tryAgain'), 'Try again');
  assert.equal(t('about.title', { version: '0.1.0' }), 'HifzAI 0.1.0');
  assert.equal(t('home.continueFrom', { surah: 'Al-Mulk', ayah: 12 }), 'Al-Mulk, from ayah 12');
});

test('a message for a number takes its ".one" form for 1 and its ".other" form otherwise', () => {
  assert.equal(tn('place.ayahs', 1), '1 ayah');
  assert.equal(tn('place.ayahs', 7), '7 ayahs');
  assert.equal(tn('summary.slips', 1), '1 possible slip: tap a red word to see why');
  assert.equal(tn('summary.slips', 0), '0 possible slips: tap a red word to see why');
});

test('every ".one" message has its ".other", and every placeholder is a plain name', () => {
  for (const [key, message] of Object.entries(en)) {
    if (key.endsWith('.one')) assert.ok(`${key.slice(0, -4)}.other` in en, `${key} has no .other`);
    for (const placeholder of message.match(/\{[^}]*\}/g) ?? []) assert.match(placeholder, /^\{\w+\}$/, `${key}: ${placeholder}`);
  }
});

test('the wording never claims a ruling (AGENTS.md rule 1)', () => {
  for (const [key, message] of Object.entries(en)) {
    assert.doesNotMatch(message, /\b(perfect|wrong recitation|incorrect recitation|haram|invalid recitation)\b/i, key);
  }
});
