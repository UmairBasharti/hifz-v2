// Builds lengthening-<model>.json (ALIGNMENT_ENGINE §5.2, MASTER_PLAN #70) next to every reference table in generated/
// (git-ignored): each long vowel's madd class and allowed counts, from Quran Lab's quran-tajweed-phonetics, downloaded
// into cache/quran-tajweed-phonetics (quran_phonetics.jsonl and its LICENSE). The file carries its source record.
// Run: pnpm --filter @hifzai/quran-data build-lengthening [--out <generated folder>]
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildLengtheningTable, lengtheningFileName } from './lengthening.ts';
import type { PhonemizedAyah } from './lengthening.ts';
import { declarePhoneticsSource, recordSources } from './sources.ts';
import type { ReferenceTableData } from './types.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHONETICS_DIR = path.join(PACKAGE_DIR, 'cache', 'quran-tajweed-phonetics');

// Reads every dataset row once, keeping only what the join needs
async function readPhonetics(filePath: string): Promise<PhonemizedAyah[]> {
  const rows: PhonemizedAyah[] = [];
  const lines = readline.createInterface({ input: fs.createReadStream(filePath, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const row = JSON.parse(line) as PhonemizedAyah;
    rows.push({ surah: row.surah, ayah: row.ayah, phones: row.phones.filter((phone) => phone.kind === 'madd').map((phone) => ({ kind: phone.kind, length: { scoring: phone.length?.scoring ?? [] }, rules: phone.rules ?? [] })) });
  }
  return rows;
}

// Writes one lengthening table per reference table found
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const outDir = values.out ?? path.join(PACKAGE_DIR, 'generated');
  const source = declarePhoneticsSource(PHONETICS_DIR);
  if (!fs.existsSync(source.path) || !fs.existsSync(path.join(PHONETICS_DIR, 'LICENSE'))) {
    throw new Error(`Missing ${source.path} or its LICENSE. Download quran_phonetics.jsonl and LICENSE from huggingface.co/datasets/Quran-Lab/quran-tajweed-phonetics into ${PHONETICS_DIR}`);
  }
  const references = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((name) => name.startsWith('reference-') && name.endsWith('.json')) : [];
  if (references.length === 0) throw new Error(`No reference table in ${outDir}. Run: pnpm --filter @hifzai/quran-data build-data`);
  const rows = await readPhonetics(source.path);
  const [record] = recordSources([source]);
  for (const name of references) {
    const reference = JSON.parse(fs.readFileSync(path.join(outDir, name), 'utf8')) as ReferenceTableData;
    const table = buildLengtheningTable(reference, rows);
    const target = path.join(outDir, lengtheningFileName(reference.model));
    fs.writeFileSync(target, `${JSON.stringify({ ...table, source: record })}\n`);
    const entries = Object.values(table.ayahs).reduce((sum, list) => sum + list.length, 0);
    console.log(`${path.basename(target)}: ${entries} long vowels in ${Object.keys(table.ayahs).length} ayahs; ${table.unpaired.length} ayahs unpaired${table.unpaired.length > 0 ? ` (${table.unpaired.slice(0, 12).join(', ')}${table.unpaired.length > 12 ? ', ...' : ''})` : ''}`);
  }
}

await main();
