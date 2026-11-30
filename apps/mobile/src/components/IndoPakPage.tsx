// One page of the Indo-Pak Mushaf (MUSHAF_DATA §6) in the design of the Madani pages (the owner's wish, 2026-11-21): the
// same clean white page, margins and line height, the same ornate surah frames, and the page number below; the words in
// QUL's Indo-Pak text drawn by QUL's Indo-Pak font (MUSHAF_DATA §6.3), which places every sign, label, ayah ring, number
// and ruku sign as a printed Indo-Pak Mushaf does (owner, 2026-11-28), for readers who are not native Arabic speakers.
// Each word and ayah end keeps the room the build gave it, so no ink touches the next word, and every full line fills
// the width (indopak-fit.ts), from line widths measured at build time, so a page draws at once like a Madani page. The
// para and manzil sit beside the page number
import { memo, useEffect, useMemo, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { endsSurah, indoPakBismillah, indoPakEndRoom, indoPakLineWidths, indoPakNominalLineEm, indoPakPageDetails, indoPakPageLines, indoPakWordRoom, INDOPAK_FAMILY, isIndoPakFontLoaded, loadIndoPakFont } from '../data/indopak';
import type { IndoPakPageDetails, IndoPakRoom } from '../data/indopak';
import { pageShapeFor } from '../data/edition';
import { fitIndoPakLine, wholePixels } from '../data/indopak-fit';
import type { PageLine, PageToken } from '../data/quran';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { FadeInText } from './Motion';
import { PAGE_NUMBER_HEIGHT, PAGE_PADDING, PAGE_PADDING_BOTTOM, PAGE_PADDING_TOP, pageGeometry, SurahFrame } from './MushafPage';
import { ayahNumberHidden, makeSamePageView, REVEAL_FADE_MS, roomyGlyph, UNCLIPPED, withRoom, WordGlyph, wordGlyphProps } from './PageWord';
import type { PageProps } from './PageWord';

// The page, drawn once the Indo-Pak font is loaded
export const IndoPakPage = memo(function IndoPakPage(props: PageProps) {
  const styles = useStyles();
  const fontReady = useIndoPakFont();
  const lines = useMemo(() => indoPakPageLines(props.page), [props.page]);
  const widths = indoPakLineWidths(props.page);
  const details = indoPakPageDetails(props.page);
  const { contentWidth, lineHeight, height } = pageGeometry(props.width, pageShapeFor('indopak'));
  return (
    <View style={[styles.page, { height }]}>
      {fontReady &&
        lines.map((line) => (
          <View key={line.line} style={[styles.line, { height: lineHeight }]}>
            <IndoPakLine {...props} line={line} inkEm={widths[line.line - 1] ?? 0} contentWidth={contentWidth} lineHeight={lineHeight} />
          </View>
        ))}
      <PageFooter page={props.page} details={details} />
    </View>
  );
}, makeSamePageView<PageProps>(indoPakPageLines));

// True once the Indo-Pak font is loaded; loads it the first time a page is drawn
function useIndoPakFont(): boolean {
  const [ready, setReady] = useState(isIndoPakFontLoaded);
  useEffect(() => {
    if (ready) return;
    let current = true;
    void loadFontThen(() => {
      if (current) setReady(true);
    });
    return () => {
      current = false;
    };
  }, [ready]);
  return ready;
}

// Loads the Indo-Pak font, then reports it is ready (a failed load leaves the page blank and says why in the log)
async function loadFontThen(onReady: () => void): Promise<void> {
  try {
    await loadIndoPakFont();
    onReady();
  } catch (error) {
    console.warn(`Loading the Indo-Pak font failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type LineProps = PageProps & { line: PageLine; inkEm: number; contentWidth: number; lineHeight: number };

// One of the page's lines: words, a surah's frame, the Bismillah, or an empty filler line
function IndoPakLine(props: LineProps) {
  const styles = useStyles();
  const { line, contentWidth, lineHeight } = props;
  if (line.kind === 'header') return <SurahFrame surahNumber={line.surah.number} width={contentWidth} lineHeight={lineHeight} />;
  if (line.kind === 'bismillah') return <Bismillah {...props} surahNumber={line.surah.number} />;
  if (line.kind === 'blank') return null;
  // A surah's short last line, and the short lines of the decorated first pages (Al-Fatihah, the start of Al-Baqarah), are
  // centred, not stretched, as the Madani pages draw them
  const fit = fitIndoPakLine(line.tokens.length, props.inkEm, endsSurah(line) || props.page <= 2, contentWidth, indoPakNominalLineEm(), PixelRatio.get());
  const fitStyle = fit.kind === 'centred' ? { columnGap: fit.gap } : { columnGap: fit.gap, width: fit.width, transform: [{ scaleX: fit.scale }] };
  const sizes = { fontSize: fit.fontSize, lineHeight };
  return (
    <View style={[styles.wordsRow, fitStyle]}>
      {line.tokens.map((token) =>
        token.kind === 'word' ? (
          <View key={token.key} style={roomStyle(indoPakWordRoom(token.key), fit.fontSize)}>
            <WordGlyph token={token} {...wordGlyphProps(props, token, sizes, { fontFamily: INDOPAK_FAMILY, text: token.word.glyph ?? token.word.textUthmani })} />
          </View>
        ) : (
          <AyahEnd key={token.key} token={token} sizes={sizes} hidden={ayahNumberHidden(props, token)} />
        ),
      )}
    </View>
  );
}

// The room the build gave a word or ayah end, as margins. The row runs right to left (row-reverse), so the room before
// it is on its right and the room after it on its left
function roomStyle(room: IndoPakRoom, fontSize: number): { marginRight: number; marginLeft: number } {
  return { marginRight: room.before * fontSize, marginLeft: room.after * fontSize };
}

// The ayah end as QUL's font draws it (ring, number, signs, ruku sign, labels), in ink and always visible so the learner
// sees where each ayah ends, fading in like the words. Hidden, it keeps its place
function AyahEnd({ token, sizes, hidden }: { token: Extract<PageToken, { kind: 'end' }>; sizes: { fontSize: number; lineHeight: number }; hidden: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const textStyle = [styles.word, sizes, roomyGlyph(sizes.fontSize)];
  return (
    <View style={roomStyle(indoPakEndRoom(token.ayahKey), sizes.fontSize)}>
      {hidden ? (
        <Text allowFontScaling={false} style={[...textStyle, styles.invisible]}>{withRoom(token.glyph)}</Text>
      ) : (
        <FadeInText allowFontScaling={false} durationMs={REVEAL_FADE_MS} style={[...textStyle, { color: colors.ink }]}>{withRoom(token.glyph)}</FadeInText>
      )}
    </View>
  );
}

// The Bismillah above a surah, written out in the Indo-Pak script and centred; it turns green while it is what was
// just heard
function Bismillah(props: LineProps & { surahNumber: number }) {
  const styles = useStyles();
  const colors = useColors();
  const heard = props.surahNumber === props.sessionSurah && props.latestKey !== null && props.latestKey.startsWith(`${props.surahNumber}:0:`);
  const fontSize = wholePixels(props.contentWidth / indoPakNominalLineEm(), PixelRatio.get());
  return (
    <View style={styles.wordsRow}>
      <Text allowFontScaling={false} style={[styles.word, { fontSize, lineHeight: props.lineHeight, color: heard ? colors.accent : colors.ink }, UNCLIPPED]}>{withRoom(indoPakBismillah())}</Text>
    </View>
  );
}

// Below the lines: the manzil on the left, the page number in the middle (as on the Madani pages), the para's number
// and name on the right, in one line of text so the Arabic name sits on the same baseline as the number
function PageFooter({ page, details }: { page: number; details: IndoPakPageDetails }) {
  const styles = useStyles();
  return (
    <View style={styles.footer}>
      <Text allowFontScaling={false} style={[styles.footerSide, styles.footerLeft]}>{t('mushaf.manzil', { manzil: details.manzil })}</Text>
      <Text allowFontScaling={false} style={styles.pageNumber}>{page}</Text>
      <Text allowFontScaling={false} style={[styles.footerSide, styles.footerRight]} numberOfLines={1}>
        {t('mushaf.para', { para: details.juz })}{'  '}
        <Text style={styles.paraName}>{details.juzName}</Text>
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  page: { paddingHorizontal: PAGE_PADDING, paddingTop: PAGE_PADDING_TOP, paddingBottom: PAGE_PADDING_BOTTOM, backgroundColor: colors.page },
  line: { justifyContent: 'center' },
  wordsRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', alignSelf: 'center' },
  word: { fontFamily: INDOPAK_FAMILY, textAlign: 'center', includeFontPadding: false },
  invisible: { opacity: 0 },
  footer: { height: PAGE_NUMBER_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingTop: 6 },
  footerSide: { fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  footerLeft: { flex: 1, textAlign: 'left' },
  footerRight: { flex: 1, textAlign: 'right' },
  pageNumber: { fontSize: 13, lineHeight: 20, textAlign: 'center', color: colors.textSecondary, minWidth: 48 },
  paraName: { fontFamily: INDOPAK_FAMILY, fontSize: 14, color: colors.textSecondary },
}));
