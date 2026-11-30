// The microphone level, kept apart from the screen's view (#11): it changes ten times a second and only the mic button's
// ring follows it, so only that button re-renders, not the Mushaf pages around it
import { useSyncExternalStore } from 'react';
import type { LevelEvent } from 'tajweed-sdk';

// The latest level reading of one recitation or voice search
export class LevelStore {
  private level: LevelEvent | null = null;
  private readonly listeners = new Set<() => void>();

  // Lets a component follow the level
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // The latest reading, or null when the microphone is off
  get = (): LevelEvent | null => this.level;

  // A new reading (null when the microphone stops)
  set(level: LevelEvent | null): void {
    if (level === this.level) return;
    this.level = level;
    this.listeners.forEach((listener) => listener());
  }
}

// The level, re-rendering only the component that asks for it
export function useLevel(store: LevelStore): LevelEvent | null {
  return useSyncExternalStore(store.subscribe, store.get);
}
