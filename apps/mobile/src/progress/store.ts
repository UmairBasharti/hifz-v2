// The progress store on the phone (progress-model.ts): one JSON file in the app's own storage, read once at start and
// written after each change, first beside it and then moved over it, so a write cut off part-way never leaves half a
// file. A file that cannot be read is kept aside under another name, never overwritten. Nothing leaves the phone until
// accounts (Stage 6)
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { emptyProgress, readProgress, sessionRecord, withBookmark, withoutBookmark, withSession, withSessionMemory } from './progress-model';
import type { Progress, SessionInput } from './progress-model';

const FOLDER = new Directory(Paths.document, 'progress');
const FILE_NAME = 'progress.json';
const PENDING_NAME = 'progress.json.new';

let progress: Progress = emptyProgress();
const listeners = new Set<() => void>();

// Reads the saved progress once at start (or the copy a cut-off write left beside it); nothing saved means a fresh start
export async function loadProgress(): Promise<void> {
  try {
    const saved = new File(FOLDER, FILE_NAME);
    const pending = new File(FOLDER, PENDING_NAME);
    const source = saved.exists ? saved : pending.exists ? pending : null;
    if (source !== null) progress = readOrKeepAside(source, await source.text());
  } catch (error) {
    console.warn(`Reading the progress failed, starting afresh: ${error instanceof Error ? error.message : String(error)}`);
  }
  notify();
}

// The progress in a file's text; when it cannot be read, the file is kept aside for the developer and progress starts
// afresh
function readOrKeepAside(file: File, text: string): Progress {
  const read = readProgress(parseOrNull(text));
  if (read !== null) return read;
  const aside = `progress-unreadable-${Date.now()}.json`;
  console.warn(`The progress file could not be read; it was kept as ${aside} and progress starts afresh`);
  file.moveSync(new File(FOLDER, aside));
  return emptyProgress();
}

// JSON text as a value, or null when it is not JSON
function parseOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// The progress, re-rendering the screen when it changes
export function useProgress(): Progress {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => progress,
  );
}

// The progress, outside React
export function currentProgress(): Progress {
  return progress;
}

// Records a finished (or left part-way) session
export function recordSession(input: Omit<SessionInput, 'id'>): void {
  const withId = { ...input, id: newId() };
  change(withSessionMemory(withSession(progress, sessionRecord(withId)), withId));
}

// Bookmarks an ayah ("2:255")
export function addBookmark(ayah: string): void {
  change(withBookmark(progress, ayah, Date.now(), newId()));
}

// Removes a bookmark
export function removeBookmark(id: string): void {
  change(withoutBookmark(progress, id));
}

// Replaces the progress, tells the screens and saves it
function change(next: Progress): void {
  if (next === progress) return;
  progress = next;
  notify();
  save();
}

// Writes the progress beside the saved file, then moves it over it; a failed write only costs this change
function save(): void {
  try {
    FOLDER.create({ intermediates: true, idempotent: true });
    const pending = new File(FOLDER, PENDING_NAME);
    pending.writeSync(JSON.stringify(progress));
    pending.moveSync(new File(FOLDER, FILE_NAME), { overwrite: true });
  } catch (error) {
    console.warn(`Saving the progress failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Tells every screen the progress changed
function notify(): void {
  listeners.forEach((listener) => listener());
}

// A record's id, unique on this phone and, with accounts, across phones (time, then random letters)
function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
