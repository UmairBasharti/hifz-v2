// A surah's calligraphic name: one glyph of the surah-name font (QUL header-surah-name), as printed inside the Mushaf's
// frame. The font has every surah but Al-Fātiḥah, whose name is written in the Uthmanic text font instead
import { StyleSheet, Text } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import { SURAH_NAME_FAMILY, surahNameLigature, UTHMANIC_FAMILY } from '../data/quran';

// Al-Fātiḥah's name as the other glyphs write theirs ("Sūrat …"), a little smaller since the glyphs carry spacing
const FATIHAH_NAME = 'سُورَةُ ٱلْفَاتِحَةِ';
const TEXT_NAME_SCALE = 0.55;

type Props = { surah: number; size: number; color: string; style?: StyleProp<TextStyle> };

// The name, at a font size that matches the surah-name glyphs
export function SurahName({ surah, size, color, style }: Props) {
  if (surah !== 1) {
    return <Text allowFontScaling={false} style={[styles.glyph, { fontSize: size, lineHeight: size, color }, style]}>{surahNameLigature(surah)}</Text>;
  }
  const textSize = size * TEXT_NAME_SCALE;
  return (
    <Text allowFontScaling={false} style={[styles.text, { fontSize: textSize, lineHeight: textSize * 1.6, color }, style]}>
      {FATIHAH_NAME}
    </Text>
  );
}

const styles = StyleSheet.create({
  glyph: { fontFamily: SURAH_NAME_FAMILY, includeFontPadding: false, textAlign: 'center' },
  text: { fontFamily: UTHMANIC_FAMILY, includeFontPadding: false, textAlign: 'center', writingDirection: 'rtl' },
});
