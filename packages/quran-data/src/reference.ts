import { asArray, asRecord, asString } from './json.ts';
import type { QuranText, ReferenceAyahData, ReferenceModelData, ReferenceTableData, WordMapEntry } from './types.ts';
import { linkAyahToReference } from './word-map.ts';

// One line of the harness's out/reference/units.jsonl: an ayah's reference units as token names, per word
export interface ReferenceUnitsLine {
  key: string;
  unitsByWord: string[][];
}

// reference-4.0.0-b6ae4d8b-66fe6eb8.json: one generated file per model build and vocabulary
export function referenceFileName(model: ReferenceModelData): string {
  return `reference-${model.version}-${model.build.slice(0, 8)}-${model.tokensSha256.slice(0, 8)}.json`;
}

// Parses units.jsonl (written by `pnpm harness reference-check` from model.reference)
export function parseReferenceUnitsJsonl(text: string): ReferenceUnitsLine[] {
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  return lines.map((line, index) => parseReferenceUnitsLine(line, index + 1));
}

// Parses one line, throwing with its line number when it is malformed
function parseReferenceUnitsLine(line: string, lineNumber: number): ReferenceUnitsLine {
  const record = asRecord(JSON.parse(line));
  const key = asString(record?.['key']);
  if (record === null || key === null) {
    throw new Error(`units.jsonl line ${lineNumber} has no ayah key`);
  }
  const unitsByWord = asArray(record['unitsByWord']).map((word) => asArray(word).map((unit) => asString(unit) ?? ''));
  return { key, unitsByWord };
}

// Builds the reference table: every ayah of the text linked to the model's units (as token ids). Throws listing
// every ayah that cannot be linked, because the build must fail if any ayah is unmapped (MUSHAF_DATA §5.1)
export function buildReferenceTable(text: QuranText, lines: ReferenceUnitsLine[], tokenNames: string[], model: ReferenceModelData): ReferenceTableData {
  const unitsByAyah = new Map(lines.map((line) => [line.key, line.unitsByWord]));
  const tokenIds = new Map(tokenNames.map((name, id) => [name, id]));
  const ayahs: Record<string, ReferenceAyahData> = {};
  const wordMap: WordMapEntry[] = [];
  const problems: string[] = [];
  for (const surah of text.surahs) {
    for (const ourAyah of surah.ayahs) {
      const unitNames = unitsByAyah.get(ourAyah.key);
      if (unitNames === undefined) {
        problems.push(`${ourAyah.key}: missing from the reference units`);
        continue;
      }
      const result = linkAyahToReference(ourAyah, toTokenIds(unitNames, tokenIds, ourAyah.key));
      if (!result.ok) {
        problems.push(`${result.ayahKey}: ${result.reason}`);
        continue;
      }
      ayahs[ourAyah.key] = result.ayah;
      wordMap.push(...result.wordMap);
    }
  }
  if (problems.length > 0) {
    throw new Error(`${problems.length} ayah(s) could not be linked to the model's reference:\n  ${problems.join('\n  ')}`);
  }
  return { model, tokenNames, ayahs, wordMap };
}

// Turns each word's token names into the model's ids
function toTokenIds(unitNames: string[][], tokenIds: Map<string, number>, ayahKey: string): number[][] {
  return unitNames.map((wordUnits) => wordUnits.map((name) => toTokenId(name, tokenIds, ayahKey)));
}

// One token name as the model's id, throwing on a name the vocabulary does not have
function toTokenId(name: string, tokenIds: Map<string, number>, ayahKey: string): number {
  const id = tokenIds.get(name);
  if (id === undefined) {
    throw new Error(`${ayahKey}: reference unit "${name}" is not in the model's vocabulary`);
  }
  return id;
}
