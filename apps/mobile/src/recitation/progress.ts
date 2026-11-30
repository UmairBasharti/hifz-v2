// Where the learner stopped, saved on the phone so Home can offer "Continue" (UI_UX_SPEC §3). Only the surah and ayah
// are kept, never any audio
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export type LastPlace = { surah: number; ayah: number };

const STORAGE_KEY = 'hifzai.lastPlace.v1';

let lastPlace: LastPlace | null = null;
const listeners = new Set<() => void>();

// Reads the saved place once at start; nothing saved (or unreadable) means no Continue card
export async function loadLastPlace(): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    lastPlace = saved === null ? null : (JSON.parse(saved) as LastPlace);
  } catch (error) {
    console.warn(`Reading the last place failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  listeners.forEach((listener) => listener());
}

// The saved place, re-rendering the screen when it changes
export function useLastPlace(): LastPlace | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => lastPlace,
  );
}

// Saves (or clears, with null) where to continue next time
export function saveLastPlace(place: LastPlace | null): void {
  lastPlace = place;
  listeners.forEach((listener) => listener());
  void writeLastPlace(place);
}

// Writes the place to the phone; a failed write only costs the Continue card
async function writeLastPlace(place: LastPlace | null): Promise<void> {
  try {
    if (place === null) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(place));
  } catch (error) {
    console.warn(`Saving the last place failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
