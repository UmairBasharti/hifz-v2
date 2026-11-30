// How each line of an Indo-Pak page fills the width, as a full line of the Madani print does. The Indo-Pak font's words
// are not cut to the printed line lengths the way the Madani page fonts are, so a line drawn as written is up to an
// eighth wider or narrower than the line. A full line first gets a little more space between its words; what is still
// missing is made up by stretching the line slightly (as a calligrapher lengthens letters), and a line that is too long
// is narrowed slightly. Only a surah's short last line is centred as it is. Line widths come from the build, so this is
// plain arithmetic: no measuring on the phone. The build lays every line out with these same rules to check that no
// word's ink touches another's (build-indopak.ts), so a change here must be made there too
// The usual space between words, and the most the space grows before a line is stretched
const WORD_GAP_EM = 0.15;
const LOOSE_GAP_EM = 0.35;
// The most a line is stretched or narrowed (beyond that a long line is also drawn a little smaller)
const MAX_STRETCH = 1.12;
const MAX_NARROW = 0.86;
// A stretched or narrowed line fills this share of the width; the space between words takes up the rest, so a word
// that is a little wider on the phone than in the build still fits
const FILL_SHARE = 0.99;
// A surah's last line narrower than this share of the width is a short line: centred, not stretched
const SHORT_LINE_SHARE = 0.8;

// How one line is drawn: its text size, the space between its words, and either centred at its own width or laid
// out `width` wide and stretched (or narrowed) by `scale` to fill the line
export type LineFit =
  | { kind: 'centred'; fontSize: number; gap: number }
  | { kind: 'full'; fontSize: number; gap: number; width: number; scale: number };

// The fit of a line of `tokenCount` words and ayah markers, `inkEm` wide side by side, on a page of `contentWidth`; a
// line that may be short (a surah's last, or on a decorated first page) is centred when it is. nominalEm is the width
// the text size is chosen for, from the data: the median full line with the usual space between its words, plus 4%, so
// the words stay close together as in print (the owner's reference, 2026-11-21): about 16 em on 15-line pages, 13.5 on
// 13-line pages. pixelRatio (the phone's pixels per point) rounds the text size down to whole pixels (wholePixels)
export function fitIndoPakLine(tokenCount: number, inkEm: number, mayBeShort: boolean, contentWidth: number, nominalEm: number, pixelRatio?: number): LineFit {
  const fontSize = wholePixels(contentWidth / nominalEm, pixelRatio);
  const gaps = Math.max(0, tokenCount - 1);
  const natural = (inkEm + gaps * WORD_GAP_EM) * fontSize;
  if (mayBeShort && natural < contentWidth * SHORT_LINE_SHARE) return { kind: 'centred', fontSize, gap: WORD_GAP_EM * fontSize };
  const scale = fillScale(natural, natural + gaps * (LOOSE_GAP_EM - WORD_GAP_EM) * fontSize, contentWidth);
  if (scale >= MAX_NARROW) return { kind: 'full', fontSize, gap: WORD_GAP_EM * fontSize, width: contentWidth / scale, scale };
  // Too long to narrow that far: the line is also drawn a little smaller
  const smaller = wholePixels((fontSize * scale) / MAX_NARROW, pixelRatio);
  return { kind: 'full', fontSize: smaller, gap: WORD_GAP_EM * smaller, width: contentWidth / MAX_NARROW, scale: MAX_NARROW };
}

// A text size rounded down to whole pixels. Android draws text at a whole number of pixels, rounding the size up
// (React Native's TextAttributeProps), which made full lines up to 1.6% wider than their measured width on the owner's
// phone, running into the page margin (2026-11-28). Rounded down here (a hair under, so rounding up keeps it), a line
// never grows past its width. Without pixelRatio (the tests) the size is left as it is
export function wholePixels(size: number, pixelRatio?: number): number {
  if (pixelRatio === undefined) return size;
  return (Math.floor(size * pixelRatio) - 0.001) / pixelRatio;
}

// How much a line is stretched (above 1) or narrowed (below 1): stretched only when even the loosest spacing leaves it
// short, narrowed when it does not fit with the usual spacing
function fillScale(natural: number, loosest: number, contentWidth: number): number {
  if (loosest < contentWidth) return Math.min(MAX_STRETCH, contentWidth / loosest);
  if (natural > contentWidth * FILL_SHARE) return (contentWidth * FILL_SHARE) / natural;
  return 1;
}
