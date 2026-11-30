// The language the app speaks: the phone's first preferred language that the app has messages for, otherwise English
// (i18n/index.ts). Chosen once at start
import { getLocales } from 'expo-localization';
import { setLanguage, supportedLanguages } from './index';
import type { Language } from './index';

// Picks the language from the phone's preferred languages and uses it for every message
export function chooseDeviceLanguage(): void {
  setLanguage(languageFor(getLocales().map((locale) => locale.languageCode ?? '')));
}

// The first of the phone's languages ("ur", "en") that the app has, or English
export function languageFor(codes: string[]): Language {
  const supported = supportedLanguages();
  return supported.find((language) => codes.includes(language)) ?? 'en';
}
