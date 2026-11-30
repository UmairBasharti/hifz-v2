// Run from tools/harness: node scripts/retasy-eval.ts (after python -I scripts/fetch-retasy.py and transcribing the clips)
// The engine on the RetaSy sample (crowdsourced phone recitations, labelled correct / in_correct): per level, how many
// clips get any visible mark (red, amber, a different, skipped or added word), the leaderboard's unit (per ayah)
import fs from 'node:fs';
import { evaluateTake } from '../src/commands/evaluate.ts';

const manifest = JSON.parse(fs.readFileSync('../../recordings/retasy/manifest.json', 'utf8')) as { run: string; ayah: string; label: string; country: string }[];
type Tally = { clips: number; red: number; amber: number; tracker: number; anyMark: number; grey: number };
const empty = (): Tally => ({ clips: 0, red: 0, amber: 0, tracker: 0, anyMark: 0, grey: 0 });
const tallies: Record<string, Tally> = {};
const examples: string[] = [];
for (const clip of manifest) {
  if (!fs.existsSync(`out/runs/${clip.run}.json`)) continue;
  const [surah, ayah] = clip.ayah.split(':');
  const evaluation = evaluateTake({ runName: clip.run, range: `${surah}:${ayah}-${ayah}` });
  const trackerMarks = ['wrong', 'skipped', 'added'].reduce((sum, name) => {
    const value = evaluation.tracker[name];
    return sum + (Array.isArray(value) ? value.length : 0);
  }, 0);
  for (const report of evaluation.reports) {
    const key = `${clip.label} ${report.strictness}`;
    const tally = tallies[key] ?? empty();
    tally.clips++;
    if (report.red > 0) tally.red++;
    if (report.amber > 0) tally.amber++;
    if (trackerMarks > 0) tally.tracker++;
    if (report.red > 0 || report.amber > 0 || trackerMarks > 0) tally.anyMark++;
    if (report.unclear > 0) tally.grey++;
    tallies[key] = tally;
    if (clip.label === 'correct' && report.strictness === 'standard' && (report.red > 0 || trackerMarks > 0) && examples.length < 12) {
      examples.push(`${clip.run} ${clip.ayah} (${clip.country}): red ${report.redWords.map((word) => `${word.wordKey} ${word.findings.join('; ')}`).join(' | ')} · tracker ${JSON.stringify({ wrong: evaluation.tracker['wrong'], skipped: evaluation.tracker['skipped'], added: evaluation.tracker['added'] })}`);
    }
  }
}
for (const [key, tally] of Object.entries(tallies)) {
  const share = (count: number) => `${count} (${Math.round((count / Math.max(1, tally.clips)) * 100)} of 100)`;
  console.log(`${key.padEnd(22)} clips ${tally.clips} · any mark ${share(tally.anyMark)} · red ${share(tally.red)} · amber ${share(tally.amber)} · word marks ${share(tally.tracker)} · grey ${share(tally.grey)}`);
}
console.log('\nCorrect clips marked at Standard (red or a word mark):');
for (const line of examples) console.log(`  ${line}`);
