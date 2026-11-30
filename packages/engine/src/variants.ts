// Stopping and starting forms of a word (ALIGNMENT_ENGINE §6, MUSHAF_DATA §5.3), generated in phoneme space. The
// reference gives each ayah in ibtidāʾ form at its start, pausal at its end and waṣl inside (Phase 0 check 0.7), so a
// run that starts or ends somewhere else needs the other form, or the Scorer would flag the final vowel falsely.
// The Scorer keeps whichever candidate the audio fits best (the calibration's "lattice path closest to the decode").
import { idsFromNames, isConsonantLike, isShortVowel, isVowel } from './vocabulary.ts';
import type { Vocabulary } from './vocabulary.ts';
import type { WrittenEnding } from './written.ts';

// Named tokens the rules need
interface RuleTokens {
  hamza: number;
  nun: number;
  mim: number;
  ta: number;
  ha: number;
  shortVowels: number[];
  longA: number;
  shortA: number;
}

// Looks up the tokens the rules use
function ruleTokens(vocabulary: Vocabulary): RuleTokens {
  const [hamza, nun, ta, ha, shortA, shortI, shortU, longA, mim] = idsFromNames(vocabulary, 'ء ن ت ه a i u aa م');
  return {
    hamza: hamza ?? -1,
    nun: nun ?? -1,
    mim: mim ?? -1,
    ta: ta ?? -1,
    ha: ha ?? -1,
    shortVowels: [shortA ?? -1, shortI ?? -1, shortU ?? -1],
    longA: longA ?? -1,
    shortA: shortA ?? -1,
  };
}

// Waqf forms of a word given in waṣl form: final vowel to sukūn, tanwīn ḍamm/kasr dropped, tanwīn fatḥ to ā,
// tāʾ marbūṭa to h (§5.3)
export function waqfVariants(vocabulary: Vocabulary, units: readonly number[]): number[][] {
  const tokens = ruleTokens(vocabulary);
  const variants: number[][] = [];
  const last = units[units.length - 1] ?? -1;
  const beforeLast = units[units.length - 2] ?? -1;
  if (isShortVowel(vocabulary, last) && units.length > 1) variants.push(units.slice(0, -1));
  if (last === tokens.nun && isShortVowel(vocabulary, beforeLast) && units.length > 2) {
    variants.push(beforeLast === tokens.shortA ? [...units.slice(0, -2), tokens.longA] : units.slice(0, -2));
  }
  const taMarbuta = findTaMarbutaEnding(vocabulary, units, tokens);
  if (taMarbuta >= 0) variants.push([...units.slice(0, taMarbuta), tokens.ha]);
  return uniqueVariants(variants, units);
}

// Where a final tāʾ marbūṭa (t + vowel, optionally + n) starts, or −1
function findTaMarbutaEnding(vocabulary: Vocabulary, units: readonly number[], tokens: RuleTokens): number {
  const withTanwin = units.length >= 3 && units[units.length - 1] === tokens.nun ? units.length - 3 : -1;
  const plain = units.length >= 2 ? units.length - 2 : -1;
  for (const start of [withTanwin, plain]) {
    if (start >= 1 && units[start] === tokens.ta && isShortVowel(vocabulary, units[start + 1] ?? -1)) return start;
  }
  return -1;
}

// Ibtidāʾ forms of a word that starts with hamzat al-waṣl, for a run that starts on it mid-ayah: the glottal stop and
// a starting vowel added (ال → a; verbs take i or u by the third letter, so both are offered)
export function ibtidaVariants(vocabulary: Vocabulary, units: readonly number[], startsWithHamzatWasl: boolean): number[][] {
  if (!startsWithHamzatWasl) return [];
  const tokens = ruleTokens(vocabulary);
  return tokens.shortVowels.map((vowel) => [tokens.hamza, vowel, ...units]);
}

// Waṣl forms of an ayah-final word (given pausal) joined straight onto the next ayah: a final vowel or tanwīn comes
// back, tanwīn fatḥ ā becomes an, and h becomes tāʾ marbūṭa with its vowel
export function waslEndVariants(vocabulary: Vocabulary, units: readonly number[]): number[][] {
  const tokens = ruleTokens(vocabulary);
  const last = units[units.length - 1] ?? -1;
  const variants: number[][] = [];
  if (isConsonantLike(vocabulary, last)) {
    for (const vowel of tokens.shortVowels) {
      variants.push([...units, vowel], [...units, vowel, tokens.nun]);
    }
  }
  if (last === tokens.longA) variants.push([...units.slice(0, -1), tokens.shortA, tokens.nun]);
  if (last === tokens.ha) {
    for (const vowel of tokens.shortVowels) {
      variants.push([...units.slice(0, -1), tokens.ta, vowel], [...units.slice(0, -1), tokens.ta, vowel, tokens.nun]);
    }
  }
  return uniqueVariants(variants, units);
}

// Waṣl forms of an ayah-first word (given in ibtidāʾ form) joined from the previous ayah: hamzat al-waṣl drops
export function waslStartVariants(vocabulary: Vocabulary, units: readonly number[], startsWithHamzatWasl: boolean): number[][] {
  const tokens = ruleTokens(vocabulary);
  const startsWithGlottalVowel = units[0] === tokens.hamza && isShortVowel(vocabulary, units[1] ?? -1);
  if (!startsWithHamzatWasl || !startsWithGlottalVowel || units.length < 3) return [];
  return [units.slice(2)];
}

// Drops duplicates and the original form itself
function uniqueVariants(variants: number[][], original: readonly number[]): number[][] {
  const seen = new Set([original.join(',')]);
  return variants.filter((variant) => {
    const key = variant.join(',');
    if (variant.length === 0 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The word after the one whose ending is built, as far as the join depends on it
export interface FollowingWord {
  units: readonly number[];
  startsWithHamzatWasl: boolean;
}

// Letters before which a nūn is said plainly (iẓhār), turned into م (iqlāb), or merged into the next letter (idghām);
// before any other letter it is hidden as the nasal ں (ikhfāʾ)
const THROAT_LETTERS = 'ء ه ع ح غ خ';
const IQLAB_LETTER = 'ب';
const IDGHAM_LETTERS = 'ي ر م ل و ن';

// The stopping form of a word inside an ayah, from its waṣl units (the reference) and its written ending
// (ALIGNMENT_ENGINE §6.3); null when the stopping form is the same or the ending is not one the rules know
export function writtenStopForm(vocabulary: Vocabulary, units: readonly number[], ending: WrittenEnding, beforeHamzatWasl: boolean): number[] | null {
  const tokens = ruleTokens(vocabulary);
  const last = units[units.length - 1] ?? -1;
  if (ending.kind === 'tanwin' && ending.vowel !== null) {
    const core = stripTanwin(vocabulary, units, vowelToken(vocabulary, ending.vowel), beforeHamzatWasl);
    if (core === null) return null;
    if (ending.taMarbuta) return core[core.length - 1] === tokens.ta ? [...core.slice(0, -1), tokens.ha] : null;
    return ending.vowel === 'a' ? [...core, tokens.longA] : core;
  }
  if (ending.kind === 'vowel' && ending.taMarbuta) {
    return units[units.length - 2] === tokens.ta && isShortVowel(vocabulary, last) ? [...units.slice(0, -2), tokens.ha] : null;
  }
  if (ending.kind === 'vowel' || ending.kind === 'sila') return isVowel(vocabulary, last) && units.length > 1 ? glideToLongVowel(vocabulary, units.slice(0, -1)) : null;
  if (ending.kind === 'long') {
    const partner = vocabulary.lengthPartner[last] ?? -1;
    return isShortVowel(vocabulary, last) && partner >= 0 ? [...units.slice(0, -1), partner] : null;
  }
  if (ending.kind === 'consonant' && ending.consonant !== null) return plainConsonantEnding(vocabulary, units, ending.consonant);
  return null;
}

// A stopped yāʾ or wāw after its own vowel (فَنَسِىَ → nasiy) is written as the long vowel, as the reference writes it
function glideToLongVowel(vocabulary: Vocabulary, units: number[]): number[] {
  const [ya, waw, shortI, shortU, longI, longU] = idsFromNames(vocabulary, 'ي و i u ii uu');
  const last = units[units.length - 1];
  const before = units[units.length - 2];
  if (last === ya && before === shortI) return [...units.slice(0, -2), longI ?? -1];
  if (last === waw && before === shortU) return [...units.slice(0, -2), longU ?? -1];
  return units;
}

// The long vowel back to its glide before a vowel (nasī → nasiya), the other way round from glideToLongVowel
function longVowelToGlide(vocabulary: Vocabulary, units: readonly number[]): number[] {
  const [ya, waw, shortI, shortU, longI, longU] = idsFromNames(vocabulary, 'ي و i u ii uu');
  const last = units[units.length - 1];
  if (last === longI) return [...units.slice(0, -1), shortI ?? -1, ya ?? -1];
  if (last === longU) return [...units.slice(0, -1), shortU ?? -1, waw ?? -1];
  return [...units];
}

// The units without the tanwīn's realisation at the end: its vowel, then the nūn as said before the next word (ن, ں,
// م or nothing), or ن + i before hamzat al-waṣl; null when the units do not end that way
function stripTanwin(vocabulary: Vocabulary, units: readonly number[], vowel: number, beforeHamzatWasl: boolean): number[] | null {
  const [nun, hidden, mim, shortI] = idsFromNames(vocabulary, 'ن ں م i');
  let end = units.length;
  if (beforeHamzatWasl && units[end - 1] === shortI && units[end - 2] === nun && units[end - 3] === vowel) end -= 2;
  else if ([nun, hidden, mim].includes(units[end - 1]) && units[end - 2] === vowel) end -= 1;
  if (units[end - 1] !== vowel || end < 2) return null;
  return units.slice(0, end - 1);
}

// A consonant said plainly at a stop: the hidden ں or the iqlāb م back to ن, or a letter merged into the next word put
// back; null when the units already end on it
function plainConsonantEnding(vocabulary: Vocabulary, units: readonly number[], consonantName: string): number[] | null {
  const [consonant, nun, hidden, mim] = idsFromNames(vocabulary, `${consonantName} ن ں م`);
  const last = units[units.length - 1];
  if (consonant === undefined || last === consonant) return null;
  if (consonant === nun && (last === hidden || last === mim)) return [...units.slice(0, -1), consonant];
  return [...units, consonant];
}

// The joined ending of an ayah's last word (given pausal) said straight into the next ayah: the written vowel comes
// back, with the nūn of a tanwīn said as the next word's first letter calls for (§6.3). Usually one form; every nūn
// form when the next word is not known; none when the joined form is the same
export function writtenJoinedEndings(vocabulary: Vocabulary, units: readonly number[], ending: WrittenEnding, next: FollowingWord | null): number[][] {
  const tokens = ruleTokens(vocabulary);
  const last = units[units.length - 1] ?? -1;
  const vowel = ending.vowel === null ? -1 : vowelToken(vocabulary, ending.vowel);
  const withTa = (core: readonly number[]): number[] => (last === tokens.ha ? [...core.slice(0, -1), tokens.ta] : [...core]);
  if (ending.kind === 'tanwin' && vowel >= 0) {
    const core = ending.taMarbuta ? withTa(units) : ending.vowel === 'a' && last === tokens.longA ? units.slice(0, -1) : [...units];
    return nunForms(vocabulary, next).map((nunUnits) => [...core, vowel, ...nunUnits]);
  }
  if (ending.kind === 'vowel' && vowel >= 0) return [[...(ending.taMarbuta ? withTa(units) : longVowelToGlide(vocabulary, units)), vowel]];
  if (ending.kind === 'sila' && vowel >= 0) {
    const long = vocabulary.lengthPartner[vowel] ?? vowel;
    return [[...units, next?.startsWithHamzatWasl === true ? vowel : long]];
  }
  if (ending.kind === 'long' && next?.startsWithHamzatWasl === true) {
    const partner = vocabulary.lengthPartner[last] ?? -1;
    return isVowel(vocabulary, last) && !isShortVowel(vocabulary, last) && partner >= 0 ? [[...units.slice(0, -1), partner]] : [];
  }
  if (ending.kind === 'consonant' && next?.startsWithHamzatWasl === true) return [[...units, tokens.shortVowels[1] ?? -1]];
  if (ending.kind === 'consonant' && ending.joinedIntoNext && last === tokens.nun) return nunForms(vocabulary, next).filter((nunUnits) => nunUnits.length < 2).map((nunUnits) => [...units.slice(0, -1), ...nunUnits]);
  // Any other unmarked final letter merges into the next word's first letter, which the reference writes once there;
  // a mīm stays before ب (ikhfāʾ shafawī) and merges only into another mīm
  const mergesIntoNext = last !== tokens.mim || next?.units[0] === tokens.mim;
  if (ending.kind === 'consonant' && ending.joinedIntoNext && mergesIntoNext && units.length > 1) return [units.slice(0, -1)];
  return [];
}

// How a nūn sākin or tanwīn is said before the next word: ن i before hamzat al-waṣl, ن before a throat letter, م
// before ب, nothing before an idghām letter, ں otherwise; every form when the next word is not known
function nunForms(vocabulary: Vocabulary, next: FollowingWord | null): number[][] {
  const [nun, hidden, mim, shortI] = idsFromNames(vocabulary, 'ن ں م i');
  const all = [[nun], [hidden], [mim], [], [nun, shortI]].map((form) => form.filter((unit) => unit !== undefined));
  if (next === null) return all;
  if (next.startsWithHamzatWasl) return [[nun ?? -1, shortI ?? -1]];
  const first = vocabulary.names[next.units[0] ?? -1] ?? '';
  if (THROAT_LETTERS.split(' ').includes(first)) return [[nun ?? -1]];
  if (first === IQLAB_LETTER) return [[mim ?? -1]];
  if (IDGHAM_LETTERS.split(' ').includes(first)) return [[]];
  return [[hidden ?? -1]];
}

// The token of a short vowel by its letter
function vowelToken(vocabulary: Vocabulary, vowel: 'a' | 'i' | 'u'): number {
  return idsFromNames(vocabulary, vowel)[0] ?? -1;
}
