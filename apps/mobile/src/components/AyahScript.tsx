// One ayah drawn as the chosen Mushaf draws it (#72), for the ayah view, Search and "Recite to find an ayah": on
// Indo-Pak, its Indo-Pak text and end mark in the Indo-Pak font; on Madani, each word's own glyph in its page's font
// (KFGQPC print), with the ayah-end ornament. Whole ayahs are laid out word by word as the pages lay them (AyahWords:
// the Indo-Pak stop signs no longer run into the words beside them, 2026-11-29); a preview cut to a few lines stays
// one run of text. A Madani ayah whose juz is not on the phone yet is shown in the Uthmani text with the fallback font
// until it is
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { INDOPAK_FAMILY, indoPakSurah, isIndoPakFontLoaded, loadIndoPakFont } from '../data/indopak';
import { juzsOfPage, loadedAyah, loadPageFonts, pageFontFamily, useTextRevision, UTHMANIC_FAMILY } from '../data/quran';
import type { AppAyah, AppWord } from '../data/quran';
import { isJuzOnPhone, loadJuzs } from '../data/packs';
import { useSettings } from '../recitation/settings';
import { makeStyles } from '../theme';
import { AyahWords } from './AyahWords';

const SIZE = 24;

type AyahScriptProps = {
  surah: number;
  ayah: number;
  // The Madani page the ayah begins on, and its Uthmani text (shown until the page's glyphs are ready)
  madaniPage: number;
  uthmaniText: string;
  numberOfLines?: number;
  // The text size (24 in Search; the ayah view's A− / A+ choose it there)
  size?: number;
  // Hidden (the ayah view's Hide words): every word and the ayah end keep their places, unseen
  hidden?: boolean;
  // A word tapped (the reader: its sound sheet, as on the pages)
  onWordPress?: (word: AppWord) => void;
};

// A word drawn unseen in its place (by opacity: the page fonts ignore a transparent colour)
const UNSEEN = { color: 'transparent', opacity: 0 };

// The ayah in the script of the Mushaf in use
export function AyahScript(props: AyahScriptProps) {
  const indoPak = useSettings().mushafStyle === 'indopak';
  return indoPak ? <IndoPakAyah {...props} /> : <MadaniAyah {...props} />;
}

// The text of an ayah as the Mushaf in use writes it, for Copy and Share
export function ayahTextFor(indoPak: boolean, surah: number, ayah: number, uthmaniText: string): string {
  if (!indoPak) return uthmaniText;
  const found = indoPakSurah(surah)?.ayahs.find((entry) => entry.ayah === ayah);
  return found === undefined ? uthmaniText : found.words.map((word) => word.glyph ?? word.textUthmani).join(' ');
}

// Indo-Pak: the words and the ayah-end mark as the Indo-Pak pages write them, once the font is loaded
function IndoPakAyah({ surah, ayah, uthmaniText, numberOfLines, size = SIZE, hidden = false, onWordPress }: AyahScriptProps) {
  const styles = useStyles();
  const sizes = sizeStyles(size);
  const [fontReady, setFontReady] = useState(isIndoPakFontLoaded());
  useEffect(() => {
    if (!fontReady) void loadIndoPakFont().then(() => setFontReady(true));
  }, [fontReady]);
  const found = indoPakSurah(surah)?.ayahs.find((entry) => entry.ayah === ayah);
  if (found === undefined || !fontReady) return <Text style={[styles.fallback, sizes.fallback, hidden && UNSEEN]} numberOfLines={numberOfLines}>{uthmaniText}</Text>;
  if (numberOfLines === undefined) return <AyahWords ayah={found} indoPak size={size} paintOf={hidden ? () => UNSEEN : undefined} hideEnd={hidden} onPlainPress={onWordPress} />;
  const text = [...found.words.map((word) => word.glyph ?? word.textUthmani), found.end?.glyph ?? ''].join(' ');
  return <Text style={[styles.indoPak, sizes.indoPak]} numberOfLines={numberOfLines}>{text}</Text>;
}

// Madani: every word's glyph in its page's font, once the ayah's juz and page fonts are loaded
function MadaniAyah({ surah, ayah, madaniPage, uthmaniText, numberOfLines, size = SIZE, hidden = false, onWordPress }: AyahScriptProps) {
  const styles = useStyles();
  const sizes = sizeStyles(size);
  useTextRevision();
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let current = true;
    void prepareMadaniAyah(surah, ayah, madaniPage).then((ready) => {
      if (current) setFontsReady(ready);
    });
    return () => {
      current = false;
    };
  }, [surah, ayah, madaniPage]);
  const found = loadedAyah(surah, ayah);
  if (found === undefined || !fontsReady) return <Text style={[styles.fallback, sizes.fallback, hidden && UNSEEN]} numberOfLines={numberOfLines}>{uthmaniText}</Text>;
  if (numberOfLines === undefined) return <AyahWords ayah={found} indoPak={false} size={size} paintOf={hidden ? () => UNSEEN : undefined} hideEnd={hidden} onPlainPress={onWordPress} />;
  return (
    <Text allowFontScaling={false} style={[styles.madani, sizes.madani]} numberOfLines={numberOfLines}>
      {found.words.map((word, index) => (
        <Text key={word.key} style={{ fontFamily: pageFontFamily(word.page ?? madaniPage) }}>
          {index > 0 ? ' ' : ''}
          {word.glyph ?? word.textUthmani}
        </Text>
      ))}
      {found.end !== null && <Text style={{ fontFamily: pageFontFamily(found.end.page) }}>{` ${found.end.glyph}`}</Text>}
    </Text>
  );
}

// Loads what a Madani ayah needs to be drawn with its glyphs: its juz (when it is on the phone) and its pages' fonts.
// False when its juz still needs a download
async function prepareMadaniAyah(surah: number, ayah: number, madaniPage: number): Promise<boolean> {
  const juzs = juzsOfPage(madaniPage).filter(isJuzOnPhone);
  if (juzs.length === 0 || !(await loadJuzs(juzs))) return false;
  const found = loadedAyah(surah, ayah);
  if (found === undefined) return false;
  await loadPageFonts(pagesOf(found));
  return true;
}

// The pages an ayah's words and end ornament are on
function pagesOf(ayah: AppAyah): number[] {
  const pages = new Set<number>();
  for (const word of ayah.words) if (word.page !== null) pages.add(word.page);
  if (ayah.end !== null) pages.add(ayah.end.page);
  return [...pages];
}

// The text and line sizes of each script at one size (the Indo-Pak and fallback fonts draw a little larger, so they
// are set a little smaller to look the same)
function sizeStyles(size: number) {
  return {
    madani: { fontSize: size, lineHeight: size * 1.9 },
    indoPak: { fontSize: size * 0.9, lineHeight: size * 2.2 },
    fallback: { fontSize: size * 0.92, lineHeight: size * 1.7 },
  };
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  madani: { color: colors.ink, textAlign: 'right', writingDirection: 'rtl' },
  indoPak: { fontFamily: INDOPAK_FAMILY, color: colors.ink, textAlign: 'right', writingDirection: 'rtl' },
  fallback: { fontFamily: UTHMANIC_FAMILY, color: colors.ink, textAlign: 'right', writingDirection: 'rtl' },
}));
