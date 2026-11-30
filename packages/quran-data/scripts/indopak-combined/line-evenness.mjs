// How evenly a QUL layout's lines come out when drawn with a script's own text and a font: each ayah line shaped whole
// (words joined by spaces); reports the spread of line widths. A font made for its layout (like the Madani QCF fonts)
// gives lines within about 1% of each other
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as harfbuzz from 'file:///D:/HifzAI/hifz-v2/node_modules/harfbuzzjs/dist/index.mjs';
const [layoutPath, scriptPath, fontPath, label] = process.argv.slice(2);
const face = new harfbuzz.Face(new harfbuzz.Blob(fs.readFileSync(fontPath)));
const font = new harfbuzz.Font(face);
const width = (text) => { const b = new harfbuzz.Buffer(); b.addText(text); b.guessSegmentProperties(); harfbuzz.shape(font, b); return b.getGlyphPositions().reduce((t, p) => t + p.xAdvance, 0) / face.upem; };
const text = new Map(new DatabaseSync(scriptPath, { readOnly: true }).prepare('SELECT id, text FROM words').all().map((w) => [w.id, w.text]));
const rows = new DatabaseSync(layoutPath, { readOnly: true }).prepare("SELECT page_number, line_number, is_centered, first_word_id f, last_word_id l FROM pages WHERE line_type = 'ayah' AND is_centered = 0").all();
const widths = rows.map((r) => { const ws = []; for (let id = r.f; id <= r.l; id++) ws.push(text.get(id)); return width(ws.join(' ')); }).sort((a, b) => a - b);
const median = widths[Math.floor(widths.length / 2)];
const share = (tolerance) => ((widths.filter((w) => Math.abs(w / median - 1) <= tolerance).length / widths.length) * 100).toFixed(0);
console.log(`${label}: ${widths.length} full lines, median ${median.toFixed(2)} em; within ±2%: ${share(0.02)}%, ±5%: ${share(0.05)}%, ±13%: ${share(0.13)}%; narrowest ${widths[0].toFixed(2)}, widest ${widths.at(-1).toFixed(2)}`);
