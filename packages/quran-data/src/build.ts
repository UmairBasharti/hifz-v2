// Builds the offline Quran data (MUSHAF_DATA §3–5) into packages/quran-data/generated/ (git-ignored):
//   quran-text.json          the canonical text, 6,236 ayahs keyed s:a:w, with normalized forms
//   reference-<model>.json   the model's units for every ayah, linked to our word keys
//   sources.json             every input with its licence and checksum
// Inputs: the Quran text fetch-quran-text downloads (or v1's own quran_data.json, the same shape, with --v1), and
// units.jsonl + model-info.json + calibration.json from the harness.
// Run: pnpm --filter @hifzai/quran-data build-data [--v1 <path>] [--harness-out <path>] [--out <path>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { asArray, asRecord, asString } from './json.ts';
import { buildReferenceTable, parseReferenceUnitsJsonl, referenceFileName } from './reference.ts';
import { QURAN_TEXT_FILE } from './fetch-quran-text.ts';
import { declareSources, recordSources } from './sources.ts';
import type { ReferenceModelData } from './types.ts';
import { readV1QuranData } from './v1-source.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_HARNESS_OUT = path.resolve(PACKAGE_DIR, '../../tools/harness/out');
const DEFAULT_OUT = path.join(PACKAGE_DIR, 'generated');

// Reads the inputs, builds and checks the data, and writes the generated files
function main(): void {
  const { values } = parseArgs({
    options: {
      v1: { type: 'string' },
      'harness-out': { type: 'string' },
      out: { type: 'string' },
    },
  });
  const v1Path = values.v1 ?? process.env.HIFZ_V1_QURAN_DATA ?? QURAN_TEXT_FILE;
  const harnessOut = values['harness-out'] ?? DEFAULT_HARNESS_OUT;
  const outDir = values.out ?? DEFAULT_OUT;
  const unitsPath = path.join(harnessOut, 'reference', 'units.jsonl');
  const modelInfoPath = path.join(harnessOut, 'model-info.json');
  const calibrationPath = path.join(harnessOut, 'calibration.json');
  requireFiles([v1Path, unitsPath, modelInfoPath, calibrationPath]);

  const sources = recordSources(declareSources(v1Path, unitsPath, modelInfoPath, calibrationPath));
  const text = readV1QuranData(JSON.parse(fs.readFileSync(v1Path, 'utf8')));
  const { tokenNames, model } = readModelIdentity(modelInfoPath, calibrationPath);
  const table = buildReferenceTable(text, parseReferenceUnitsJsonl(fs.readFileSync(unitsPath, 'utf8')), tokenNames, model);

  fs.mkdirSync(outDir, { recursive: true });
  const referenceFile = referenceFileName(model);
  writeJson(path.join(outDir, 'quran-text.json'), text);
  writeJson(path.join(outDir, referenceFile), table);
  writeJson(path.join(outDir, 'sources.json'), sources);

  const ayahCount = Object.keys(table.ayahs).length;
  console.log(`Quran text ${text.dataVersion}: ${text.surahs.length} surahs, ${ayahCount} ayahs linked to model ${model.version} (${model.build.slice(0, 8)})`);
  console.log(`word_map: ${table.wordMap.length} ayahs not 1:1 (${countRules(table.wordMap.map((entry) => entry.rule))})`);
  console.log(`Wrote ${path.relative(process.cwd(), outDir)}: quran-text.json, ${referenceFile}, sources.json`);
  for (const source of sources.filter((entry) => entry.status !== 'ok')) {
    console.log(`Note: ${source.id}: ${source.note}`);
  }
}

// Stops with a message naming the command that writes each missing input
function requireFiles(filePaths: string[]): void {
  const missing = filePaths.filter((filePath) => !fs.existsSync(filePath));
  if (missing.length > 0) {
    throw new Error(`Missing input(s):\n  ${missing.join('\n  ')}\nRun \`pnpm --filter @hifzai/quran-data fetch-quran-text\`, \`pnpm harness model-info\` and \`pnpm harness reference-check\` first.`);
  }
}

// The model's vocabulary (names in id order) and identity, from the harness's model-info.json and calibration.json
function readModelIdentity(modelInfoPath: string, calibrationPath: string): { tokenNames: string[]; model: ReferenceModelData } {
  const info = asRecord(JSON.parse(fs.readFileSync(modelInfoPath, 'utf8')));
  const modelRecord = asRecord(info?.['model']);
  const tokenEntries = asArray(asRecord(info?.['tokens'])?.['names']);
  const tokenNames = tokenEntries.map((entry) => asString(asRecord(entry)?.['name']) ?? '');
  const calibration = asRecord(JSON.parse(fs.readFileSync(calibrationPath, 'utf8')));
  const model = {
    id: asString(modelRecord?.['id']) ?? '',
    version: asString(modelRecord?.['version']) ?? '',
    build: asString(modelRecord?.['build']) ?? '',
    tokensSha256: asString(calibration?.['tokens_sha256']) ?? '',
  };
  if (tokenNames.length === 0 || model.build === '' || model.tokensSha256 === '') {
    throw new Error(`${modelInfoPath} or ${calibrationPath} lacks the vocabulary, build or tokens_sha256`);
  }
  return { tokenNames, model };
}

// "27 disjoint-letters, 4 written-space"
function countRules(rules: string[]): string {
  const counts = new Map<string, number>();
  for (const rule of rules) {
    counts.set(rule, (counts.get(rule) ?? 0) + 1);
  }
  return [...counts.entries()].map(([rule, count]) => `${count} ${rule}`).join(', ');
}

// Writes compact JSON (these files are large and read by programs)
function writeJson(filePath: string, value: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(value));
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
