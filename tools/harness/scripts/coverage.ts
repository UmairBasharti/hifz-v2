// Run from tools/harness: node scripts/coverage.ts [--out <file>]
// How much of each recitation the engine follows: for every saved take with a known range (the RetaSy clips by their
// manifest, the owner's and family takes by the table below), the share of the range's words the Tracker revealed in
// read-along, and the words it marked (skipped, different, added) or left grey. A low share on a correct recitation is
// a learner the app cannot follow (owner, 2026-11-29: a family member's Al-'Asr was not followed at all)
import fs from 'node:fs';
import { evaluateTake } from '../src/commands/evaluate.ts';

type Clip = { run: string; range: string; label: string; group: string };
type Row = Clip & { words: number; revealed: number; skipped: number; wrong: number; added: number; red: number; amber: number; unclear: number };

// The owner's and family takes, with the ayahs recited in each (all correct recitations)
const OWN_TAKES: Clip[] = [
  { run: 'father-ikhlas', range: '112', label: 'correct', group: 'family' },
  { run: 'family-asr', range: '103', label: 'correct', group: 'family' },
  { run: 'phone-replay-asr', range: '103', label: 'correct', group: 'family (laptop speaker to phone)' },
  { run: 'four-quls', range: '109,112-114', label: 'correct', group: 'owner' },
  { run: 'baqarah-285-286', range: '2:285-286', label: 'correct', group: 'owner' },
  { run: 'jumuah', range: '62', label: 'correct', group: 'owner' },
  { run: 'kahf-1-20', range: '18:1-20', label: 'correct', group: 'owner' },
  { run: 'mulk-1c', range: '67', label: 'correct', group: 'owner' },
  { run: 'yasin-1d', range: '36:1-12', label: 'correct', group: 'owner' },
];

// Every clip of the RetaSy sample, by its manifest
function retasyClips(): Clip[] {
  const manifest = JSON.parse(fs.readFileSync('../../recordings/retasy/manifest.json', 'utf8')) as { run: string; ayah: string; label: string }[];
  return manifest.map((clip) => {
    const [surah, ayah] = clip.ayah.split(':');
    return { run: clip.run, range: `${surah}:${ayah}-${ayah}`, label: clip.label, group: 'retasy' };
  });
}

// One take's coverage and marks at Standard
function measure(clip: Clip): Row | null {
  if (!fs.existsSync(`out/runs/${clip.run}.json`)) return null;
  const evaluation = evaluateTake({ runName: clip.run, range: clip.range });
  const tracker = evaluation.tracker as Record<string, unknown>;
  const count = (name: string) => (Array.isArray(tracker[name]) ? (tracker[name] as unknown[]).length : 0);
  const standard = evaluation.reports.find((report) => report.strictness === 'standard');
  return {
    ...clip,
    words: Number(tracker['wordsInRange'] ?? 0),
    revealed: Number(tracker['revealed'] ?? 0),
    skipped: count('skipped'),
    wrong: count('wrong'),
    added: count('added'),
    red: standard?.red ?? 0,
    amber: standard?.amber ?? 0,
    unclear: standard?.unclear ?? 0,
  };
}

const outIndex = process.argv.indexOf('--out');
const rows = [...OWN_TAKES, ...retasyClips()].map(measure).filter((row): row is Row => row !== null);
const groups = new Map<string, Row[]>();
for (const row of rows) groups.set(`${row.group} ${row.label}`, [...(groups.get(`${row.group} ${row.label}`) ?? []), row]);
for (const [group, members] of groups) {
  const words = members.reduce((sum, row) => sum + row.words, 0);
  const revealed = members.reduce((sum, row) => sum + Math.min(row.revealed, row.words), 0);
  const under = members.filter((row) => row.revealed < row.words * 0.8).length;
  const marks = members.reduce((sum, row) => sum + row.skipped + row.wrong + row.added + row.red, 0);
  console.log(`${group.padEnd(44)} takes ${String(members.length).padStart(3)} · words followed ${revealed}/${words} (${Math.round((revealed / Math.max(1, words)) * 100)}%) · takes under 80% ${under} · marks (skipped, different, added, red) ${marks}`);
}
console.log('\nCorrect takes followed under 80%:');
for (const row of rows.filter((row) => row.label === 'correct' && row.revealed < row.words * 0.8)) {
  console.log(`  ${row.run.padEnd(24)} ${row.range.padEnd(12)} ${row.revealed}/${row.words} · skipped ${row.skipped} · different ${row.wrong} · red ${row.red} · amber ${row.amber}`);
}
if (outIndex > 0) fs.writeFileSync(process.argv[outIndex + 1] ?? 'out/coverage.json', JSON.stringify(rows, null, 1));
