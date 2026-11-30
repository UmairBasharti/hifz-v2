// Run from tools/harness: node scripts/levels-tempos.ts
// Marks per level and speed on the owner's correct takes, and whether the planted mistakes are marked
import { evaluateTake } from '../src/commands/evaluate.ts';

const correct: [string, string][] = [['take-20261119-170314', '105-114'], ['baqarah-285-286', '2:285-286'], ['four-quls', '112-114,109'], ['kahf-1-20', '18:1-20'], ['kahf-medium-speed', '18:1-12'], ['kahf-fast', '18:1-12'], ['jumuah', '62']];
const planted: { run: string; range: string; swap?: string[]; words: string[] }[] = [
  { run: 'kahf-1-20', range: '18:1-20', swap: ['18:2:10'], words: ['18:2:10'] },
  { run: 'jumuah', range: '62', swap: ['62:8:18'], words: ['62:8:18'] },
  { run: 'splice-slip-again', range: '18:1-13', words: ['18:12:2'] },
];
const mean = (values: number[]) => (values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length);
for (const tempo of ['auto', 'hadr', 'tadwir', 'tahqiq'] as const) {
  const totals: Record<string, { red: number; amber: number; grey: number }> = { lenient: { red: 0, amber: 0, grey: 0 }, standard: { red: 0, amber: 0, grey: 0 }, strict: { red: 0, amber: 0, grey: 0 } };
  let words = 0;
  let trackerMarks = 0;
  const delays: number[] = [];
  for (const [run, range] of correct) {
    const evaluation = evaluateTake({ runName: run, range, tempo });
    for (const report of evaluation.reports) {
      const total = totals[report.strictness];
      if (total === undefined) continue;
      total.red += report.red;
      total.amber += report.amber;
      total.grey += report.unclear;
    }
    words += evaluation.reports[0]?.scoredWords ?? 0;
    for (const name of ['wrong', 'added', 'skipped']) {
      const value = evaluation.tracker[name];
      if (Array.isArray(value)) trackerMarks += value.length;
    }
    delays.push(...evaluation.live.delaysMs);
  }
  const caught = planted.map((take) => {
    const evaluation = evaluateTake({ runName: take.run, range: take.range, tempo, ...(take.swap === undefined ? {} : { swap: take.swap }) });
    return take.words.map((key) => `${key}=${evaluation.live.liveVerdicts[key] ?? '-'}`).join(' ');
  });
  const levels = Object.entries(totals).map(([level, total]) => `${level} red ${total.red} amber ${total.amber} grey ${total.grey}`).join(' | ');
  console.log(`${tempo.padEnd(7)} ${words} words · ${levels} · tracker marks ${trackerMarks} · mark delay ${(mean(delays) / 1000).toFixed(1)} s · planted: ${caught.join(' ')}`);
}
