// Quran Lab's engine vectors through our Scorer (MASTER_PLAN #67): every LLR on both heads, every fused value, word score
// and flag must match what the calibration was fitted with. The vectors are Quran Lab's file for the calibration in
// out/calibration.json, downloaded by `pnpm engine-vectors` (git-ignored like the rest of out/); without them this test
// is skipped and says so
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadVocabulary } from '../src/commands/evaluate.ts';
import { checkVectors, readVectors, vectorsPathFor } from '../src/engine-vectors.ts';
import { OUTPUT_DIR } from '../src/files.ts';

const calibrationPath = path.join(OUTPUT_DIR, 'calibration.json');
const modelInfoPath = path.join(OUTPUT_DIR, 'model-info.json');
const vectorsPath = fs.existsSync(calibrationPath) ? vectorsPathFor(fs.readFileSync(calibrationPath, 'utf8')) : null;
const missing = vectorsPath === null || !fs.existsSync(vectorsPath) || !fs.existsSync(modelInfoPath);
const skip = missing ? 'no engine vectors on this machine: run `pnpm model-info`, then `pnpm engine-vectors`' : false;

test("our Scorer gives Quran Lab's engine vectors: every LLR within their tolerance and every flag exact", { skip }, () => {
  const vectors = readVectors(vectorsPath ?? '');
  const report = checkVectors(vectors, loadVocabulary());
  assert.ok(report.casesRun > 0, 'no case in the file carries heads to replay');
  assert.deepEqual(report.mismatches, []);
  assert.ok(report.largestDifference <= vectors.tolerance.llr, `largest difference ${report.largestDifference} at ${report.largestAt}`);
});
