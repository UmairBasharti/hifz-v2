// The last page read in each Mushaf, saved on the phone and nowhere else, so Home's Page tab and Search can offer
// "Continue reading" (the reader's own history, Stage 4 step 4.4). Pages differ between Mushafs, so each keeps its own
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'hifzai.lastRead.v1';

// The last page read, by Mushaf ("madani", "indopak-15", …)
type LastRead = Record<string, number>;

let lastRead: LastRead = {};
let loaded = false;
const listeners = new Set<() => void>();

// The last page read in a Mushaf, or null before any page of it was read; read from the phone the first time
export function useLastReadPage(mushaf: string): number | null {
  if (!loaded) void loadLastRead();
  const pages = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => lastRead,
  );
  return pages[mushaf] ?? null;
}

// Reads the saved pages once; nothing saved (or unreadable) means nothing to continue
async function loadLastRead(): Promise<void> {
  loaded = true;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed: unknown = saved === null ? {} : JSON.parse(saved);
    lastRead = isPageRecord(parsed) ? parsed : {};
  } catch (error) {
    console.warn(`Reading the last page read failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  listeners.forEach((listener) => listener());
}

// Remembers the page in view as the last one read in this Mushaf
export function saveLastReadPage(mushaf: string, page: number): void {
  if (lastRead[mushaf] === page) return;
  lastRead = { ...lastRead, [mushaf]: page };
  listeners.forEach((listener) => listener());
  void writeLastRead(lastRead);
}

// True for a saved record of whole page numbers by Mushaf
function isPageRecord(value: unknown): value is LastRead {
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every((page) => Number.isInteger(page) && (page as number) > 0);
}

// Writes the pages to the phone; a failed write only costs "Continue reading" next time
async function writeLastRead(toSave: LastRead): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (error) {
    console.warn(`Saving the last page read failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
