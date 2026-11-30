// The Indo-Pak words as every Indo-Pak Mushaf draws them (MUSHAF_DATA §6.3): QUL's "Indopak Nastaleeq script - Word by
// Word" (script 59, cached by import-indopak13), drawn by QUL's Indo-Pak font, which places every sign, ayah ring,
// number, ruku sign, noon qutni, meem of iqlab and special letter shape the way a printed Indo-Pak Mushaf does, with the
// labels print writes beside some of them (سکتہ, وقف لازم, the sajdah's black ring with السجدة, عند الشافعي). The
// script writes many of them with the font's private-use codes. The text is used as QUL wrote it (owner, 2026-11-28:
// QUL's signs look professional), except for two things the phone needs: the space between a word and its pause signs
// is written as a no-break space, and a word or ayah end the phone would lay out left to right starts with a
// right-to-left mark. The build gives each word the room its signs need
import fs from 'node:fs';
import path from 'node:path';
import { INDOPAK13_CACHE } from './import-indopak13.ts';
import type { Indopak13Word } from './import-indopak13.ts';
import type { QuranAyah, QuranSurah } from './types.ts';

// One ayah's words (ours, in order) and its ayah end, as QUL's font draws them
export interface QulAyahText {
  words: string[];
  end: string;
}

// An ayah's number as a mark inside its ring: U+F500 for 1 up to U+F61D for 286
const FIRST_NUMBER = 0xf500;
const RING = String.fromCharCode(0x06df);
// Android lays a text out in the direction of its first strong character, and QUL's private-use codes are left-to-right
// characters, so an ayah end (a ring, then codes) would be laid out left to right, with its labels beside the ring
// instead of under it. A right-to-left mark (no width) first makes it right to left, as in a printed line
const RIGHT_TO_LEFT_MARK = String.fromCharCode(0x200f);
// A space inside one of QUL's words always comes before its pause signs, and the font draws it with no width so the
// signs sit against the word, but only when the space and the signs are shaped together. Android cuts text at every
// plain space and shapes the pieces apart, so the space is written as a no-break space, which the app's copy of the
// font draws with the same glyph (indopak-font.ts)
const NO_BREAK_SPACE = String.fromCharCode(0x00a0);

// How the Unicode bidi rules class a character of QUL's text: a right-to-left letter (R), a left-to-right character (L:
// the private-use codes), a mark (M: vowels and signs, which go with the character before them) or a neutral (N: spaces)
export function bidiClass(code: number): 'R' | 'L' | 'M' | 'N' {
  if (code >= 0xe000 && code <= 0xf8ff) return 'L';
  if (isArabicMark(code)) return 'M';
  if (isArabicLetter(code) || code === 0x200f) return 'R';
  return 'N';
}

// True for the Arabic vowels and signs that sit on a letter (Unicode's non-spacing marks of the Arabic block)
function isArabicMark(code: number): boolean {
  if (code >= 0x0610 && code <= 0x061a) return true;
  if (code >= 0x064b && code <= 0x065f) return true;
  if (code === 0x0670 || code === 0x06e7 || code === 0x06e8) return true;
  return (code >= 0x06d6 && code <= 0x06dc) || (code >= 0x06df && code <= 0x06e4) || (code >= 0x06ea && code <= 0x06ed);
}

// True for an Arabic letter, the tatweel included
function isArabicLetter(code: number): boolean {
  if (code >= 0x0620 && code <= 0x064a) return true;
  if (code >= 0x066e && code <= 0x06d5) return true;
  return code === 0x06e5 || code === 0x06e6 || code === 0x06ee || code === 0x06ef || (code >= 0x06fa && code <= 0x06ff);
}

// A word or ayah end as the phone must lay it out: right to left, with a right-to-left mark first when its first strong
// character is not a letter
function rightToLeft(text: string): string {
  const firstStrong = [...text].map((character) => bidiClass(character.codePointAt(0) ?? 0)).find((type) => type === 'R' || type === 'L');
  return firstStrong === 'R' ? text : RIGHT_TO_LEFT_MARK + text;
}

// Every ayah's QUL text, by ayah key, refused unless each ayah has our words (one more where QUL writes بَعْدَ مَا in
// two parts) and then its end
export function qulTextOfAyahs(surahs: QuranSurah[]): Map<string, QulAyahText> {
  const scriptPath = path.join(INDOPAK13_CACHE, 'script.json');
  if (!fs.existsSync(scriptPath)) throw new Error(`Missing ${scriptPath}. Run: pnpm --filter @hifzai/quran-data import-indopak13`);
  const script = JSON.parse(fs.readFileSync(scriptPath, 'utf8')) as Indopak13Word[];
  const byAyah = new Map<string, Indopak13Word[]>();
  for (const word of script) {
    const ayahKey = word[1].split(':').slice(0, 2).join(':');
    byAyah.set(ayahKey, [...(byAyah.get(ayahKey) ?? []), word]);
  }
  const texts = new Map<string, QulAyahText>();
  for (const surah of surahs) {
    for (const ayah of surah.ayahs) texts.set(ayah.key, ayahText(ayah, byAyah.get(ayah.key) ?? []));
  }
  return texts;
}

// One ayah's words and end from its script words
function ayahText(ayah: QuranAyah, scriptWords: Indopak13Word[]): QulAyahText {
  const positions = scriptPositions(ayah, scriptWords.length);
  const split = scriptWords.length === ayah.words.length + 2 ? splitWordIndex(ayah) : -1;
  const textAt = (position: number) => signSpaces(scriptWords[position]?.[2] ?? '');
  const words = ayah.words.map((_word, index) => {
    const position = positions[index] ?? 0;
    const text = index === split ? `${textAt(position)} ${textAt(position + 1)}` : textAt(position);
    return rightToLeft(text);
  });
  const end = ringed(textAt(scriptWords.length - 1));
  if (!end.includes(RING)) throw new Error(`${ayah.key}: the script's last word is not an ayah end`);
  return { words, end: rightToLeft(end) };
}

// One of QUL's words without the spaces around it, the spaces before its pause signs written as no-break spaces
function signSpaces(text: string): string {
  return text.trim().replace(/ /g, NO_BREAK_SPACE);
}

// An ayah end with its ring: at 3:4 and 42:13 QUL's script writes only the number, which the font would draw without
// a ring, so the ring is put back
function ringed(text: string): string {
  const onlyNumber = [...text].length === 1 && (text.codePointAt(0) ?? 0) >= FIRST_NUMBER && (text.codePointAt(0) ?? 0) < FIRST_NUMBER + 286;
  return onlyNumber ? RING + text : text;
}

// Where each of our words is among the script's words of an ayah (its words, then the ayah-end marker). A word the script
// splits in two (بَعْدَ مَا, 2:181, 8:6, 13:37) takes the place of its first part. Any other difference stops the build
export function scriptPositions(ayah: QuranAyah, scriptCount: number): number[] {
  const ours = ayah.words.length;
  if (scriptCount === ours + 1) return ayah.words.map((_word, index) => index);
  const split = splitWordIndex(ayah);
  if (scriptCount === ours + 2 && split >= 0) return ayah.words.map((_word, index) => (index <= split ? index : index + 1));
  throw new Error(`${ayah.key}: ${ours} words in the text but ${scriptCount - 1} in QUL's Indo-Pak script`);
}

// Which of an ayah's words the script splits in two: the one whose letters (without the rubʿ and sajdah signs) hold a
// space. The Uthmani text cannot tell, since a pause sign follows a space there too (عَرَبِيًّا ۚ, 13:37, before بَعْدَ مَا)
export function splitWordIndex(ayah: QuranAyah): number {
  return ayah.words.findIndex((word) => word.textMatch.replace(/[۞۩]/g, '').trim().includes(' '));
}
