// Translations of the Quran's meaning (C2) and its transliteration (C4), from quran.com (owner decision O19,
// 2026-11-29: all of them, used now, licences settled before release): quran.com's full list, and each one the learner
// picks downloaded once to the phone and kept (about 1 MB each). The Quran text itself never comes from here (AGENTS.md
// rule 4): a translation is shown under the ayah, never in its place. A translation quran.com does not share openly
// (The Clear Quran) arrives empty and is said to be unavailable
import { Directory, File, Paths } from 'expo-file-system';
import * as Font from 'expo-font';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { downloadEnded, downloadStarted } from './background-downloads';
import { loadIndoPakFont } from './indopak';
import { allSurahs } from './quran';

const LIST_API = 'https://api.quran.com/api/v4/resources/translations';
const TEXT_API = 'https://api.quran.com/api/v4/quran/translations';
const ROOT = new Directory(Paths.document, 'translations');
const LIST_FILE = 'list.json';
const SAVED_FILE = 'saved.json';
// quran.com's transliteration (English letters), shown with its own switch
export const TRANSLITERATION_ID = 57;
const AYAH_COUNT = 6236;
// The languages written right to left
const RTL_LANGUAGES = new Set(['urdu', 'arabic', 'persian', 'pashto', 'sindhi', 'uyghur', 'kurdish', 'divehi', 'dhivehi', 'hebrew', 'kashmiri', 'balochi']);
// Shown first in the list: the app's learners read these most (owner, South Asia)
const FIRST_LANGUAGES = ['english', 'urdu'];

// One translation as the list shows it
export type TranslationInfo = { id: number; name: string; author: string; language: string };

// Where a translation's download stands; unavailable when quran.com sent no text for it
export type TranslationState = { state: 'none' } | { state: 'downloading' } | { state: 'saved' } | { state: 'failed'; unavailable: boolean };

const states = new Map<number, TranslationState>();
const listeners = new Set<() => void>();
let revision = 0;
// The texts read from the phone, kept while in use (each is about 1 MB)
const loadedTexts = new Map<number, string[]>();
const MAX_LOADED = 6;

// quran.com's list of translations (from the phone when the internet is not there), English and Urdu first, then by
// language; the transliteration is left out (it has its own switch)
export async function translationList(): Promise<TranslationInfo[]> {
  const listFile = new File(ROOT, LIST_FILE);
  try {
    const response = await fetch(LIST_API);
    if (!response.ok) throw new Error(`quran.com answered ${response.status} for the list of translations`);
    const body = (await response.json()) as { translations: { id: number; name: string; author_name: string; language_name: string }[] };
    const list = body.translations.map((entry) => ({ id: entry.id, name: entry.name, author: entry.author_name, language: entry.language_name }));
    ROOT.create({ intermediates: true, idempotent: true });
    listFile.writeSync(JSON.stringify(list));
    return sortedList(list);
  } catch (error) {
    if (!listFile.exists) throw error;
    console.warn(`The list of translations came from the phone: ${error instanceof Error ? error.message : String(error)}`);
    return sortedList(JSON.parse(await listFile.text()) as TranslationInfo[]);
  }
}

// The list without the transliteration, English and Urdu first, then languages in order, each language's by name
function sortedList(list: TranslationInfo[]): TranslationInfo[] {
  const rank = (language: string) => {
    const first = FIRST_LANGUAGES.indexOf(language);
    return first === -1 ? FIRST_LANGUAGES.length : first;
  };
  return list.filter((entry) => entry.id !== TRANSLITERATION_ID).sort((first, second) => rank(first.language) - rank(second.language) || first.language.localeCompare(second.language) || first.name.localeCompare(second.name));
}

// The list for a screen: null while it loads, the list, or an error message for the log
export function useTranslationList(): { list: TranslationInfo[] | null; failed: boolean } {
  const [result, setResult] = useState<{ list: TranslationInfo[] | null; failed: boolean }>({ list: null, failed: false });
  useEffect(() => {
    let current = true;
    void loadListInto((next) => {
      if (current) setResult(next);
    });
    return () => {
      current = false;
    };
  }, []);
  return result;
}

// Loads the list and hands it over, or says it failed
async function loadListInto(onResult: (result: { list: TranslationInfo[] | null; failed: boolean }) => void): Promise<void> {
  try {
    onResult({ list: await translationList(), failed: false });
  } catch (error) {
    console.warn(`Loading the list of translations failed: ${error instanceof Error ? error.message : String(error)}`);
    onResult({ list: null, failed: true });
  }
}

// Downloads one translation, keeps it on the phone and remembers it among the saved ones; quran.com sending fewer
// ayahs than the Quran has (a translation it does not share) leaves it unavailable
export async function downloadTranslation(info: TranslationInfo): Promise<boolean> {
  if (stateOf(info.id).state === 'saved') return true;
  setState(info.id, { state: 'downloading' });
  downloadStarted(`translation:${info.id}`, info.name);
  try {
    const response = await fetch(`${TEXT_API}/${info.id}`);
    if (!response.ok) throw new Error(`quran.com answered ${response.status} for translation ${info.id}`);
    const body = (await response.json()) as { translations?: { text: string }[] };
    const texts = (body.translations ?? []).map((entry) => plainText(entry.text));
    if (texts.length !== AYAH_COUNT) {
      setState(info.id, { state: 'failed', unavailable: true });
      return false;
    }
    ROOT.create({ intermediates: true, idempotent: true });
    new File(ROOT, `${info.id}.json`).writeSync(JSON.stringify(texts));
    await rememberSaved(info);
    setState(info.id, { state: 'saved' });
    return true;
  } catch (error) {
    console.warn(`Downloading translation ${info.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    setState(info.id, { state: 'failed', unavailable: false });
    return false;
  } finally {
    downloadEnded(`translation:${info.id}`);
  }
}

// A translation's text without quran.com's footnote numbers and markup
function plainText(html: string): string {
  return html
    .replace(/<sup[^>]*>.*?<\/sup>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

// The translations kept on the phone
export async function savedTranslations(): Promise<TranslationInfo[]> {
  const file = new File(ROOT, SAVED_FILE);
  if (!file.exists) return [];
  try {
    return JSON.parse(await file.text()) as TranslationInfo[];
  } catch {
    return [];
  }
}

// Adds a translation to the list of saved ones
async function rememberSaved(info: TranslationInfo): Promise<void> {
  const saved = (await savedTranslations()).filter((entry) => entry.id !== info.id);
  new File(ROOT, SAVED_FILE).writeSync(JSON.stringify([...saved, info]));
}

// Deletes a saved translation
export async function deleteTranslation(id: number): Promise<void> {
  const file = new File(ROOT, `${id}.json`);
  if (file.exists) file.delete();
  loadedTexts.delete(id);
  const saved = (await savedTranslations()).filter((entry) => entry.id !== id);
  if (ROOT.exists) new File(ROOT, SAVED_FILE).writeSync(JSON.stringify(saved));
  setState(id, { state: 'none' });
}

// How many bytes the saved translations take
export function savedTranslationBytes(): number {
  if (!ROOT.exists) return 0;
  return ROOT.list().reduce((total, entry) => total + (entry instanceof File ? entry.size : 0), 0);
}

// A translation's state, re-rendering the screen when it changes
export function useTranslationState(id: number): TranslationState {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => states.get(id),
  );
  return stateOf(id);
}

// The state as last told, or saved when its file is on the phone
function stateOf(id: number): TranslationState {
  const told = states.get(id);
  if (told !== undefined) return told;
  return new File(ROOT, `${id}.json`).exists ? { state: 'saved' } : { state: 'none' };
}

// Changes one translation's state and tells the screens
function setState(id: number, state: TranslationState): void {
  states.set(id, state);
  revision += 1;
  listeners.forEach((listener) => listener());
}

// A saved translation's texts, one per ayah in order, or null while it loads (or when it is not saved)
export function useTranslationTexts(id: number | null): string[] | null {
  const state = useTranslationState(id ?? 0);
  const [texts, setTexts] = useState<string[] | null>(id === null ? null : (loadedTexts.get(id) ?? null));
  useEffect(() => {
    if (id === null || state.state !== 'saved') {
      setTexts(null);
      return;
    }
    let current = true;
    void readTextsInto(id, (read) => {
      if (current) setTexts(read);
    });
    return () => {
      current = false;
    };
  }, [id, state.state]);
  return texts;
}

// Reads a saved translation and hands its texts over
async function readTextsInto(id: number, onRead: (texts: string[] | null) => void): Promise<void> {
  onRead(await readTexts(id));
}

// Reads a saved translation once, keeping the last few in memory
async function readTexts(id: number): Promise<string[] | null> {
  const loaded = loadedTexts.get(id);
  if (loaded !== undefined) return loaded;
  try {
    const texts = JSON.parse(await new File(ROOT, `${id}.json`).text()) as string[];
    loadedTexts.set(id, texts);
    while (loadedTexts.size > MAX_LOADED) loadedTexts.delete(loadedTexts.keys().next().value as number);
    return texts;
  } catch (error) {
    console.warn(`Reading translation ${id} failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

// An ayah's place among the Quran's 6,236, which is its place in every translation
export function ayahIndex(surah: number, ayah: number): number {
  let index = 0;
  for (const info of allSurahs()) {
    if (info.number === surah) return index + ayah - 1;
    index += info.ayahCount;
  }
  return -1;
}

// True for a language written right to left
export function isRightToLeft(language: string): boolean {
  return RTL_LANGUAGES.has(language.toLowerCase());
}

// How many bytes one saved translation takes (0 when it is not saved)
export function translationBytes(id: number): number {
  const file = new File(ROOT, `${id}.json`);
  return file.exists ? file.size : 0;
}

// The texts of every translation shown that is on the phone, by id (read again when one is downloaded or deleted)
export function useShownTexts(ids: number[]): Map<number, string[]> {
  const changes = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => revision,
  );
  const [texts, setTexts] = useState<Map<number, string[]>>(new Map());
  const idsKey = ids.join(',');
  useEffect(() => {
    let current = true;
    void readAllInto(ids, (read) => {
      if (current) setTexts(read);
    });
    return () => {
      current = false;
    };
  }, [idsKey, changes]);
  return texts;
}

// Reads each saved translation of the list and hands them over together
async function readAllInto(ids: number[], onRead: (texts: Map<number, string[]>) => void): Promise<void> {
  const read = new Map<number, string[]>();
  for (const id of ids) {
    if (stateOf(id).state !== 'saved') continue;
    const texts = await readTexts(id);
    if (texts !== null) read.set(id, texts);
  }
  onRead(read);
}

// The font Urdu translations are drawn in: Nastaliq, as Urdu readers expect (owner, 2026-11-29, after quran.com),
// loaded the first time an Urdu translation is shown
// The fonts quran.com shows its translations in (owner, 2026-11-29: "the same fonts as quran.com"), where their licence
// lets them ship with the app: Figtree for English and the other languages in Latin letters (and the transliteration),
// Be Vietnam Pro for Vietnamese, both SIL Open Font License 1.1, loaded with the app's other fonts. quran.com's Urdu
// font (Mehr Nastaliq) has no licence to be found, so Urdu stays in Noto Nastaliq Urdu (below). Right-to-left languages
// without a font of their own, and letters these fonts lack, use the phone's fonts
export const LATIN_FAMILY = 'Figtree';
const VIETNAMESE_FAMILY = 'BeVietnamPro';
export const TRANSLATION_FONTS: Record<string, number> = {
  [LATIN_FAMILY]: require('../../assets/fonts/Figtree-Regular.ttf'),
  [VIETNAMESE_FAMILY]: require('../../assets/fonts/BeVietnamPro-Regular.ttf'),
};

// The font a translation in this language shows in (undefined: the phone's own)
export function translationFamily(language: string, urduFontReady: boolean): string | undefined {
  const lower = language.toLowerCase();
  if (lower === 'urdu') return urduFontReady ? URDU_FAMILY : undefined;
  if (isRightToLeft(lower)) return undefined;
  if (lower === 'vietnamese') return VIETNAMESE_FAMILY;
  return LATIN_FAMILY;
}

export const URDU_FAMILY = 'NotoNastaliqUrdu';
let urduFontLoaded = false;

// Loads the Urdu font once; true when it is ready
export async function loadUrduFont(): Promise<boolean> {
  if (urduFontLoaded) return true;
  try {
    // The Indo-Pak Nastaleeq font draws the emblems ﷺ and ﷻ in Urdu translations (TranslationBody)
    await Promise.all([Font.loadAsync({ [URDU_FAMILY]: require('../../assets/fonts/NotoNastaliqUrdu.ttf') }), loadIndoPakFont()]);
    urduFontLoaded = true;
  } catch (error) {
    console.warn(`Loading the Urdu font failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return urduFontLoaded;
}

// True once the Urdu font is ready, loading it when an Urdu translation is shown
export function useUrduFont(needed: boolean): boolean {
  const [ready, setReady] = useState(urduFontLoaded);
  useEffect(() => {
    if (!needed || ready) return;
    let current = true;
    void loadUrduFontInto(() => {
      if (current) setReady(true);
    });
    return () => {
      current = false;
    };
  }, [needed, ready]);
  return ready;
}

// Loads the Urdu font, then says so
async function loadUrduFontInto(onReady: () => void): Promise<void> {
  if (await loadUrduFont()) onReady();
}
