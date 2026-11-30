// "Which ayah is this?" on the owner's recordings (2026-11-20): a few seconds of each take, decoded by the harness, must
// find the surah and ayah being recited among all 6,236 ayahs. Needs the harness output (reference units and runs); the
// tests are skipped without it
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAyahIndex, findAyahs } from '../src/ayah-search.ts';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../tools/harness/out');
const REFERENCE = path.join(OUT, 'reference', 'units.jsonl');
const available = fs.existsSync(REFERENCE) && fs.existsSync(path.join(OUT, 'runs', 'four-quls.json'));

// Unit names become ids, the same way for the reference and the recordings
const ids = new Map<string, number>();
function idOf(name: string): number {
  if (!ids.has(name)) ids.set(name, ids.size);
  return ids.get(name) as number;
}

// The index over every ayah's reference units (word by word, joined)
function referenceIndex() {
  const lines = fs.readFileSync(REFERENCE, 'utf8').trim().split('\n');
  const ayahs = lines.map((line) => {
    const entry = JSON.parse(line) as { key: string; unitsByWord: string[][] };
    return { key: entry.key, units: entry.unitsByWord.flat().map(idOf) };
  });
  return buildAyahIndex(ayahs);
}

// The units heard in a stretch of one of the owner's takes
function heardIn(run: string, from: number, to: number): number[] {
  const take = JSON.parse(fs.readFileSync(path.join(OUT, 'runs', `${run}.json`), 'utf8')) as { tokens: { name: string }[] };
  return take.tokens.slice(from, to).map((token) => idOf(token.name));
}

const index = available ? referenceIndex() : null;

test('a few seconds of the four Quls find Al-Ikhlas', { skip: !available }, () => {
  const top = findAyahs(index!, heardIn('four-quls', 25, 60))[0];
  assert.match(top?.key ?? '', /^112:/, JSON.stringify(top));
});

test('a stretch from the middle of Al-Baqarah 285–286 finds one of those ayahs', { skip: !available }, () => {
  const top = findAyahs(index!, heardIn('baqarah-285-286', 120, 170))[0];
  assert.ok(top?.key === '2:285' || top?.key === '2:286', JSON.stringify(top));
});

test('a stretch of Al-Kahf 1–20 finds an ayah of Al-Kahf among the first twenty', { skip: !available }, () => {
  const top = findAyahs(index!, heardIn('kahf-1-20', 600, 650))[0];
  const [surah, ayah] = (top?.key ?? '0:0').split(':').map(Number);
  assert.ok(surah === 18 && (ayah ?? 0) >= 1 && (ayah ?? 0) <= 20, JSON.stringify(top));
});

test('too little recitation finds nothing', { skip: !available }, () => {
  assert.deepEqual(findAyahs(index!, heardIn('four-quls', 25, 30)), []);
});
