// The model's token vocabulary, classified by name. Ids come from the loaded model (model.tokens), never from
// constants here, so a model with reordered ids still works; only the names below carry meaning.

const BLANK_NAME = '<blk>';
const WORD_BAR_NAME = '|';
const FOREIGN_NAME = '<foreign>';
const IKHFA_NASAL_NAME = 'ں';
const SHORT_VOWEL_NAMES = ['a', 'i', 'u'];
const LONG_VOWEL_NAMES = ['aa', 'ii', 'uu'];

export type TokenKind = 'blank' | 'wordBar' | 'foreign' | 'consonant' | 'nasal' | 'shortVowel' | 'longVowel';

// The vocabulary with each token's kind, and the pairs that differ only in length (a/aa, i/ii, u/uu)
export interface Vocabulary {
  names: readonly string[];
  kinds: readonly TokenKind[];
  blank: number;
  wordBar: number;
  foreign: number;
  // Every consonant plus the ikhfāʾ nasal: what a consonant may be swapped for (the calibration's "28 + nasal")
  consonantTargets: readonly number[];
  vowels: readonly number[];
  // For a vowel id, the vowel of the other length with the same quality (a ↔ aa); -1 for anything else
  lengthPartner: readonly number[];
}

// Classifies the model's token names (in id order) into a Vocabulary, checking the special tokens exist
export function buildVocabulary(names: readonly string[]): Vocabulary {
  const kinds = names.map(classifyToken);
  const blank = requireToken(names, BLANK_NAME);
  const wordBar = requireToken(names, WORD_BAR_NAME);
  const foreign = requireToken(names, FOREIGN_NAME);
  const consonantTargets = idsWhere(kinds, (kind) => kind === 'consonant' || kind === 'nasal');
  const vowels = idsWhere(kinds, (kind) => kind === 'shortVowel' || kind === 'longVowel');
  const lengthPartner = names.map((name) => partnerOf(names, name));
  return { names, kinds, blank, wordBar, foreign, consonantTargets, vowels, lengthPartner };
}

// The kind of one token, from its name
function classifyToken(name: string): TokenKind {
  if (name === BLANK_NAME) return 'blank';
  if (name === WORD_BAR_NAME) return 'wordBar';
  if (name === FOREIGN_NAME) return 'foreign';
  if (name === IKHFA_NASAL_NAME) return 'nasal';
  if (SHORT_VOWEL_NAMES.includes(name)) return 'shortVowel';
  if (LONG_VOWEL_NAMES.includes(name)) return 'longVowel';
  return 'consonant';
}

// The id of a token that must exist, or a clear error naming it
function requireToken(names: readonly string[], name: string): number {
  const id = names.indexOf(name);
  if (id < 0) {
    throw new Error(`The model vocabulary has no "${name}" token; the engine needs it`);
  }
  return id;
}

// The ids whose kind passes the test
function idsWhere(kinds: readonly TokenKind[], test: (kind: TokenKind) => boolean): number[] {
  const ids: number[] = [];
  kinds.forEach((kind, id) => {
    if (test(kind)) ids.push(id);
  });
  return ids;
}

// The id of the same vowel at the other length, or -1
function partnerOf(names: readonly string[], name: string): number {
  const shortIndex = SHORT_VOWEL_NAMES.indexOf(name);
  if (shortIndex >= 0) return names.indexOf(LONG_VOWEL_NAMES[shortIndex] ?? '');
  const longIndex = LONG_VOWEL_NAMES.indexOf(name);
  if (longIndex >= 0) return names.indexOf(SHORT_VOWEL_NAMES[longIndex] ?? '');
  return -1;
}

// True for the six vowels
export function isVowel(vocabulary: Vocabulary, id: number): boolean {
  const kind = vocabulary.kinds[id];
  return kind === 'shortVowel' || kind === 'longVowel';
}

// True for consonants and the ikhfāʾ nasal
export function isConsonantLike(vocabulary: Vocabulary, id: number): boolean {
  const kind = vocabulary.kinds[id];
  return kind === 'consonant' || kind === 'nasal';
}

// True for a ḥaraka: a, i or u
export function isShortVowel(vocabulary: Vocabulary, id: number): boolean {
  return vocabulary.kinds[id] === 'shortVowel';
}

// True for aa, ii or uu
export function isLongVowel(vocabulary: Vocabulary, id: number): boolean {
  return vocabulary.kinds[id] === 'longVowel';
}

// True for a token that is part of recitation: not blank, word bar or foreign speech
export function isRecitationUnit(vocabulary: Vocabulary, id: number): boolean {
  const kind = vocabulary.kinds[id];
  return kind !== undefined && kind !== 'blank' && kind !== 'wordBar' && kind !== 'foreign';
}

// Token ids for a space-separated list of names, for tests and fixed prefixes such as the isti'ādha
export function idsFromNames(vocabulary: Vocabulary, spacedNames: string): number[] {
  return spacedNames.split(' ').filter((name) => name.length > 0).map((name) => requireToken(vocabulary.names, name));
}
