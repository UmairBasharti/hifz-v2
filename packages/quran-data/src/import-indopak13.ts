// Imports, once, the Indo-Pak 13-line layouts the owner downloaded from QUL (MUSHAF_DATA §6.1) into
// packages/quran-data/cache/indopak13/<edition>/ (git-ignored), so build-app-data runs from the cache like the other
// sources. Two editions: the Qudratullah Company's (849 pages, QUL layout 236) and the Taj Company's (847 pages, QUL
// layout 313). Each edition's folder holds:
//   lines.json     every line of the edition's pages: page, line, type (ayah, surah_name, basmallah), centred or not, the
//                  ids of its first and last word, and the surah of a header line
//   manifest.json  each input file with its QUL page and SHA-256
// and cache/indopak13/script.json holds every word of "Indopak Nastaleeq script - Word by Word" (QUL script 59): its id,
// its place "s:a:w" and its text as QUL's Indo-Pak font draws it (signs, rings, numbers and special shapes written with
// the font's private codes; each ayah has its words and then its ayah-end marker; every QUL script and layout shares
// these ids). Every Indo-Pak Mushaf, the 15-line too, is drawn from this text (MUSHAF_DATA §6.3)
// The QUL files are read with node:sqlite, never run. Run:
//   pnpm --filter @hifzai/quran-data import-indopak13 [--qudratullah <.db>] [--taj <.db>] [--script <script .db>]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INDOPAK13_CACHE = path.join(PACKAGE_DIR, 'cache', 'indopak13');
const DOWNLOADS = 'D:\\HifzAI\\downloads\\qul';
const DEFAULT_SCRIPT = path.join(DOWNLOADS, 'script59', 'indopak-nastaleeq.db');
const SCRIPT_PAGE = 'https://qul.tarteel.ai/resources/quran-script/59';
const LINES_PER_PAGE = 13;

// The two Indo-Pak 13-line editions, by the publisher printed on the cover
export type Indopak13Edition = 'qudratullah' | 'taj';

// Each edition's QUL layout: where the owner's download is, its QUL page, and its page count
const EDITIONS: Record<Indopak13Edition, { layout: string; url: string; pages: number }> = {
  qudratullah: { layout: path.join(DOWNLOADS, 'layout13', 'indopak-13-lines-layout-qudratullah.db'), url: 'https://qul.tarteel.ai/resources/mushaf-layout/236', pages: 849 },
  taj: { layout: path.join(DOWNLOADS, 'taj13', 'indopak-13-lines-taj-company.db'), url: 'https://qul.tarteel.ai/resources/mushaf-layout/313', pages: 847 },
};

export const INDOPAK13_EDITIONS = Object.keys(EDITIONS) as Indopak13Edition[];

// One line of the layout: [page, line, type, centred (1) or not (0), first word id, last word id, surah of a header]
export type Indopak13Line = [number, number, string, number, number | null, number | null, number | null];

// One word of the script: [id, "s:a:w", text]
export type Indopak13Word = [number, string, string];

// A row of the layout's pages table (empty cells come as '')
interface LayoutRow {
  page_number: number;
  line_number: number;
  line_type: string;
  is_centered: number;
  first_word_id: number | string;
  last_word_id: number | string;
  surah_number: number | string;
}

// Reads the script's word ids once and each edition's layout, checks them, and writes each edition's cache folder
function main(): void {
  const { values } = parseArgs({ options: { qudratullah: { type: 'string' }, taj: { type: 'string' }, script: { type: 'string' } } });
  const scriptPath = values.script ?? DEFAULT_SCRIPT;
  requireFile(scriptPath);
  const words = readWords(scriptPath);
  fs.mkdirSync(INDOPAK13_CACHE, { recursive: true });
  fs.writeFileSync(path.join(INDOPAK13_CACHE, 'script.json'), JSON.stringify(words));
  for (const edition of INDOPAK13_EDITIONS) importEdition(edition, values[edition] ?? EDITIONS[edition].layout, words, scriptPath);
}

// One edition: its lines checked against the word ids, then lines, words and manifest written to its folder
function importEdition(edition: Indopak13Edition, layoutPath: string, words: Indopak13Word[], scriptPath: string): void {
  requireFile(layoutPath);
  const lines = readLines(layoutPath, EDITIONS[edition].pages);
  checkLineWordIds(lines, words);
  const folder = path.join(INDOPAK13_CACHE, edition);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'lines.json'), JSON.stringify(lines));
  fs.rmSync(path.join(folder, 'words.json'), { force: true });
  const manifest = [
    { file: path.basename(layoutPath), url: EDITIONS[edition].url, sha256: sha256Of(layoutPath) },
    { file: path.basename(scriptPath), url: SCRIPT_PAGE, sha256: sha256Of(scriptPath) },
  ];
  fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Indo-Pak 13-line (${edition}): ${lines.length} lines on ${EDITIONS[edition].pages} pages, ${words.length} words → ${path.relative(process.cwd(), folder)}`);
}

// Stops with a clear message when a downloaded file is not there
function requireFile(file: string): void {
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Download it from QUL (MUSHAF_DATA §6.1) or pass its path (--qudratullah, --taj, --script)`);
}

// The layout's lines in page and line order, refused unless it has the edition's page count and 13 lines a page
function readLines(layoutPath: string, pageCount: number): Indopak13Line[] {
  const database = new DatabaseSync(layoutPath, { readOnly: true });
  const info = database.prepare('SELECT number_of_pages AS pages, lines_per_page AS lines FROM info').get() as { pages: number; lines: number } | undefined;
  if (info?.pages !== pageCount || info.lines !== LINES_PER_PAGE) {
    throw new Error(`${layoutPath} is not the expected 13-line layout of ${pageCount} pages (it has ${info?.pages} pages of ${info?.lines} lines)`);
  }
  const rows = database.prepare('SELECT * FROM pages ORDER BY page_number, line_number').all() as unknown as LayoutRow[];
  database.close();
  return rows.map((row) => [row.page_number, row.line_number, row.line_type, row.is_centered, idOrNull(row.first_word_id), idOrNull(row.last_word_id), idOrNull(row.surah_number)]);
}

// The script's word ids, places and texts in id order, refused unless the ids run 1, 2, 3… without a gap
function readWords(scriptPath: string): Indopak13Word[] {
  const database = new DatabaseSync(scriptPath, { readOnly: true });
  const rows = database.prepare('SELECT id, location, text FROM words ORDER BY id').all() as unknown as { id: number; location: string; text: string }[];
  database.close();
  rows.forEach((row, index) => {
    if (row.id !== index + 1) throw new Error(`${scriptPath}: word ids are not 1, 2, 3… (id ${row.id} at row ${index + 1})`);
  });
  return rows.map((row) => [row.id, row.location, row.text]);
}

// Every ayah line names word ids that exist, and the lines together cover every word exactly once, in order
function checkLineWordIds(lines: Indopak13Line[], words: Indopak13Word[]): void {
  let expected = 1;
  for (const [page, line, type, , first, last] of lines) {
    if (type !== 'ayah') continue;
    if (first !== expected || last === null || last < first) throw new Error(`Page ${page} line ${line}: words ${first}–${last}, expected to start at ${expected}`);
    expected = last + 1;
  }
  if (expected !== words.length + 1) throw new Error(`The layout's lines cover words 1–${expected - 1} of ${words.length}`);
}

// A cell as a number, or null when it is empty
function idOrNull(value: number | string): number | null {
  return typeof value === 'number' ? value : null;
}

// The SHA-256 of a file, as hex
function sha256Of(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Runs only as a script, so the build can import the cache path and types
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
