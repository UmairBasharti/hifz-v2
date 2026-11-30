// What a word looks like in each state (UI_UX_SPEC §2.2). The Mushaf page and "What the colours mean" both draw words
// with these, so the guide always shows exactly what the page shows
import { StyleSheet, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import type { WordView } from '../recitation/controller';
import { useColors } from '../theme';
import type { Palette } from '../theme';

export type Look = {
  color: string;
  // Drawn at opacity 0 so it keeps its place over its faint line (memorize)
  invisible: boolean;
  underline: string | null;
  dashed: boolean;
  // A short line under the word, in this colour
  dot: string | null;
  // An outlined red line under the word: it may have been skipped
  skipArrow: boolean;
};

// A word printed in ink, as on the page outside the session
export function plainLook(colors: Palette): Look {
  return { color: colors.ink, invisible: false, underline: null, dashed: false, dot: null, skipArrow: false };
}

// Colour and marks for a session word: the four marks (O1, O2). Green, the word just said; red, a big mistake (a wrong
// or skipped word, or a slip Quran Lab's strictest bar is sure of), the word in red with a red line under it (an
// outlined line for a skipped word); amber, a possible small slip (an amber line; tap to see why); grey, could not hear
// clearly (a grey line). A line under a word always means "look here", and its colour says how much (shown at full
// strength: faded red looked grey on the phone)
export function lookOf(colors: Palette, state: WordView | undefined, isLatest: boolean, wordsHidden: boolean, peeking: boolean): Look {
  const plain = plainLook(colors);
  if (state === undefined || state.mark === 'hidden') return unrecitedLook(colors, wordsHidden, peeking);
  if (state.mark === 'hinted') return { ...plain, color: colors.inkMuted };
  if (state.mark === 'skipped') return { ...plain, color: colors.jali, skipArrow: true };
  if (state.mark === 'wrong' || state.verdict === 'red') return { ...plain, color: colors.jali, dot: colors.jali };
  if (state.verdict === 'amber') return { ...plain, color: isLatest ? colors.accent : colors.ink, dot: colors.khafi };
  if (state.verdict === 'unclear') return { ...plain, color: isLatest ? colors.accent : colors.ink, dot: colors.unclear };
  // A corrected word (a slip fixed by saying it again) keeps a faint teal line: fixed, not a mark
  return { ...plain, color: isLatest ? colors.accent : colors.ink, underline: state.corrected ? colors.accentSoft : null };
}

// A word not recited yet: grey when the words are shown (read-along) or the Hint is showing it; otherwise invisible
// over its faint line (memorize)
function unrecitedLook(colors: Palette, wordsHidden: boolean, peeking: boolean): Look {
  if (!wordsHidden || peeking) return { ...plainLook(colors), color: colors.inkUnread };
  return { ...plainLook(colors), invisible: true };
}

// The line under a word, if its look has one
export function underlineOf(look: Look): ViewStyle | null {
  if (look.underline === null) return null;
  return { borderBottomWidth: 2, borderBottomColor: look.underline, borderStyle: look.dashed ? 'dashed' : 'solid' };
}

// The marks under a word (O2), drawn below it and never inside the line, so a full line keeps its width and no word is
// pushed off the screen (#28): a short line in the mark's colour for a possible slip or a word hard to hear, an outlined
// line for a word that may have been skipped, and a plus at its end (its left, the text running right to left) when
// something extra may have been said after it. Below the word, not above it: a dot among the vowel marks above looked
// like a Quranic sign (phone check, 2026-11-29). Their size follows the word's; they take no room and no touches
export function WordSigns({ look, added, size }: { look: Look; added: boolean; size: number }) {
  const colors = useColors();
  const bar = { width: Math.max(16, size * 0.9), height: Math.max(4, size * 0.14), borderRadius: Math.max(2, size * 0.07) };
  return (
    <View pointerEvents="none" style={styles.under}>
      {look.dot !== null && <View style={[bar, { backgroundColor: look.dot }]} />}
      {look.skipArrow && <View style={[bar, { borderWidth: Math.max(1.5, bar.height * 0.35), borderColor: colors.jali }]} />}
      {added && <AddedSign size={size} />}
    </View>
  );
}

// The plus at a word's end (its left) when something extra may have been said after it; the page and the ayah view
// draw the same sign (in the ayah view a red band on بِرَبِّ looked like a mark on the word itself, owner 2026-11-30)
export function AddedSign({ size }: { size: number }) {
  const colors = useColors();
  return <Text allowFontScaling={false} style={[styles.added, { color: colors.jali, fontSize: size * 0.5, lineHeight: size * 0.5, left: -size * 0.2 }]}>+</Text>;
}

const styles = StyleSheet.create({
  under: { position: 'absolute', bottom: 2, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end' },
  added: { position: 'absolute', bottom: 0, fontWeight: '700' },
});
