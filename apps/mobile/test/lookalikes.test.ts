// The look-alike list in the app's data (#52; run build-app-data first): it carries the model's token names, every pair
// is listed from both sides, and every key is a word stem (no final vowel), as the engine's wordStem makes them
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildVocabulary, isVowel } from '@hifzai/engine';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/generated/lookalikes.json');

if (!fs.existsSync(FILE)) throw new Error(`Missing ${FILE}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
const data = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { tokenNames: string[]; stems: Record<string, number[][]> };
const vocabulary = buildVocabulary(data.tokenNames);

test('the list carries the model\'s token names and a few hundred look-alike stems', () => {
  assert.equal(data.tokenNames.length, 38);
  assert.ok(Object.keys(data.stems).length > 300, `${Object.keys(data.stems).length} stems`);
});

test('every pair is listed from both sides', () => {
  for (const [key, swaps] of Object.entries(data.stems)) {
    for (const swap of swaps) assert.ok(data.stems[swap.join(',')]?.some((back) => back.join(',') === key), `${key} ↔ ${swap.join(',')}`);
  }
});

test('every key is a stem: it does not end with a vowel', () => {
  for (const key of Object.keys(data.stems)) {
    const last = Number(key.split(',').pop());
    assert.ok(!isVowel(vocabulary, last), key);
  }
});
