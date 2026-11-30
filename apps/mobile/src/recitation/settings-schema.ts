// What the learner's settings may hold, their defaults, and how a saved copy is read back (#26): every value is checked,
// and an older saved form is upgraded step by step to this one. Only the settings the learner chose are saved, so when
// a default changes in an app update, everyone who never chose otherwise gets the new default. Pure, so the tests can
// run it; settings.ts keeps the settings on the phone
import type { Strictness, Tempo } from '@hifzai/engine';
import type { ThemeChoice } from '../theme';
import { PAUSES, RECITERS, REPEATS, SPEEDS } from './listen-options.ts';
import type { ListenPause } from './listen-options.ts';
import { DAILY_PACES, MEMORISE_GOALS, REVISION_STYLES } from '../progress/tutor.ts';
import type { DailyPace, MemoriseGoal, RevisionStyle } from '../progress/tutor.ts';

// Which Mushaf the pages show: the Madani print (Uthmani script, King Fahd Complex, 604 pages) or an Indo-Pak one, in
// the edition indoPakEdition names
export type MushafStyle = 'madani' | 'indopak';

// The Indo-Pak edition (MUSHAF_DATA §6): the 15-line Qudratullah (610 pages), or a 13-line one, Qudratullah (849 pages)
// or Taj Company (847 pages); all three are built into the app
export type IndoPakEdition = '15' | '13-qudratullah' | '13-taj';
export const INDOPAK_EDITIONS: readonly IndoPakEdition[] = ['15', '13-qudratullah', '13-taj'];

// The ayah-by-ayah view's text sizes (Reading settings, − / +), smallest first; the two largest added 2026-11-29 for
// older eyes (owner: the largest was still small)
export const AYAH_TEXT_SIZES: readonly number[] = [22, 28, 34, 42, 50, 60];
// The translations' text sizes, smallest first
export const TRANSLATION_TEXT_SIZES: readonly number[] = [14, 16, 18, 21, 24, 28];

export type RecitationSettings = {
  strictness: Strictness;
  tempo: Tempo;
  // "Keep my last take for replay": in memory only, cleared when the session ends, never uploaded. On by default (owner
  // decision 2026-11-21, AGENTS.md rule 9): the session is live anyway, and "How you said it" needs it
  keepReplay: boolean;
  // A soft buzz on a possible slip (no tick per word: the microphone would hear it)
  vibration: boolean;
  // With hidden words, also hide each ayah's number until that ayah is recited (a harder test)
  hideAyahNumbers: boolean;
  // Light, dark, or follow the phone (Automatic)
  theme: ThemeChoice;
  mushafStyle: MushafStyle;
  // Listen: the favourite qari (his quran.com recitation id), the speed, and how many times the ayahs repeat
  reciter: number;
  listenSpeed: number;
  listenRepeats: number;
  // The first-launch steps, including the honesty screen, have been seen (UI_UX_SPEC §4)
  onboarded: boolean;
  indoPakEdition: IndoPakEdition;
  // The screen turns with the phone (auto), or stays upright (O9)
  rotation: 'upright' | 'auto';
  // The reader shows whole pages, or one ayah under another at a size the learner picks (C1, C3)
  readerView: 'pages' | 'ayahs';
  // An index into AYAH_TEXT_SIZES
  ayahTextSize: number;
  // An index into TRANSLATION_TEXT_SIZES
  translationTextSize: number;
  // Listen repeats each ayah its times before the next (B6), instead of all the chosen ayahs together
  listenRepeatEach: boolean;
  // A pause after each ayah, to say it after the qari
  listenPause: ListenPause;
  // The translations shown under each ayah in the ayah view (C2), several at once like quran.com (owner, 2026-11-29),
  // in the order chosen: each one's quran.com id, name, translator and language (for its line under the text, and
  // whether it is written right to left)
  translations: ShownTranslation[];
  // Hifz in the ayah view (owner, 2026-11-29): each ayah covered until tapped, its mic reciting that ayah alone
  ayahHifz: boolean;
  // The transliteration under each ayah (C4)
  transliteration: boolean;
  // A gentle daily goal in minutes of reciting (E3), 0 for none
  dailyGoalMinutes: number;
  // The Tutor (docs/TUTOR_PROPOSAL.md): what to memorise, the daily new lesson's size, and how to revise
  // Translations under the ayahs while the words are hidden (memorising), or only while they show
  translationsWhenHidden: boolean;
  tutorGoal: MemoriseGoal;
  tutorPace: DailyPace;
  tutorRevision: RevisionStyle;
  // A daily reminder at this time of day (O10; any time the learner sets, owner 2026-11-29), skipped on a day already
  // practised
  reminders: boolean;
  reminderHour: number;
  reminderMinute: number;
  // Fewer animations in the app (F4), as well as when the phone asks for reduced motion
  reduceMotion: boolean;
};

export const GOAL_MINUTES: readonly number[] = [0, 5, 10, 15, 20, 30];

// The settings the learner chose, as saved on the phone, with the version of this form
export type SavedSettings = { version: number; chosen: Partial<RecitationSettings> };

export const SETTINGS_VERSION = 3;

export const DEFAULT_SETTINGS: RecitationSettings = {
  strictness: 'standard',
  tempo: 'auto',
  keepReplay: true,
  vibration: true,
  hideAyahNumbers: false,
  theme: 'system',
  mushafStyle: 'madani',
  reciter: 2,
  listenSpeed: 1,
  listenRepeats: 1,
  onboarded: false,
  indoPakEdition: '15',
  rotation: 'upright',
  readerView: 'ayahs',
  // Size 2 of 6 (28) for the Arabic and size 1 (14) for the translations: the Arabic twice the translation's size, as
  // quran.com shows it (owner, 2026-11-30: "the verses should be bigger than the translation"; it was 18)
  ayahTextSize: 1,
  translationTextSize: 0,
  listenRepeatEach: false,
  listenPause: 'off',
  translations: [],
  ayahHifz: false,
  transliteration: false,
  dailyGoalMinutes: 10,
  translationsWhenHidden: true,
  tutorGoal: 'juzAmma',
  tutorPace: 'ayahs3',
  tutorRevision: 'smart',
  reminders: false,
  reminderHour: 19,
  reminderMinute: 0,
  reduceMotion: false,
};

// The defaults of version 1 (until 2026-11-28), which saved every setting whether chosen or not. Written out, not
// taken from DEFAULT_SETTINGS, so a later change of a default does not change how version 1 is read
const VERSION_1_DEFAULTS: Record<string, unknown> = { strictness: 'standard', tempo: 'auto', keepReplay: true, vibration: true, hideAyahNumbers: false, theme: 'system', mushafStyle: 'madani', reciter: 2, listenSpeed: 1, listenRepeats: 1, onboarded: false };

type Checks = { [Key in keyof RecitationSettings]: (value: unknown) => boolean };

// The values each setting may take; anything else is dropped and the default applies
const CHECKS: Checks = {
  strictness: oneOf(['lenient', 'standard', 'strict']),
  tempo: oneOf(['auto', 'hadr', 'tadwir', 'tahqiq']),
  keepReplay: isBoolean,
  vibration: isBoolean,
  hideAyahNumbers: isBoolean,
  theme: oneOf(['system', 'light', 'dark']),
  mushafStyle: oneOf(['madani', 'indopak']),
  reciter: oneOf(RECITERS.map((reciter) => reciter.id)),
  listenSpeed: oneOf(SPEEDS),
  listenRepeats: oneOf(REPEATS),
  onboarded: isBoolean,
  indoPakEdition: oneOf(INDOPAK_EDITIONS),
  rotation: oneOf(['upright', 'auto']),
  readerView: oneOf(['pages', 'ayahs']),
  ayahTextSize: oneOf(AYAH_TEXT_SIZES.map((_size, index) => index)),
  translationTextSize: oneOf(TRANSLATION_TEXT_SIZES.map((_size, index) => index)),
  listenRepeatEach: isBoolean,
  listenPause: oneOf(PAUSES),
  ayahHifz: isBoolean,
  translations: (value) => Array.isArray(value) && value.every(isShownTranslation),
  transliteration: isBoolean,
  dailyGoalMinutes: oneOf(GOAL_MINUTES),
  translationsWhenHidden: isBoolean,
  tutorGoal: oneOf(MEMORISE_GOALS),
  tutorPace: oneOf(DAILY_PACES),
  tutorRevision: oneOf(REVISION_STYLES),
  reminders: isBoolean,
  reminderHour: wholeNumberUpTo(23),
  reminderMinute: wholeNumberUpTo(59),
  reduceMotion: isBoolean,
};

// One upgrade per older version: it turns the chosen settings saved in that version into those of the next version
const UPGRADES: Record<number, (saved: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 1 saved every setting. A value equal to its default is taken as never chosen, so it follows the defaults
  1: (saved) => withoutValuesEqualTo(saved, VERSION_1_DEFAULTS),
  // Version 2 kept one translation (its id and whether it was right to left); version 3 keeps a list. Its name is not
  // known here, so its line under the text shows no translator until it is chosen again
  2: (saved) => upgradeOneTranslation(saved),
};

// Reads what was saved, in any version, as this version's chosen settings; something unreadable counts as nothing chosen
export function readSavedSettings(saved: unknown): SavedSettings {
  if (!isRecord(saved) || typeof saved['version'] !== 'number' || !isRecord(saved['chosen'])) return { version: SETTINGS_VERSION, chosen: {} };
  let chosen: Record<string, unknown> = saved['chosen'];
  for (let version = saved['version']; version < SETTINGS_VERSION; version++) {
    const upgrade = UPGRADES[version];
    if (upgrade !== undefined) chosen = upgrade(chosen);
  }
  return { version: SETTINGS_VERSION, chosen: checkedChoices(chosen) };
}

// The settings of version 1, saved whole under their own key, as a saved form to upgrade
export function fromVersion1(saved: unknown): unknown {
  return isRecord(saved) ? { version: 1, chosen: saved } : null;
}

// The settings in use: the defaults, with what the learner chose on top
export function settingsFrom(chosen: Partial<RecitationSettings>): RecitationSettings {
  return { ...DEFAULT_SETTINGS, ...chosen };
}

// Only the known settings, each with a value it may take
function checkedChoices(chosen: Record<string, unknown>): Partial<RecitationSettings> {
  const checked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(chosen)) {
    const check = CHECKS[key as keyof RecitationSettings] as ((value: unknown) => boolean) | undefined;
    if (check !== undefined && check(value)) checked[key] = value;
  }
  return checked as Partial<RecitationSettings>;
}

// The saved values that differ from the given defaults
function withoutValuesEqualTo(saved: Record<string, unknown>, defaults: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(saved).filter(([key, value]) => defaults[key] !== value));
}

// A check that a value is one of a list
function oneOf<Value>(allowed: readonly Value[]): (value: unknown) => boolean {
  return (value) => allowed.includes(value as Value);
}

// A check that allows a whole number from 0 up to the largest (an hour of the day, a minute of the hour)
function wholeNumberUpTo(largest: number): (value: unknown) => boolean {
  return (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= largest;
}

// True for true or false
function isBoolean(value: unknown): boolean {
  return typeof value === 'boolean';
}

// True for a plain object
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A translation shown under the ayahs (C2)
export type ShownTranslation = { id: number; name: string; author: string; language: string };

// True for a translation as saved in the list of those shown
function isShownTranslation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const id = value['id'];
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return false;
  return typeof value['name'] === 'string' && typeof value['author'] === 'string' && typeof value['language'] === 'string';
}

// Version 2's one translation as version 3's list
function upgradeOneTranslation(saved: Record<string, unknown>): Record<string, unknown> {
  const { translationId, translationRtl, ...rest } = saved;
  if (typeof translationId !== 'number') return rest;
  return { ...rest, translations: [{ id: translationId, name: '', author: '', language: translationRtl === true ? 'urdu' : 'english' }] };
}
