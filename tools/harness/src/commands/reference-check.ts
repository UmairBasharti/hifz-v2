import path from 'node:path';
import type { TajweedModel, TajweedReference } from '@quran-lab/tajweedformer';
import { DEFAULT_QURAN_DATA, OUTPUT_DIR, displayPath, resolveUserPath, writeJsonFile, writeTextFile } from '../files.ts';
import { closeModel, openModel } from '../sdk.ts';
import { loadV1Ayahs } from '../quran-data.ts';
import type { V1Ayah } from '../quran-data.ts';

// One ayah where the model's reference and our text disagree on how many words there are
interface WordCountMismatch {
  key: string;
  referenceWordCount: number;
  ourWordCount: number;
  referenceUnitsByWord: string[][];
  ourWords: string[];
}

// Exit code for "the check could not run" (as opposed to failed), so scripts can tell the two apart
const EXIT_CHECK_UNAVAILABLE = 3;

// Ayahs whose first and last words show which forms the reference assumes (start of recitation, stopping)
const WAQF_SAMPLE_AYAHS = ['1:1', '1:2', '1:3', '1:4', '1:5', '1:6', '1:7', '108:1', '108:2', '108:3', '112:1', '112:2', '112:3', '112:4'];

// Phase 0 checks 0.6 and 0.7: compares the model's per-ayah word boundaries with our 6,236 ayahs and samples waqf forms
export async function runReferenceCheck(quranDataPath: string | undefined): Promise<number> {
  const dataPath = resolveDataPath(quranDataPath);
  const ourAyahs = loadV1Ayahs(dataPath);
  console.log(`Loaded ${ourAyahs.length} ayahs from ${dataPath}`);

  const opened = await openModel();
  try {
    const reference = opened.model.reference;
    if (reference === null) {
      reportReferenceUnavailable(opened.model);
      return EXIT_CHECK_UNAVAILABLE;
    }
    if (!reference.isDownloaded) {
      console.log('Downloading the reference table (once)…');
      await reference.fetch();
    }
    await compareAllAyahs(opened.model, reference, ourAyahs);
    await writeWaqfSamples(opened.model, reference);
    return 0;
  } finally {
    await closeModel(opened);
  }
}

// Picks the Quran text file from the flag, then the environment, then the data build's download
function resolveDataPath(quranDataPath: string | undefined): string {
  if (quranDataPath !== undefined) {
    return resolveUserPath(quranDataPath);
  }
  return process.env.HIFZ_V1_QURAN_DATA ?? DEFAULT_QURAN_DATA;
}

// Records and explains that this model build ships no reference table, which blocks check 0.6
function reportReferenceUnavailable(model: TajweedModel): void {
  const statusPath = path.join(OUTPUT_DIR, 'reference', 'status.json');
  writeJsonFile(statusPath, {
    checkedAt: new Date().toISOString(),
    available: false,
    model: { id: model.id, version: model.version, build: model.build },
  });
  console.log(`\nmodel.reference is NOT AVAILABLE for model ${model.id} ${model.version} (build ${model.build.slice(0, 12)}).`);
  console.log('The SDK README says the expected units per ayah are not served with the current model build.');
  console.log('Check 0.6 cannot run yet. Fallback: generate expected units ourselves (MUSHAF_DATA §5.2) and ask Quran Lab when the table ships.');
  console.log(`Saved ${displayPath(statusPath)}`);
}

// Compares the reference's word count with ours for every ayah, writing every ayah's units and the mismatches
async function compareAllAyahs(model: TajweedModel, reference: TajweedReference, ourAyahs: V1Ayah[]): Promise<void> {
  const unitLines: string[] = [];
  const mismatches: WordCountMismatch[] = [];
  for (const ayah of ourAyahs) {
    const lookup = await reference.units(ayah.surah, ayah.ayah);
    const unitsByWord = groupUnitNamesByWord(model, lookup.units, lookup.words);
    unitLines.push(JSON.stringify({ key: ayah.key, referenceWordCount: lookup.wordCount, ourWordCount: ayah.words.length, unitsByWord }));
    if (lookup.wordCount !== ayah.words.length) {
      mismatches.push({ key: ayah.key, referenceWordCount: lookup.wordCount, ourWordCount: ayah.words.length, referenceUnitsByWord: unitsByWord, ourWords: ayah.words });
    }
  }
  const unitsPath = path.join(OUTPUT_DIR, 'reference', 'units.jsonl');
  const mismatchesPath = path.join(OUTPUT_DIR, 'reference', 'word-count-mismatches.json');
  writeTextFile(unitsPath, unitLines.join('\n') + '\n');
  writeJsonFile(mismatchesPath, mismatches);

  const matched = ourAyahs.length - mismatches.length;
  console.log(`\nWord boundaries: ${matched} of ${ourAyahs.length} ayahs map 1:1 · ${mismatches.length} differ`);
  for (const mismatch of mismatches.slice(0, 20)) {
    console.log(`  ${mismatch.key}: reference ${mismatch.referenceWordCount} words, ours ${mismatch.ourWordCount}`);
  }
  console.log(`Saved ${displayPath(unitsPath)} and ${displayPath(mismatchesPath)}`);
}

// Turns unit ids into token names, one list per word, leaving out the word bars between words
function groupUnitNamesByWord(model: TajweedModel, unitIds: readonly number[], wordOfUnit: readonly number[]): string[][] {
  const groups: string[][] = [];
  for (let unitIndex = 0; unitIndex < unitIds.length; unitIndex++) {
    const unitId = unitIds[unitIndex];
    const wordIndex = wordOfUnit[unitIndex] ?? 0;
    if (unitId === undefined || unitId === model.tokens.wordBar) {
      continue;
    }
    groups[wordIndex] ??= [];
    groups[wordIndex].push(model.tokens.name(unitId) ?? `#${unitId}`);
  }
  return groups;
}

// Prints and saves the first and last word of sample ayahs, to read which waqf/ibtida forms the reference uses (0.7)
async function writeWaqfSamples(model: TajweedModel, reference: TajweedReference): Promise<void> {
  const lines = ['Which forms does model.reference assume? First word = start of recitation, last word = stop (Phase 0 check 0.7)', ''];
  for (const ayahKey of WAQF_SAMPLE_AYAHS) {
    const [surah, ayah] = ayahKey.split(':').map(Number);
    const lookup = await reference.units(surah ?? 1, ayah ?? 1);
    const unitsByWord = groupUnitNamesByWord(model, lookup.units, lookup.words);
    const firstWord = (unitsByWord[0] ?? []).join(' ');
    const lastWord = (unitsByWord[unitsByWord.length - 1] ?? []).join(' ');
    lines.push(`${ayahKey.padEnd(6)} first: ${firstWord.padEnd(28)} last: ${lastWord}`);
  }
  const samplesPath = path.join(OUTPUT_DIR, 'reference', 'waqf-samples.txt');
  writeTextFile(samplesPath, lines.join('\n') + '\n');
  console.log(`\n${lines.join('\n')}\nSaved ${displayPath(samplesPath)}`);
}
