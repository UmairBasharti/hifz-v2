import fs from 'node:fs';
import path from 'node:path';

// The harness package folder (tools/harness), whichever folder the command was started from
export const HARNESS_DIR = path.resolve(import.meta.dirname, '..');

// Where every command writes its reports (git-ignored)
export const OUTPUT_DIR = path.join(HARNESS_DIR, 'out');

// The Quran text the data build downloads (pnpm --filter @hifzai/quran-data fetch-quran-text), in the shape v1 cached
export const DEFAULT_QURAN_DATA = path.resolve(HARNESS_DIR, '..', '..', 'packages', 'quran-data', 'cache', 'quran-text', 'quran_data.json');

// Resolves a path the user typed against the folder they ran pnpm from, not the harness folder
export function resolveUserPath(typedPath: string): string {
  const startFolder = process.env.INIT_CWD ?? process.cwd();
  return path.resolve(startFolder, typedPath);
}

// Writes a value as pretty-printed JSON, creating the folder if needed
export function writeJsonFile(filePath: string, value: unknown): void {
  writeTextFile(filePath, JSON.stringify(value, null, 2) + '\n');
}

// Writes text as UTF-8, creating the folder if needed
export function writeTextFile(filePath: string, text: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, 'utf8');
}

// Shows a path relative to the harness folder when it is inside it, so console output stays short
export function displayPath(filePath: string): string {
  const relative = path.relative(HARNESS_DIR, filePath);
  return relative.startsWith('..') ? filePath : relative;
}
