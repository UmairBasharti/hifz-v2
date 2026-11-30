# Indo-Pak combined version: test tools (prototype, 2026-11-28)

Tools from the test of the "combined" Indo-Pak pages (MUSHAF_DATA §6.3): QUL's Indo-Pak text drawn by its own font, with
our line fitting and our readable labels. Not part of the build; they read the owner's QUL downloads
(`D:\HifzAI\downloads\qul\`, see MUSHAF_DATA §6.1) with node:sqlite and need `harfbuzzjs` (installed at the workspace root).

| Tool | What it does |
|---|---|
| `layout-and-clash-check.mjs <layout.db> <script.db> <font.ttf> <label> <out.json>` | Lays out every line as the app would (our fit rules, room for signs), swaps the sajdah, sakta and وقف لازم marks for our labels, and checks every glyph box: a sign touching another word, ink past the text area, a line touching the next. Writes the laid-out pages |
| `render-pages.mjs <out.json> <page.html> <title> <page>…` | Draws pages of that output as HTML (put the Indo-Pak font beside it as `indopak.ttf`); screenshot them with headless Chrome, which shapes text with HarfBuzz as Android does |
| `code-chart-words.mjs`, `code-chart-ayah-ends.mjs <script.db> <indopak15.json> <chart.html>` | A chart of every private-use code QUL's text uses inside words / at ayah ends, with examples beside the app's text |
| `marks-compare.mjs <script.db> <indopak15.json>` | Counts every kind of mark (zabar, zer, pesh, tashdīd, jazm, tanwīn, standing zabar, noon qutni, meem of iqlab, madd) word by word in both texts |
| `line-evenness.mjs <layout.db> <script.db> <font.ttf> <label>` | How evenly a layout's lines come out in a text and font, before any fitting |

Example (from this folder's parent):

```
node scripts/indopak-combined/layout-and-clash-check.mjs D:\HifzAI\downloads\qul\taj13\indopak-13-lines-taj-company.db D:\HifzAI\downloads\qul\script59\indopak-nastaleeq.db D:\HifzAI\downloads\qul\font242\font.ttf "13-line Taj" taj.json
```
