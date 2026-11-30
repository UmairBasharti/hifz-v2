// Builds lookalikes-<model>.json (ALIGNMENT_ENGINE §5.4) next to every reference table in generated/ (git-ignored),
// from the reference units alone: no download, no new source.
// Run: pnpm --filter @hifzai/quran-data build-lookalikes [--out <generated folder>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildLookalikeTable, lookalikeFileName } from './lookalikes.ts';
import type { ReferenceTableData } from './types.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Writes one look-alike file per reference table found
function main(): void {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const outDir = values.out ?? path.join(PACKAGE_DIR, 'generated');
  const references = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((name) => name.startsWith('reference-') && name.endsWith('.json')) : [];
  if (references.length === 0) throw new Error(`No reference table in ${outDir}. Run: pnpm --filter @hifzai/quran-data build-data`);
  for (const name of references) {
    const reference = JSON.parse(fs.readFileSync(path.join(outDir, name), 'utf8')) as ReferenceTableData;
    const table = buildLookalikeTable(reference);
    const target = path.join(outDir, lookalikeFileName(reference.model));
    fs.writeFileSync(target, `${JSON.stringify(table)}\n`);
    const pairs = Object.values(table.stems).reduce((sum, swaps) => sum + swaps.length, 0) / 2;
    console.log(`${path.basename(target)}: ${Object.keys(table.stems).length} stems, ${pairs} look-alike pairs (${table.rule})`);
  }
}

main();
