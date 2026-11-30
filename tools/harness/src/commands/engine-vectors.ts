import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { displayPath, OUTPUT_DIR } from '../files.ts';
import { checkVectors, calibrationSha256, readVectors, VECTORS_INDEX_URL, vectorsPathFor } from '../engine-vectors.ts';
import { HarnessSetupError } from '../sdk.ts';
import { loadVocabulary } from './evaluate.ts';

// One file listed in Quran Lab's engine vectors index
interface IndexEntry {
  calibration_sha256: string;
  url: string;
  sha256: string;
  bytes: number;
}

const MISMATCHES_SHOWN = 20;

// pnpm engine-vectors (MASTER_PLAN #67): downloads Quran Lab's engine vectors for the calibration in
// out/calibration.json, once, checked against the sha256 their index lists, then replays them through our Scorer and
// prints every value or flag that differs. Exit code 0 only when nothing differs
export async function runEngineVectors(): Promise<number> {
  const calibrationPath = path.join(OUTPUT_DIR, 'calibration.json');
  if (!fs.existsSync(calibrationPath)) throw new HarnessSetupError(`Missing ${calibrationPath}. Run: pnpm model-info`);
  const calibrationText = fs.readFileSync(calibrationPath, 'utf8');
  const vectorsPath = vectorsPathFor(calibrationText);
  if (!fs.existsSync(vectorsPath)) await downloadVectors(calibrationSha256(calibrationText), vectorsPath);
  const vectors = readVectors(vectorsPath);
  const report = checkVectors(vectors, loadVocabulary());
  console.log(`Engine vectors for model ${vectors.model.id} (${vectors.model.version}), ${displayPath(vectorsPath)}`);
  console.log(`  ${report.casesRun} cases replayed, ${report.casesWithoutHeads} without heads (other contexts, not replayable)`);
  console.log(`  ${report.valuesCompared} values compared, largest difference ${report.largestDifference.toExponential(2)} nats (tolerance ${vectors.tolerance.llr})`);
  if (report.largestAt !== '') console.log(`    at ${report.largestAt}`);
  if (report.mismatches.length === 0) {
    console.log('  Every LLR, word score and flag matches.');
    return 0;
  }
  console.log(`  ${report.mismatches.length} differences:`);
  report.mismatches.slice(0, MISMATCHES_SHOWN).forEach((mismatch) => console.log(`    ${mismatch}`));
  return 1;
}

// Finds the calibration's file in Quran Lab's index, downloads it and keeps it only when its sha256 and size match
async function downloadVectors(calibrationHash: string, vectorsPath: string): Promise<void> {
  const index = (await fetchJson(VECTORS_INDEX_URL)) as { files?: IndexEntry[] };
  const entry = (index.files ?? []).find((file) => file.calibration_sha256 === calibrationHash);
  if (entry === undefined) throw new HarnessSetupError(`Quran Lab's index (${VECTORS_INDEX_URL}) lists no engine vectors for calibration ${calibrationHash}`);
  console.log(`Downloading ${entry.url} (${Math.round(entry.bytes / 1024)} KB)`);
  const response = await fetch(entry.url);
  if (!response.ok) throw new Error(`Downloading the engine vectors failed: ${entry.url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  if (hash !== entry.sha256 || bytes.length !== entry.bytes) {
    throw new Error(`The engine vectors downloaded from ${entry.url} do not match the index: sha256 ${hash} (expected ${entry.sha256}), ${bytes.length} bytes (expected ${entry.bytes})`);
  }
  fs.mkdirSync(path.dirname(vectorsPath), { recursive: true });
  fs.writeFileSync(vectorsPath, bytes);
}

// Fetches and parses one JSON document, naming the address when it fails
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Fetching ${url} failed: ${response.status} ${response.statusText}`);
  return response.json();
}
