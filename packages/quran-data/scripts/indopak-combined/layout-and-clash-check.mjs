// The "best of both" test for the Indo-Pak pages: QUL's text drawn by its own font (signs, rings, numbers, ruku and
// waqf-lazim labels as the font places them), every line fitted as the app fits lines (our indopak-fit rules), the
// sajdah and sakta marks swapped for our readable labels. Every glyph's outline box is checked against every other on
// the same line and on the lines above and below; anything touching is a clash. Writes a report and the laid-out pages
// (for the renderer). Usage: node hybrid.mjs <layout .db> <script .db> <font .ttf> <label> <out .json>
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as harfbuzz from 'file:///D:/HifzAI/hifz-v2/node_modules/harfbuzzjs/dist/index.mjs';

const [layoutPath, scriptPath, fontPath, label, outPath] = process.argv.slice(2);
const WORD_GAP = 0.15, LOOSE_GAP = 0.35, MAX_STRETCH = 1.12, MAX_NARROW = 0.86, FILL_SHARE = 0.99, SHORT_SHARE = 0.8;
const LINE_PITCH = 1.85; // the app's line height, in em of the page's text size
const TOUCH = 0.02; // boxes must overlap by more than this (em) both ways to count as touching
const SIGN_MARGIN = 0.06; // clear space kept between a sign and the next word, as our current build does
const EDGE_TOLERANCE = 0.12; // ink this far past the text area's edge counts as past the edge
const SAJDAH_NUMBER = /[\uF681-\uF693]/g;
const SAKTA_MARK = '\u065A';
const HAFS_SAKTAS = new Set(['36:52:6', '75:27:2', '83:14:2', '18:1:12']);

const face = new harfbuzz.Face(new harfbuzz.Blob(fs.readFileSync(fontPath)));
const font = new harfbuzz.Font(face);
const outlineBoxes = new Map();
// A glyph's outline box in em (x from its pen position, y up from the baseline), or null for an empty glyph
function glyphBox(glyphId) {
  if (outlineBoxes.has(glyphId)) return outlineBoxes.get(glyphId);
  const numbers = (font.glyphToPath(glyphId).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let box = null;
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const x = numbers[i] / face.upem, y = numbers[i + 1] / face.upem;
    box = box === null ? [x, x, y, y] : [Math.min(box[0], x), Math.max(box[1], x), Math.min(box[2], y), Math.max(box[3], y)];
  }
  outlineBoxes.set(glyphId, box);
  return box;
}
// A token shaped: its advance and its glyphs' boxes, x from the token's left edge
function shapeToken(text) {
  const buffer = new harfbuzz.Buffer(); buffer.addText(text); buffer.guessSegmentProperties(); harfbuzz.shape(font, buffer);
  const infos = buffer.getGlyphInfos(), positions = buffer.getGlyphPositions();
  let pen = 0; const boxes = [];
  infos.forEach((info, i) => {
    const p = positions[i]; const b = glyphBox(info.codepoint);
    if (b !== null) boxes.push([(pen + p.xOffset) / face.upem + b[0], (pen + p.xOffset) / face.upem + b[1], p.yOffset / face.upem + b[2], p.yOffset / face.upem + b[3], p.xAdvance === 0]);
    pen += p.xAdvance;
  });
  const advance = pen / face.upem;
  // Room for marks (signs and vowel marks, which take no width) that reach past the word's own width: after it (to its
  // left) and before it (to its right), plus a small margin, so they never touch the next word or leave the line
  const marks = boxes.filter((b) => b[4]);
  const reachLeft = Math.max(0, ...marks.map((b) => -b[0]));
  const reachRight = Math.max(0, ...marks.map((b) => b[1] - advance));
  const padLeft = reachLeft > 0.01 ? reachLeft + SIGN_MARGIN : 0;
  const padRight = reachRight > 0.01 ? reachRight + SIGN_MARGIN : 0;
  return { advance, boxes, padLeft, padRight, width: padRight + advance + padLeft };
}

const layout = new DatabaseSync(layoutPath, { readOnly: true });
const linesPerPage = layout.prepare('SELECT lines_per_page n FROM info').get().n;
const rows = layout.prepare('SELECT * FROM pages ORDER BY page_number, line_number').all();
const words = new DatabaseSync(scriptPath, { readOnly: true }).prepare('SELECT id, surah, ayah, word, location, text FROM words ORDER BY id').all();
const lastOfAyah = new Set(); words.forEach((w, i) => { const next = words[i + 1]; if (!next || next.surah !== w.surah || next.ayah !== w.ayah) lastOfAyah.add(w.id); });

// One token as the combined version draws it: QUL's text, with the sajdah ring and the sakta mark swapped for our labels
function tokenOf(w) {
  let text = w.text; const marks = [];
  if (lastOfAyah.has(w.id) && SAJDAH_NUMBER.test(text)) { text = text.replace(SAJDAH_NUMBER, '') + String.fromCodePoint(0xf500 + w.ayah - 1); marks.push(w.surah === 22 && w.ayah === 77 ? 'sajdah-shafii' : 'sajdah'); }
  SAJDAH_NUMBER.lastIndex = 0;
  if (HAFS_SAKTAS.has(w.location) && text.includes(SAKTA_MARK)) { text = text.replace(SAKTA_MARK, '').replace('ؔ', ''); marks.push('sakta'); }
  if (text.includes('\uF651')) { text = text.replace('\uF651', ''); marks.push('lazim'); }
  return { id: w.id, location: w.location, end: lastOfAyah.has(w.id), text: text.trim(), marks, ...shapeToken(text.trim()) };
}

// The lines of words with their tokens, then each line fitted and placed
const pages = new Map();
for (const row of rows) {
  const page = pages.get(row.page_number) ?? []; pages.set(row.page_number, page);
  if (row.line_type !== 'ayah') { page.push({ line: row.line_number, type: row.line_type, surah: row.surah_number }); continue; }
  const tokens = []; for (let id = row.first_word_id; id <= row.last_word_id; id++) tokens.push(tokenOf(words[id - 1]));
  page.push({ line: row.line_number, type: 'ayah', centred: row.is_centered === 1, tokens });
}
const naturals = [];
for (const page of pages.values()) for (const line of page) if (line.type === 'ayah' && !line.centred) naturals.push(line.tokens.reduce((t, k) => t + k.width, 0) + (line.tokens.length - 1) * WORD_GAP);
naturals.sort((a, b) => a - b);
const nominal = Math.round(naturals[Math.floor(naturals.length / 2)] * 1.04 * 10) / 10;

// The app's fit (indopak-fit.ts) in em at the page's text size: the row's width, the gap, and the stretch
function fit(line) {
  const ink = line.tokens.reduce((t, k) => t + k.width, 0); const gaps = line.tokens.length - 1;
  const natural = ink + gaps * WORD_GAP;
  if (line.centred && natural < nominal * SHORT_SHARE) return { gap: WORD_GAP, scale: 1, width: natural, size: 1 };
  const loosest = natural + gaps * (LOOSE_GAP - WORD_GAP);
  let scale = 1;
  if (loosest < nominal) scale = Math.min(MAX_STRETCH, nominal / loosest);
  else if (natural > nominal * FILL_SHARE) scale = (nominal * FILL_SHARE) / natural;
  if (scale >= MAX_NARROW) return { gap: (nominal / scale - ink) / Math.max(1, gaps), scale, width: nominal / scale, size: 1 };
  return { gap: WORD_GAP, scale: MAX_NARROW, width: (nominal * FILL_SHARE) / MAX_NARROW / ((nominal * FILL_SHARE) / natural / MAX_NARROW), size: ((nominal * FILL_SHARE) / natural) / MAX_NARROW };
}

// Every glyph box of a line in page coordinates (em; x from the right edge of the text area, leftwards; y up from the
// line's baseline), after the fit
function placedBoxes(line) {
  const f = line.fit; let right = (nominal + f.width * f.scale * f.size) / 2; // centred row, scaled about its middle
  const boxes = [];
  line.tokens.forEach((k, index) => {
    const left = right - (k.padRight + k.advance) * f.scale * f.size;
    for (const b of k.boxes) boxes.push({ token: index, mark: b[4], x0: left + b[0] * f.scale * f.size, x1: left + b[1] * f.scale * f.size, y0: b[2] * f.size, y1: b[3] * f.size });
    right = left - (k.padLeft + f.gap) * f.scale * f.size;
  });
  return boxes;
}

const clashes = []; let shrunk = 0, lineCount = 0, overflow = 0;
const touching = (a, b, dy = 0) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > TOUCH && Math.min(a.y1, b.y1 + dy) - Math.max(a.y0, b.y0 + dy) > TOUCH;
for (const [pageNumber, page] of pages) {
  const placed = new Map();
  for (const line of page) {
    if (line.type !== 'ayah') continue;
    line.fit = fit(line); lineCount++; if (line.fit.size < 1) shrunk++;
    const boxes = placedBoxes(line); placed.set(line.line, boxes);
    if (boxes.some((b) => b.x0 < -EDGE_TOLERANCE || b.x1 > nominal + EDGE_TOLERANCE)) { overflow++; clashes.push({ page: pageNumber, line: line.line, kind: 'past the edge', what: '' }); }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.token !== b.token && (a.mark || b.mark) && touching(a, b)) { clashes.push({ page: pageNumber, line: line.line, kind: 'a sign touches another word', what: `${line.tokens[a.token].location} / ${line.tokens[b.token].location}` }); i = boxes.length; break; }
    }
  }
  for (const [lineNumber, boxes] of placed) {
    const below = placed.get(lineNumber + 1); if (below === undefined) continue;
    const hit = boxes.find((a) => below.find((b) => touching(a, b, -LINE_PITCH)));
    if (hit) clashes.push({ page: pageNumber, line: lineNumber, kind: 'touches the line below', what: '' });
  }
}
const byKind = {}; for (const c of clashes) byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
const pagesWithClashes = new Map(); for (const c of clashes) pagesWithClashes.set(c.page, (pagesWithClashes.get(c.page) ?? 0) + 1);
console.log(`${label}: ${pages.size} pages × ${linesPerPage}, ${lineCount} lines of words, text size for ${nominal} em, ${shrunk} lines drawn smaller; clashes: ${clashes.length} ${JSON.stringify(byKind)} on ${pagesWithClashes.size} pages`);
console.log('  worst pages:', JSON.stringify([...pagesWithClashes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)));
console.log('  sample:', clashes.slice(0, 6).map((c) => `p${c.page} l${c.line} ${c.kind} ${c.what}`).join(' | '));
fs.writeFileSync(outPath, JSON.stringify({ nominal, linesPerPage, clashes, pages: [...pages.entries()].map(([page, lines]) => ({ page, lines: lines.map((l) => (l.type === 'ayah' ? { line: l.line, type: l.type, fit: l.fit, tokens: l.tokens.map((k) => ({ text: k.text, marks: k.marks, end: k.end, location: k.location, padLeft: k.padLeft, padRight: k.padRight })) } : l)) })) }));
