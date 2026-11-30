// The learner's settings (UI_UX_SPEC §6), saved on the phone so they survive closing the app. Only the settings the
// learner chose are saved, with the version of the saved form; an older form is upgraded when it is read and every value
// is checked (settings-schema.ts, #26). Accounts and sync come with Stage 6
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS, fromVersion1, readSavedSettings, SETTINGS_VERSION, settingsFrom } from './settings-schema';
import type { RecitationSettings } from './settings-schema';

export type { IndoPakEdition, MushafStyle, RecitationSettings } from './settings-schema';

const STORAGE_KEY = 'hifzai.settings';
// Version 1 kept every setting under its own key; it is read once, upgraded and removed
const VERSION_1_KEY = 'hifzai.settings.v1';

let chosen: Partial<RecitationSettings> = {};
let settings: RecitationSettings = DEFAULT_SETTINGS;
const listeners = new Set<() => void>();

// Reads the saved settings once at start, upgrading an older saved form; anything missing or unreadable falls back to
// the defaults
export async function loadSettings(): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    if (saved !== null) chosen = readSavedSettings(JSON.parse(saved)).chosen;
    else await upgradeVersion1();
  } catch (error) {
    console.warn(`Reading the saved settings failed, using the defaults: ${error instanceof Error ? error.message : String(error)}`);
  }
  settings = settingsFrom(chosen);
  listeners.forEach((listener) => listener());
}

// The settings of version 1, if the phone has them: read as this version's chosen settings, saved, and removed
async function upgradeVersion1(): Promise<void> {
  const old = await AsyncStorage.getItem(VERSION_1_KEY);
  if (old === null) return;
  chosen = readSavedSettings(fromVersion1(JSON.parse(old))).chosen;
  await saveChosen(chosen);
  await AsyncStorage.removeItem(VERSION_1_KEY);
}

// The current settings, re-rendering the screen when they change
export function useSettings(): RecitationSettings {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => settings,
  );
}

// The current settings, outside React
export function currentSettings(): RecitationSettings {
  return settings;
}

// Changes some settings (they count as chosen by the learner from now on) and saves them
export function updateSettings(change: Partial<RecitationSettings>): void {
  chosen = { ...chosen, ...change };
  settings = settingsFrom(chosen);
  listeners.forEach((listener) => listener());
  void saveChosen(chosen);
}

// Writes the chosen settings to the phone; a failed write only costs remembering them next time
async function saveChosen(toSave: Partial<RecitationSettings>): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SETTINGS_VERSION, chosen: toSave }));
  } catch (error) {
    console.warn(`Saving the settings failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
