// How a word ends in the written Mushaf (ALIGNMENT_ENGINE §6.3). The model's reference gives every word inside an ayah
// in waṣl form with the joins applied (أَسْفَارًۢا ends in the iqlāb م, مِن loses its nūn before ي), so the stopping form
// cannot be rebuilt from the units alone; the written word says what the ending really is. Only the last pronounced
// letter and its marks are read, plus the stop sign after the word.

// What the last pronounced letter of a word carries
export type EndingKind =
  // Tanwīn (ً ٌ ٍ), with or without a following ا or ى
  | 'tanwin'
  // A short vowel mark (fatḥa, ḍamma, kasra) and nothing after it
  | 'vowel'
  // Hāʾ al-kināya with ṣila: ـهُۥ or ـهِۦ
  | 'sila'
  // A long vowel: a madd letter (ـَا, ـِى, ـُو, ـُوا۟), a dagger alif (ـَىٰ), or an alif said only when stopping (ـَا۠)
  | 'long'
  // A consonant with sukūn, or with no mark at all (joined into the next word: idghām, ikhfāʾ, iqlāb)
  | 'consonant'
  | 'unknown';

// The waqf sign written after the word: one that invites or allows a stop (ۘ ۗ ۚ ۖ ۛ), or "do not stop" (ۙ)
export type StopSign = 'stop' | 'noStop' | null;

// The ending of one written word
export interface WrittenEnding {
  kind: EndingKind;
  // The vowel of the tanwīn, the final ḥaraka, the ṣila or the long vowel
  vowel: 'a' | 'i' | 'u' | null;
  // The last letter is tāʾ marbūṭa (ة), said t in waṣl and h at a stop
  taMarbuta: boolean;
  // The final consonant as a token name, for kind 'consonant'
  consonant: string | null;
  // A final consonant written with no mark at all: in waṣl it merges into, or is hidden before, the next word
  joinedIntoNext: boolean;
  stopSign: StopSign;
}

// One written letter and the marks on it
interface WrittenLetter {
  letter: string;
  marks: Set<string>;
}

const FATHA = 'َ';
const DAMMA = 'ُ';
const KASRA = 'ِ';
const SUKUN = 'ْ';
const FATHATAN = 'ً';
const DAMMATAN = 'ٌ';
const KASRATAN = 'ٍ';
const DAGGER_ALIF = 'ٰ';
const SMALL_WAW = 'ۥ';
const SMALL_YA = 'ۦ';
// ۟ : a letter never said (the alif after the wāw of a plural: كَذَّبُوا۟)
const ALWAYS_SILENT = '۟';
// ۠ : an alif said only when stopping (لَّـٰكِنَّا۠, ٱلظُّنُونَا۠)
const SAID_AT_STOP = '۠';
const TATWEEL = 'ـ';
const TA_MARBUTA = 'ة';
const STOP_SIGNS = new Set(['ۖ', 'ۗ', 'ۘ', 'ۚ', 'ۛ']);
const NO_STOP_SIGN = 'ۙ';
const ORNAMENTS = new Set(['۞', '۩', ' ']);

// Written letters → the model's consonant token names (the hamza seats are all ء)
const LETTER_TOKENS: Record<string, string> = {
  'ء': 'ء', 'أ': 'ء', 'إ': 'ء', 'ؤ': 'ء', 'ئ': 'ء', 'ب': 'ب', 'ت': 'ت', 'ث': 'ث', 'ج': 'ج', 'ح': 'ح', 'خ': 'خ', 'د': 'د',
  'ذ': 'ذ', 'ر': 'ر', 'ز': 'ز', 'س': 'س', 'ش': 'ش', 'ص': 'ص', 'ض': 'ض', 'ط': 'ط', 'ظ': 'ظ', 'ع': 'ع', 'غ': 'غ', 'ف': 'ف',
  'ق': 'ق', 'ك': 'ك', 'ل': 'ل', 'م': 'م', 'ن': 'ن', 'ه': 'ه', 'و': 'و', 'ي': 'ي',
};

// Reads the ending of a word from its Uthmani text
export function readWrittenEnding(text: string): WrittenEnding {
  const { letters, stopSign } = splitLetters(text);
  let last = letters.length - 1;
  while (last >= 0 && letters[last]?.marks.has(ALWAYS_SILENT) === true) last--;
  const letter = letters[last];
  const before = letters[last - 1];
  const ending = letter === undefined ? unknownEnding() : endingOf(letter, before);
  return { ...ending, stopSign };
}

// The letters of a word with their marks, and the stop sign written after it
function splitLetters(text: string): { letters: WrittenLetter[]; stopSign: StopSign } {
  const letters: WrittenLetter[] = [];
  let stopSign: StopSign = null;
  for (const character of text) {
    if (STOP_SIGNS.has(character)) stopSign = 'stop';
    else if (character === NO_STOP_SIGN) stopSign ??= 'noStop';
    else if (ORNAMENTS.has(character) || character === TATWEEL) continue;
    else if (isBaseLetter(character)) letters.push({ letter: character, marks: new Set() });
    else letters[letters.length - 1]?.marks.add(character);
  }
  return { letters, stopSign };
}

// True for an Arabic letter (not a mark): ء…ي and the wasla alif ٱ
function isBaseLetter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (code >= 0x0621 && code <= 0x063a) || (code >= 0x0641 && code <= 0x064a) || code === 0x0671;
}

// The ending carried by the last pronounced letter (and, for a silent seat of tanwīn or a madd letter, the one before)
function endingOf(letter: WrittenLetter, before: WrittenLetter | undefined): Omit<WrittenEnding, 'stopSign'> {
  const tanwin = tanwinVowel(letter.marks);
  if (tanwin !== null) return ending('tanwin', tanwin, letter.letter === TA_MARBUTA);
  const bareSeat = (letter.letter === 'ا' || letter.letter === 'ى') && shortVowel(letter.marks) === null;
  const tanwinBefore = before === undefined ? null : tanwinVowel(before.marks);
  if (bareSeat && tanwinBefore !== null) return ending('tanwin', tanwinBefore, before?.letter === TA_MARBUTA);
  if (letter.marks.has(SAID_AT_STOP)) return ending('long', 'a', false);
  const vowel = shortVowel(letter.marks);
  if (letter.letter === 'ه' && vowel !== null && (letter.marks.has(SMALL_WAW) || letter.marks.has(SMALL_YA))) return ending('sila', vowel, false);
  if (vowel !== null) return ending('vowel', vowel, letter.letter === TA_MARBUTA);
  if (letter.marks.has(DAGGER_ALIF)) return ending('long', 'a', false);
  const long = madd(letter, before);
  if (long !== null) return ending('long', long, false);
  const token = LETTER_TOKENS[letter.letter];
  if (token !== undefined) return { kind: 'consonant', vowel: null, taMarbuta: false, consonant: token, joinedIntoNext: !letter.marks.has(SUKUN) };
  return unknownEnding();
}

// A madd letter with no vowel of its own after the vowel it lengthens: ا or ى after fatḥa, ى or ي after kasra, و after ḍamma
function madd(letter: WrittenLetter, before: WrittenLetter | undefined): 'a' | 'i' | 'u' | null {
  if (letter.marks.has(SUKUN) || before === undefined) return null;
  const vowelBefore = shortVowel(before.marks);
  if ((letter.letter === 'ا' || letter.letter === 'ى') && vowelBefore === 'a') return 'a';
  if ((letter.letter === 'ى' || letter.letter === 'ي') && vowelBefore === 'i') return 'i';
  if (letter.letter === 'و' && vowelBefore === 'u') return 'u';
  return null;
}

// The vowel of a tanwīn mark, or null
function tanwinVowel(marks: Set<string>): 'a' | 'i' | 'u' | null {
  if (marks.has(FATHATAN)) return 'a';
  if (marks.has(KASRATAN)) return 'i';
  if (marks.has(DAMMATAN)) return 'u';
  return null;
}

// The short vowel mark on a letter, or null
function shortVowel(marks: Set<string>): 'a' | 'i' | 'u' | null {
  if (marks.has(FATHA)) return 'a';
  if (marks.has(KASRA)) return 'i';
  if (marks.has(DAMMA)) return 'u';
  return null;
}

// An ending of a vowel-bearing kind
function ending(kind: EndingKind, vowel: 'a' | 'i' | 'u', taMarbuta: boolean): Omit<WrittenEnding, 'stopSign'> {
  return { kind, vowel, taMarbuta, consonant: null, joinedIntoNext: false };
}

// An ending the rules do not know (the old unit rules are used instead)
function unknownEnding(): Omit<WrittenEnding, 'stopSign'> {
  return { kind: 'unknown', vowel: null, taMarbuta: false, consonant: null, joinedIntoNext: false };
}
