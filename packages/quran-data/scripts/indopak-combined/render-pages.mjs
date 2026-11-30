// Draws pages of a combined layout (hybrid.mjs output) the way the app would: each line a row of the fitted width, its
// words with the fitted gap, stretched or narrowed to the text area; our readable sajdah and sakta labels over the marks
// Usage: node render-hybrid.mjs <hybrid .json> <out .html> <title> <page>…
import fs from 'node:fs';
const [jsonPath, outPath, title, ...pageArgs] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const WIDTH = 380; const em = WIDTH / data.nominal; const pitch = em * 1.85;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let body = '';
for (const pageNumber of pageArgs.map(Number)) {
  const page = data.pages.find((p) => p.page === pageNumber);
  const flagged = new Set(data.clashes.filter((c) => c.page === pageNumber).map((c) => c.line));
  body += `<div class="page"><div class="num">${title} · page ${pageNumber}</div>`;
  for (let n = 1; n <= data.linesPerPage; n++) {
    const line = page.lines.find((l) => l.line === n);
    const mark = flagged.has(n) ? '<span class="flag">●</span>' : '';
    if (line === undefined) { body += `<div class="line"></div>`; continue; }
    if (line.type === 'surah_name') { body += `<div class="line head">[ surah ${line.surah} ]</div>`; continue; }
    if (line.type === 'basmallah') { body += `<div class="line"><div class="row center">${esc('بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِیْمِ')}</div></div>`; continue; }
    const f = line.fit;
    const tokens = line.tokens.map((t) => {
      const labels = t.marks.map((m) => (m === 'lazim' ? '<span class="lab lazim">وقف لازم</span>' : m === 'sakta' ? '<span class="lab above">سکتہ</span>' : `<span class="lab above">السجدة</span>${m === 'sajdah-shafii' ? '<span class="lab below">عند الشافعي</span>' : ''}`)).join('');
      return `<span class="tok" style="margin-left:${(t.padLeft * em).toFixed(2)}px; margin-right:${(t.padRight * em).toFixed(2)}px">${esc(t.text)}${labels}</span>`;
    }).join('');
    body += `<div class="line">${mark}<div class="row" style="width:${(f.width * em).toFixed(1)}px; column-gap:${(f.gap * em).toFixed(2)}px; transform: scaleX(${f.scale.toFixed(4)}); font-size:${(em * f.size).toFixed(2)}px">${tokens}</div></div>`;
  }
  body += '</div>';
}
fs.writeFileSync(outPath, `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: IP; src: url('indopak.ttf'); }
body { margin: 0; background: #fff; display: flex; flex-wrap: wrap; gap: 14px; padding: 12px; }
.page { width: ${WIDTH}px; padding: 10px 14px; border: 1px solid #ccc; }
.num { font: 12px sans-serif; color: #888; text-align: center; margin-bottom: 4px; }
.line { position: relative; height: ${pitch.toFixed(1)}px; display: flex; justify-content: center; align-items: center; }
.row { display: flex; flex-direction: row; justify-content: space-between; white-space: nowrap; font-family: IP; font-size: ${em.toFixed(2)}px; line-height: ${pitch.toFixed(1)}px; direction: rtl; }
.row.center { justify-content: center; }
.tok { position: relative; }
.lab { position: absolute; left: 50%; transform: translateX(-50%); font-family: IP; font-size: 0.36em; line-height: 1; white-space: nowrap; }
.lab.above { top: 0.05em; } .lab.below { bottom: 0.1em; } .lab.lazim { left: 0; transform: none; bottom: 0.12em; font-size: 0.3em; }
.head { font: 13px sans-serif; color: #999; }
.flag { position: absolute; left: -12px; color: #d33; font-size: 9px; }
</style></head><body>${body}</body></html>`);
