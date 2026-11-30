// One ayah's words laid out as the Mushaf pages lay them (owner, 2026-11-29: in the ayah view the Indo-Pak stop signs ran
// into the words beside them, while the pages, after many rounds of fixes, draw them right). Each word and the ayah end
// is its own box with the room the page gives it, the line wrapping right to left: on Indo-Pak the room the build
// measured for every word and ayah end, on Madani a small gap between page glyphs; each glyph sits between the room
// spaces that keep its tails from being cut. In a recitation each word is the page's own WordGlyph (owner, 2026-11-30:
// "the difference between ayah and reading mode should be only of what the user sees"), so its colours, the lines and
// signs under it, the buzz, the hint's glimmer, the fade as it appears, tapping and holding are the page's
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { indoPakEndRoom, indoPakWordRoom, INDOPAK_FAMILY } from '../data/indopak';
import { pageFontFamily, UTHMANIC_FAMILY } from '../data/quran';
import type { AppAyah, AppWord } from '../data/quran';
import { useColors } from '../theme';
import { roomyGlyph, withRoom, WordGlyph, wordGlyphProps } from './PageWord';
import type { PageProps } from './PageWord';

// Outside a recitation, a word's colour; opacity 0 hides a word in its place (the Madani page fonts ignore a
// transparent colour: hidden ayahs showed in black, owner 2026-11-29)
export type WordPaint = { color: string; opacity?: number };

type AyahWordsProps = {
  ayah: AppAyah;
  indoPak: boolean;
  size: number;
  // Outside a recitation (the reader): each word's paint
  paintOf?: (word: AppWord) => WordPaint | undefined;
  // In a recitation: what the page's words are drawn from
  session?: PageProps;
  // The ayah-end mark unseen too (a whole ayah covered, or its number hidden until its last word is said)
  hideEnd?: boolean;
  // Outside a recitation: a word tapped (the reader's sound sheet)
  onPlainPress?: (word: AppWord) => void;
};

// The gap between Madani page glyphs, in em (their own spacing is part of the line's justification on the page)
const MADANI_GAP_EM = 0.18;

// The ayah's words and its end, wrapping right to left
export function AyahWords({ ayah, indoPak, size, paintOf, session, hideEnd = false, onPlainPress }: AyahWordsProps) {
  const colors = useColors();
  const fontSize = indoPak ? size * 0.9 : size;
  const lineHeight = indoPak ? size * 2.2 : size * 1.9;
  const endRoom = indoPak ? indoPakEndRoom(ayah.key) : null;
  return (
    <View style={styles.line}>
      {ayah.words.map((word) => {
        const room = indoPak ? indoPakWordRoom(word.key) : { before: MADANI_GAP_EM / 2, after: MADANI_GAP_EM / 2 };
        const box = [styles.word, { marginRight: room.before * fontSize, marginLeft: room.after * fontSize }];
        const writing = { fontFamily: familyOf(word, indoPak), text: word.glyph ?? word.textUthmani };
        if (session !== undefined) {
          const token = { kind: 'word' as const, key: word.key, word, surah: session.sessionSurah };
          return (
            <View key={word.key} style={box}>
              <WordGlyph token={token} {...wordGlyphProps(session, token, { fontSize, lineHeight }, writing)} />
            </View>
          );
        }
        const paint = paintOf?.(word);
        const glyph = (
          <Text allowFontScaling={false} style={[{ fontFamily: writing.fontFamily, fontSize, lineHeight, color: paint?.color ?? colors.ink, opacity: paint?.opacity ?? 1 }, roomyGlyph(fontSize)]}>
            {withRoom(writing.text)}
          </Text>
        );
        if (onPlainPress === undefined || paint?.opacity === 0) return <View key={word.key} style={box}>{glyph}</View>;
        return (
          <Pressable key={word.key} style={box} onPress={() => onPlainPress(word)} accessibilityRole="button" accessibilityLabel={word.textUthmani}>
            {glyph}
          </Pressable>
        );
      })}
      {ayah.end !== null && (
        <View style={[styles.word, endRoom === null ? { marginRight: (MADANI_GAP_EM / 2) * fontSize } : { marginRight: endRoom.before * fontSize, marginLeft: endRoom.after * fontSize }]}>
          <Text allowFontScaling={false} style={[{ fontFamily: indoPak ? INDOPAK_FAMILY : pageFontFamily(ayah.end.page), fontSize, lineHeight, color: colors.ink, opacity: hideEnd ? 0 : 1 }, roomyGlyph(fontSize)]}>
            {withRoom(ayah.end.glyph)}
          </Text>
        </View>
      )}
    </View>
  );
}

// The font a word is drawn in: the Indo-Pak font, its Madani page's font, or the Uthmani font while its page is not ready
function familyOf(word: AppWord, indoPak: boolean): string {
  if (indoPak) return INDOPAK_FAMILY;
  return word.glyph !== null && word.page !== null ? pageFontFamily(word.page) : UTHMANIC_FAMILY;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center' },
  word: { overflow: 'visible' },
});
