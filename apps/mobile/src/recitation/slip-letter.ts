// Which letter of a word a possible slip is about, so the word's detail sheet can show it in red (UI_UX_SPEC §5.5).
// The Scorer names a sound of the word (a consonant, or a vowel after one); this finds the written letter for it. It
// is deliberately cautious: whenever the sounds and the letters do not line up one to one (a silent letter, a madd
// letter, a sun letter after al-, ة read as ه), it returns null and the sheet shows the whole word, so it never points
// at the wrong letter. Pure, so node can test it (apps/mobile/test/slip-letter.test.ts)

// The written letters each consonant sound can be spelled with (its hamza seats, ة for t or h)
const LETTERS_OF_CONSONANT: Record<string, string> = {
  'ء': 'أإؤئءآ', 'ب': 'ب', 'ت': 'تة', 'ث': 'ث', 'ج': 'ج', 'ح': 'ح', 'خ': 'خ', 'د': 'د', 'ذ': 'ذ', 'ر': 'ر',
  'ز': 'ز', 'س': 'س', 'ش': 'ش', 'ص': 'ص', 'ض': 'ض', 'ط': 'ط', 'ظ': 'ظ', 'ع': 'ع', 'غ': 'غ', 'ف': 'ف',
  'ق': 'ق', 'ك': 'ك', 'ل': 'ل', 'م': 'م', 'ن': 'ن', 'ه': 'هة', 'و': 'و', 'ي': 'ي',
};
const CONSONANT_CLASSES = new Set(['cons_sub', 'cons_del']);
const VOWEL_CLASSES = new Set(['vowel_sub', 'vowel_del', 'short_to_long', 'long_to_short']);
// A word started mid-ayah with hamzat al-waṣl is scored with ء + vowel in front, two units more than its reference
const IBTIDA_UNITS = 2;

// A possible slip as the sheet knows it: its class, its place among the word's sounds, and the sound expected there
export type SlipSound = { siteClass: string; unitIndex: number; expected: string };

// What the sheet knows about the word
export type SlipWord = { text: string; units: readonly string[]; startsWithHamzatWasl: boolean; firstOfAyah: boolean };

// The [start, end) characters of the letter a slip is about (the letter and its marks), or null when unsure
export function slipLetter(word: SlipWord, slip: SlipSound): { start: number; end: number } | null {
  const runs = consonantRuns(word.units);
  const run = targetRun(word, slip, runs);
  if (run === null) return null;
  const sameSound = runs.filter((candidate) => candidate.name === run.name);
  const letters = letterSpans(word.text, LETTERS_OF_CONSONANT[run.name] ?? '');
  if (letters.length !== sameSound.length) return null;
  return letters[sameSound.indexOf(run)] ?? null;
}

// A consonant sound in the word: its name and the units it spans (a doubled consonant, shadda, is one run)
type Run = { name: string; first: number; last: number };

// The word's consonant sounds in order, with a doubled consonant counted once
function consonantRuns(units: readonly string[]): Run[] {
  const runs: Run[] = [];
  units.forEach((name, index) => {
    if (LETTERS_OF_CONSONANT[name] === undefined) return;
    const previous = runs[runs.length - 1];
    if (previous !== undefined && previous.name === name && previous.last === index - 1) previous.last = index;
    else runs.push({ name, first: index, last: index });
  });
  return runs;
}

// The consonant the slip is about: the consonant itself, or the one a vowel follows
function targetRun(word: SlipWord, slip: SlipSound, runs: Run[]): Run | null {
  const shifted = word.startsWithHamzatWasl && !word.firstOfAyah;
  if (CONSONANT_CLASSES.has(slip.siteClass)) return consonantAt(runs, slip, shifted);
  if (VOWEL_CLASSES.has(slip.siteClass) && !shifted) return runBefore(runs, slip.unitIndex);
  return null;
}

// The run of the expected consonant at the slip's place (its place may be two later when the word was scored with
// the ibtidāʾ glottal start), or the only run of that consonant; null when that leaves more than one
function consonantAt(runs: Run[], slip: SlipSound, shifted: boolean): Run | null {
  const places = shifted ? [slip.unitIndex, slip.unitIndex - IBTIDA_UNITS] : [slip.unitIndex];
  const matching = runs.filter((run) => run.name === slip.expected && places.some((place) => run.first <= place && place <= run.last));
  if (matching.length === 1) return matching[0] ?? null;
  const all = runs.filter((run) => run.name === slip.expected);
  return all.length === 1 ? (all[0] ?? null) : null;
}

// The last consonant before a vowel's place
function runBefore(runs: Run[], unitIndex: number): Run | null {
  const before = runs.filter((run) => run.last < unitIndex);
  return before[before.length - 1] ?? null;
}

// The [start, end) spans of every letter of the given set in the text, each with the marks that follow it
function letterSpans(text: string, letters: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  for (let index = 0; index < text.length; index++) {
    if (!letters.includes(text[index] ?? '')) continue;
    let end = index + 1;
    while (end < text.length && isMark(text.charCodeAt(end))) end++;
    spans.push({ start: index, end });
  }
  return spans;
}

// True for an Arabic mark that sits on the letter before it (harakāt, shadda, sukūn, small letters, madd and pause signs)
function isMark(code: number): boolean {
  return (code >= 0x064b && code <= 0x065f) || code === 0x0670 || (code >= 0x06d6 && code <= 0x06ed);
}
