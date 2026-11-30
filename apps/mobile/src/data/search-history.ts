// Recent searches (#74), saved on the phone and nowhere else: the last few things typed into Search that led somewhere
// (a result opened, or the search key pressed). Shown under the box before typing; each can be removed, or all cleared
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'hifzai.searchHistory.v1';
const MAX_SEARCHES = 8;

let searches: string[] = [];
let loaded = false;
const listeners = new Set<() => void>();

// Replaces the list, tells every screen and saves it
function setSearches(next: string[]): void {
  searches = next;
  listeners.forEach((listener) => listener());
  void writeSearches(next);
}

// The recent searches, newest first, re-rendering the screen when they change; read from the phone the first time
export function useSearchHistory(): string[] {
  if (!loaded) void loadSearchHistory();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => searches,
  );
}

// Reads the saved searches once; nothing saved (or unreadable) means no recent searches
async function loadSearchHistory(): Promise<void> {
  loaded = true;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed: unknown = saved === null ? [] : JSON.parse(saved);
    searches = Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, MAX_SEARCHES) : [];
  } catch (error) {
    console.warn(`Reading the recent searches failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  listeners.forEach((listener) => listener());
}

// Puts a search at the top of the list (once: an earlier copy moves up), keeping the newest few
export function rememberSearch(query: string): void {
  const trimmed = query.trim();
  if (trimmed === '') return;
  setSearches([trimmed, ...searches.filter((entry) => entry !== trimmed)].slice(0, MAX_SEARCHES));
}

// Removes one search from the list
export function forgetSearch(query: string): void {
  setSearches(searches.filter((entry) => entry !== query));
}

// Empties the list
export function clearSearchHistory(): void {
  setSearches([]);
}

// Writes the list to the phone; a failed write only costs remembering it next time
async function writeSearches(toSave: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (error) {
    console.warn(`Saving the recent searches failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
