// Each long vowel's madd (ALIGNMENT_ENGINE §5.2, MASTER_PLAN #70): its class and the counts allowed, joined from Quran
// Lab's quran-tajweed-phonetics (NPL-1.2, owner decision 2026-11-30) onto the model's reference units, so the engine's
// readMadd knows what each long vowel may be. The reference writes a vowel and its madd letter as one long vowel (aa,
// ii, uu), and the dataset gives each of those one phone of kind "madd", in the same order; an ayah whose counts differ
// gets no entries, so no madd is read in it. Classes follow Quran Lab's engine guide: lāzim (R187, R188,
// R011_MUQATTAAT), muttaṣil (R185_MUTTASIL), free (R186_MUNFASIL, R189_AARED, R184_SILAH_KUBRA), else fixed2
import type { ReferenceModelData, ReferenceTableData } from './types.ts';

export type MaddClass = 'fixed2' | 'muttasil' | 'free' | 'lazim';

// One long vowel: its index among the ayah's units (word bars left out, as the engine's path has them), its class and
// the counts the dataset allows ("scoring")
export type LengtheningEntry = [unit: number, maddClass: MaddClass, scoring: number[]];

export interface LengtheningTable {
  model: ReferenceModelData;
  rule: string;
  ayahs: Record<string, LengtheningEntry[]>;
  // Ayahs left without entries, because their long vowels and madd phones did not pair up
  unpaired: string[];
}

// The parts of one dataset row the join reads
export interface PhonemizedAyah {
  surah: number;
  ayah: number;
  phones: { kind: string; length?: { scoring?: number[] }; rules?: string[] }[];
}

const LONG_VOWEL_NAMES = ['aa', 'ii', 'uu'];
const RULE = 'long vowels of model.reference paired in order with the kind "madd" phones of quran-tajweed-phonetics; class from rule ids as sdk.quranlab.ai/docs/engine step 11';

// The file name of the table for a model, next to its reference table
export function lengtheningFileName(model: ReferenceModelData): string {
  return `lengthening-${model.version}-${model.build.slice(0, 8)}-${model.tokensSha256.slice(0, 8)}.json`;
}

// A madd phone's class from its rule ids, the strongest first: lāzim, then muttaṣil, then free, else fixed2
export function maddClassOf(rules: readonly string[]): MaddClass {
  if (rules.some((rule) => rule.startsWith('R187') || rule.startsWith('R188') || rule === 'R011_MUQATTAAT')) return 'lazim';
  if (rules.some((rule) => rule.startsWith('R185_MUTTASIL'))) return 'muttasil';
  if (rules.some((rule) => rule === 'R186_MUNFASIL' || rule === 'R189_AARED' || rule === 'R184_SILAH_KUBRA')) return 'free';
  return 'fixed2';
}

// One ayah's entries, or null when its long vowels and madd phones do not pair up one to one
export function joinAyah(units: readonly number[], longVowelIds: ReadonlySet<number>, phones: PhonemizedAyah['phones']): LengtheningEntry[] | null {
  const longVowels = units.flatMap((unit, index) => (longVowelIds.has(unit) ? [index] : []));
  const madds = phones.filter((phone) => phone.kind === 'madd');
  if (longVowels.length !== madds.length) return null;
  return longVowels.map((unit, index) => {
    const phone = madds[index];
    return [unit, maddClassOf(phone?.rules ?? []), phone?.length?.scoring ?? [2]];
  });
}

// The table for every ayah of the reference that the dataset has
export function buildLengtheningTable(reference: ReferenceTableData, rows: Iterable<PhonemizedAyah>): LengtheningTable {
  const longVowelIds = new Set(LONG_VOWEL_NAMES.map((name) => reference.tokenNames.indexOf(name)).filter((id) => id >= 0));
  const ayahs: Record<string, LengtheningEntry[]> = {};
  const unpaired: string[] = [];
  for (const row of rows) {
    const key = `${row.surah}:${row.ayah}`;
    const words = reference.ayahs[key]?.words;
    if (words === undefined) continue;
    const entries = joinAyah(words.flatMap((word) => word.units), longVowelIds, row.phones);
    if (entries === null) unpaired.push(key);
    else if (entries.length > 0) ayahs[key] = entries;
  }
  return { model: reference.model, rule: RULE, ayahs, unpaired };
}
