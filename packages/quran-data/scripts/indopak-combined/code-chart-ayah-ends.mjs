// A chart of every private-use code in QUL's script 59 words (not ayah ends), each with its count, one example word as
// QUL draws it, and the same word in the app's text, to see what each code draws
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const [scriptPath, oursPath, outPath] = process.argv.slice(2);
const words = new DatabaseSync(scriptPath, { readOnly: true }).prepare('SELECT id, surah, ayah, word, text FROM words ORDER BY id').all();
const last = new Set(); words.forEach((w, i) => { const n = words[i + 1]; if (!n || n.surah !== w.surah || n.ayah !== w.ayah) last.add(w.id); });
const ours = JSON.parse(fs.readFileSync(oursPath, 'utf8'));
const ourWord = (s, a) => { const ay = ours.surahs[s - 1]?.ayahs[a - 1]; return ay ? (ay[7] || '-') + ' | ' + (ay[4] ? 'ruku end' : '') : ''; };
const codes = new Map();
for (const w of words) { if (!last.has(w.id)) continue; for (const c of w.text) { const cp = c.codePointAt(0); if (cp < 0xe000 || (cp >= 0xf500 && cp <= 0xf61d)) continue; const e = codes.get(cp) ?? { count: 0, examples: [] }; e.count++; if (e.examples.length < 2) e.examples.push(w); codes.set(cp, e); } }
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let rows = '';
for (const [cp, e] of [...codes.entries()].sort((a, b) => b[1].count - a[1].count)) {
  const ex = e.examples.map((w) => `<td class="q">${esc(w.text)}</td><td class="o">${esc(ourWord(w.surah, w.ayah))}</td><td class="k">${w.surah}:${w.ayah}:${w.word}</td>`).join('');
  rows += `<tr><td class="c">U+${cp.toString(16).toUpperCase()}<br>×${e.count}</td><td class="g">${String.fromCodePoint(cp)}</td>${ex}</tr>`;
}
fs.writeFileSync(outPath, `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:IP;src:url('indopak.ttf')} body{margin:8px;font:12px sans-serif} td{border-bottom:1px solid #ddd;padding:2px 8px} .g,.q,.o{font-family:IP;font-size:30px;direction:rtl} .o{color:#06c;font-size:16px} .k{color:#888}</style>
<table><tr><th>code</th><th>alone</th><th>QUL word</th><th>app: signs, ruku</th><th></th><th>QUL word</th><th>app: signs, ruku</th><th></th></tr>${rows}</table>`);
console.log(codes.size, 'codes');
