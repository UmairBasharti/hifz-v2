// The i18n layer (#39; AGENTS.md: "i18n keys from day one"): every word the app shows comes from a table of messages by
// key: en.ts for English, the only language so far. A message may hold placeholders ("{count} ayahs"), filled by name;
// a message that changes with a number has a ".one" and an ".other" form, chosen by the language's plural rule. Keys and
// placeholders are checked by TypeScript, so a missing message or a missing value fails the typecheck. Urdu and Hindi
// (F6) will add their own tables; a message a table lacks falls back to English. Quran text, surah names and the labels
// printed in the Mushaf (السجدة, وقف لازم) are not UI words and stay as they are. Pure, so the tests can run it;
// language.ts picks the phone's language at start
import { en } from './en.ts';

export type MessageKey = keyof typeof en;
export type Language = 'en';

type Messages = { [Key in MessageKey]: string };

const TABLES: Record<Language, Partial<Messages>> = { en };

let language: Language = 'en';

// The names of the placeholders in a message ("{count} of {total}" → "count" | "total")
type Placeholders<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | Placeholders<Rest> : never;

// The keys of messages without placeholders, which a screen may keep in a variable or a table and pass to t()
export type PlainKey = { [Key in MessageKey]: [Placeholders<(typeof en)[Key]>] extends [never] ? Key : never }[MessageKey];

// The values a message needs: nothing when it has no placeholders, otherwise one value per placeholder
type ValuesOf<Text extends string, Given extends string = never> = [Exclude<Placeholders<Text>, Given>] extends [never] ? [] : [values: Record<Exclude<Placeholders<Text>, Given>, string | number>];

// The keys that have a ".one" and an ".other" form, without the ending ("home.ayahs" for "home.ayahs.one")
type PluralKey = { [Key in MessageKey]: Key extends `${infer Base}.other` ? (`${Base}.one` extends MessageKey ? Base : never) : never }[MessageKey];

// The ".other" message of a plural key
type OtherOf<Base extends PluralKey> = (typeof en)[`${Base}.other` & MessageKey];

// The message for a key in the language in use, with its placeholders filled
export function t<Key extends MessageKey>(key: Key, ...values: ValuesOf<(typeof en)[Key]>): string {
  return fill(messageOf(key), values[0] ?? {});
}

// The message for a number ("1 ayah", "7 ayahs"): the ".one" or ".other" form by the language's plural rule, with
// {count} filled in and any other placeholders from the values
export function tn<Base extends PluralKey>(key: Base, count: number, ...values: ValuesOf<OtherOf<Base>, 'count'>): string {
  const form = pluralForm(count) === 'one' ? 'one' : 'other';
  return fill(messageOf(`${key}.${form}` as MessageKey), { ...(values[0] ?? {}), count });
}

// Chooses the language of every message from now on
export function setLanguage(next: Language): void {
  language = next;
}

// The language in use
export function currentLanguage(): Language {
  return language;
}

// The languages the app has messages for
export function supportedLanguages(): Language[] {
  return Object.keys(TABLES) as Language[];
}

// A message in the language in use, or in English when that language lacks it
function messageOf(key: MessageKey): string {
  return TABLES[language][key] ?? en[key];
}

// A message with each {name} replaced by its value
function fill(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => (name in values ? String(values[name]) : placeholder));
}

// The plural form of a number in the language in use: the phone's own rule when it has one, otherwise "one" for
// exactly 1 (English, and Urdu)
function pluralForm(count: number): string {
  try {
    return new Intl.PluralRules(language).select(count);
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}
