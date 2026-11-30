// The names of the vowel marks (harakāt) the app shows, in the naming the learner knows (O12, #36): the Arabic names
// (fatḥa, kasra, ḍamma, sukūn, shadda, tanwīn) with the Madani Mushaf, and the names South Asian learners are taught
// (zabar, zer, pesh, jazm, tashdīd, do zabar…) with the Indo-Pak Mushaf. The names are messages (harakat.* in
// i18n/en.ts). Pure, so the tests can run it
import { t } from '../i18n/index.ts';
import type { MushafStyle } from './settings-schema.ts';

export type HarakatNaming = 'arabic' | 'indopak';

// The marks a learner may be told about. The model's own vowel sounds are short a, i, u and long aa, ii, uu, plus the
// nasal (ں) of ikhfāʾ; a sukūn, shadda or tanwīn is not a sound of its own, but it names what a sound was missing from
export type Mark = 'fatha' | 'kasra' | 'damma' | 'sukun' | 'shadda' | 'tanwinFath' | 'tanwinKasr' | 'tanwinDamm' | 'longA' | 'longI' | 'longU' | 'nasal';

// The model's vowel sounds, by their unit name
const VOWEL_UNITS: Record<string, Mark> = { a: 'fatha', i: 'kasra', u: 'damma', aa: 'longA', ii: 'longI', uu: 'longU', 'ں': 'nasal' };

// The naming that goes with a Mushaf style
export function namingFor(style: MushafStyle): HarakatNaming {
  return style === 'indopak' ? 'indopak' : 'arabic';
}

// A mark's name in a naming, with the mark drawn on a tatweel where it has one ("ـَ zabar")
export function markName(mark: Mark, naming: HarakatNaming): string {
  return t(`harakat.${naming}.${mark}`);
}

// The name of one of the model's sounds: a vowel by its mark's name, anything else (a letter) as it is
export function soundName(unit: string, naming: HarakatNaming): string {
  const mark = VOWEL_UNITS[unit];
  return mark === undefined ? unit : markName(mark, naming);
}
