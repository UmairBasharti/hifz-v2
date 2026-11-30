// A translation's honorific emblems as quran.com draws them (owner, 2026-11-29: "ﷺ" in Fateh Muhammad Jalandhari's Urdu
// was a block stacked over محمد; "follow quran.com"). The Urdu Nastaliq font draws ﷺ 3.2 em tall, so in Urdu the
// emblems ﷺ and ﷻ are drawn in the Indo-Pak Nastaleeq font instead (its ﷺ is a compact 1.4 em emblem, as on
// quran.com), a little smaller, in their place in the line. The small marks above a name (ؑ, ؓ) stay as they are: the
// Urdu font draws them small, above the letter
const EMBLEMS = /([ﷺﷻ])/;

// One run of a translation's text: plain, or an emblem to draw in the emblem font
export type TranslationRun = { text: string; emblem: boolean };

// The text in runs: in Urdu split around the emblems, otherwise one plain run
export function translationRuns(text: string, language: string): TranslationRun[] {
  if (language.toLowerCase() !== 'urdu') return [{ text, emblem: false }];
  return text.split(EMBLEMS).filter((part) => part !== '').map((part) => ({ text: part, emblem: EMBLEMS.test(part) }));
}
