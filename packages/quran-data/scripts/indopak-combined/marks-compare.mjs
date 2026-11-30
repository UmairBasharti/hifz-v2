// Mark by mark, word by word: QUL's Indo-Pak text (script 59) against the quran.com Indo-Pak text the app ships
// (indopak15.json). Vowel marks, shadda, jazm/sukun, tanwin, the standing zabar, small letters (noon qutni, meem of
// iqlab, small waw/ya) are counted per word; words where the two differ are listed by kind
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const [scriptPath, oursPath] = process.argv.slice(2);
const KINDS = {
  'zabar ـَ': [0x064e], 'zer ـِ': [0x0650], 'pesh ـُ': [0x064f], 'tashdid ـّ': [0x0651], 'jazm/sukun': [0x0652, 0x06e1],
  'do zabar': [0x064b, 0x08f0], 'do zer': [0x064d, 0x08f2], 'do pesh': [0x064c, 0x08f1], 'standing zabar ـٰ': [0x0670],
  'noon qutni ۨ': [0x06e8], 'meem of iqlab ۢ/ۭ': [0x06e2, 0x06ed], 'small waw/ya ۥۦ': [0x06e5, 0x06e6], 'madd ـٓ': [0x0653],
};
const words = new DatabaseSync(scriptPath, { readOnly: true }).prepare('SELECT surah, ayah, word, text FROM words ORDER BY id').all();
const qulByAyah = new Map(); for (const w of words) { const k = `${w.surah}:${w.ayah}`; qulByAyah.set(k, [...(qulByAyah.get(k) ?? []), w.text]); }
const ours = JSON.parse(fs.readFileSync(oursPath, 'utf8'));
const count = (text, cps) => [...text].filter((c) => cps.includes(c.codePointAt(0))).length;
const totals = {}; const diffs = {};
for (const s of ours.surahs) for (const a of s.ayahs) {
  const q = qulByAyah.get(`${s.number}:${a[0]}`); const n = a[1].length;
  const split = q.length === n + 2 ? a[1].findIndex((w) => w[1].includes(' ')) : -1;
  a[1].forEach((w, i) => {
    const qText = split >= 0 && i === split ? q[i] + ' ' + q[i + 1] : q[split >= 0 && i > split ? i + 1 : i];
    for (const [kind, cps] of Object.entries(KINDS)) {
      const mine = count(w[0], cps), theirs = count(qText, cps);
      totals[kind] = totals[kind] ?? [0, 0]; totals[kind][0] += mine; totals[kind][1] += theirs;
      if (mine !== theirs) { diffs[kind] = diffs[kind] ?? []; diffs[kind].push(`${s.number}:${a[0]}:${i + 1} ours ${w[0]} (${mine}) QUL ${qText} (${theirs})`); }
    }
  });
}
console.log('kind: in the app\'s text / in QUL\'s text, words that differ');
for (const kind of Object.keys(KINDS)) console.log(`  ${kind}: ${totals[kind][0]} / ${totals[kind][1]}, ${diffs[kind]?.length ?? 0} words differ${diffs[kind] ? ' e.g. ' + diffs[kind].slice(0, 2).join(' | ') : ''}`);
