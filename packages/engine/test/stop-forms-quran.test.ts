// The stopping and joined forms of §6.3 checked against the whole Quran: the model's reference gives every ayah's last
// word in pausal form and every other word in waṣl form, so each written word seen in both places tests the rules
// both ways. Needs the built reference table and text (packages/quran-data/generated, kept on the developer's
// machine); skipped without them
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { writtenJoinedEndings, writtenStopForm } from '../src/variants.ts';
import { buildVocabulary } from '../src/vocabulary.ts';
import { readWrittenEnding } from '../src/written.ts';

const GENERATED = path.resolve(import.meta.dirname, '..', '..', 'quran-data', 'generated');

// One word of the reference with its text and the word after it in the same ayah
interface Occurrence {
  wordKey: string;
  text: string;
  units: number[];
  next: { units: number[]; startsWithHamzatWasl: boolean } | null;
}

// The reference table and text, or null when they are not on this machine
function loadQuran(): { names: string[]; inside: Occurrence[]; pausal: Map<string, Set<string>> } | null {
  if (!fs.existsSync(GENERATED)) return null;
  const referenceFile = fs.readdirSync(GENERATED).find((name) => name.startsWith('reference-'));
  if (referenceFile === undefined || !fs.existsSync(path.join(GENERATED, 'quran-text.json'))) return null;
  const reference = JSON.parse(fs.readFileSync(path.join(GENERATED, referenceFile), 'utf8')) as { tokenNames: string[]; ayahs: Record<string, { words: { wordKey: string; partCount: number; units: number[] }[] }> };
  const text = JSON.parse(fs.readFileSync(path.join(GENERATED, 'quran-text.json'), 'utf8')) as { surahs: { ayahs: { words: { key: string; textUthmani: string; startsWithHamzatWasl: boolean }[] }[] }[] };
  const words = new Map(text.surahs.flatMap((surah) => surah.ayahs.flatMap((ayah) => ayah.words.map((word) => [word.key, word] as const))));
  const inside: Occurrence[] = [];
  const pausal = new Map<string, Set<string>>();
  for (const ayah of Object.values(reference.ayahs)) {
    ayah.words.forEach((word, index) => {
      const written = words.get(word.wordKey);
      if (written === undefined || word.partCount !== 1) return;
      const key = spoken(written.textUthmani);
      const after = ayah.words[index + 1];
      if (after === undefined) {
        const forms = pausal.get(key) ?? new Set<string>();
        forms.add(word.units.join(','));
        pausal.set(key, forms);
        return;
      }
      const next = { units: after.units, startsWithHamzatWasl: words.get(after.wordKey)?.startsWithHamzatWasl ?? false };
      inside.push({ wordKey: word.wordKey, text: written.textUthmani, units: word.units, next });
    });
  }
  return { names: reference.tokenNames, inside, pausal };
}

// A word's text without the stop signs and spaces, which do not change how it is said
function spoken(text: string): string {
  return text.replace(/[ۖ-ۜ۞۩ ]/g, '');
}

const quran = loadQuran();

// A form without the glottal start of hamzat al-waṣl: a word standing first in its ayah carries it in the reference,
// and this check is about endings
function ending(names: string[], units: readonly number[]): string {
  const startsWithGlottal = names[units[0] ?? -1] === 'ء' && ['a', 'i', 'u'].includes(names[units[1] ?? -1] ?? '');
  return (startsWithGlottal ? units.slice(2) : units).join(',');
}

test('the stopping form built from each word\'s waṣl units and text equals the reference\'s pausal form', { skip: quran === null }, () => {
  if (quran === null) return;
  const vocabulary = buildVocabulary(quran.names);
  const misses: string[] = [];
  let checked = 0;
  for (const occurrence of quran.inside) {
    const forms = quran.pausal.get(spoken(occurrence.text));
    if (forms === undefined) continue;
    checked++;
    const built = writtenStopForm(vocabulary, occurrence.units, readWrittenEnding(occurrence.text), occurrence.next?.startsWithHamzatWasl ?? false) ?? occurrence.units;
    const pausalEndings = new Set([...forms].map((form) => ending(quran.names, form.split(',').map(Number))));
    if (!pausalEndings.has(ending(quran.names, built))) misses.push(`${occurrence.wordKey} ${occurrence.text}: ${named(quran.names, occurrence.units)} → ${named(quran.names, built)}, pausal ${[...forms].map((form) => named(quran.names, form.split(',').map(Number))).join(' / ')}`);
  }
  report('stop', checked, misses);
  assert.equal(misses.length, 0, `${misses.length} of ${checked} stopping forms differ from the reference`);
});

test('the joined ending built from each word\'s pausal units, text and next word equals the reference\'s waṣl form', { skip: quran === null }, () => {
  if (quran === null) return;
  const vocabulary = buildVocabulary(quran.names);
  const misses: string[] = [];
  let checked = 0;
  for (const occurrence of quran.inside) {
    const forms = quran.pausal.get(spoken(occurrence.text));
    if (forms === undefined || forms.size !== 1) continue;
    checked++;
    const pausal = [...forms][0]?.split(',').map(Number) ?? [];
    const joined = writtenJoinedEndings(vocabulary, pausal, readWrittenEnding(occurrence.text), occurrence.next);
    const candidates = joined.length === 0 ? [pausal] : joined;
    if (!candidates.some((candidate) => ending(quran.names, candidate) === ending(quran.names, occurrence.units))) misses.push(`${occurrence.wordKey} ${occurrence.text}: pausal ${named(quran.names, pausal)} → ${candidates.map((candidate) => named(quran.names, candidate)).join(' / ')}, waṣl ${named(quran.names, occurrence.units)}`);
  }
  report('joined', checked, misses);
  assert.equal(misses.length, 0, `${misses.length} of ${checked} joined endings differ from the reference`);
});

// Units as space-separated names
function named(names: string[], units: readonly number[]): string {
  return units.map((unit) => names[unit] ?? '?').join(' ');
}

// Prints the agreement and the first misses, so a failing run shows what to look at
function report(label: string, checked: number, misses: string[]): void {
  console.log(`${label}: ${checked - misses.length} of ${checked} agree (${((100 * (checked - misses.length)) / Math.max(1, checked)).toFixed(2)}%)`);
  for (const miss of misses.slice(0, Number(process.env['SHOW_MISSES'] ?? 0))) console.log(`  ${miss}`);
}
