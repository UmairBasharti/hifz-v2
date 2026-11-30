// One Madani Mushaf page as printed (KFGQPC 1421 AH): 15 lines on white, the ornate surah frames and the Bismillah in
// their places, every word one QCF v2 glyph in its page's font. Line widths come from the build (measured from the
// fonts), so a page is drawn at once at the size that makes its full lines fill the width (only short lines, such as a
// surah's last, are centred), and every page of a given width has the same height (the recitation scrolls to a line
// by arithmetic). With the words hidden, a word not yet recited is invisible but keeps its place over a faint line;
// with them shown (read-along) it is dark grey and turns black once recited. Ayah numbers stay visible, and the word
// just recited shows in green until the next one appears (no cursor).
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BISMILLAH_GLYPH, FRAME_LIGATURE, isPageFontLoaded, loadPageFonts, pageFontFamily, pageLines, pageLineWidths, QURAN_COMMON_FAMILY, useTextRevision } from '../data/quran';
import type { PageLine, PageToken } from '../data/quran';
import { MADANI_SHAPE } from '../data/page-layout';
import type { PageShape } from '../data/page-layout';
import { makeStyles, useColors } from '../theme';
import { FadeInText } from './Motion';
import { ayahNumberHidden, makeSamePageView, REVEAL_FADE_MS, UNCLIPPED, WordGlyph, wordGlyphProps } from './PageWord';
import type { PageProps } from './PageWord';
import { SurahName } from './SurahName';

const LINE_HEIGHT_RATIO = 1.85;
// The page's margins and its page number below the lines (the Indo-Pak pages use the same)
export const PAGE_PADDING = 8;
export const PAGE_PADDING_TOP = 6;
export const PAGE_PADDING_BOTTOM = 10;
export const PAGE_NUMBER_HEIGHT = 24;
// A full line of the Madani print is about 15.75 em wide in its page font (the median of the widest line of all 604
// pages; 95% are within ±0.15 em). It sets the size of the text and the height of every line. A page whose widest line
// is longer (seven pages, up to 18.4 em) is drawn a little smaller so that line still fits
const NOMINAL_LINE_EM = MADANI_SHAPE.lineEm;
// A line narrower than this share of the width is a short line: centred, not stretched
const SHORT_LINE_SHARE = 0.85;
// Glyph widths in em (quran-common): the frame is 8240/1024 wide, the Bismillah 6566/1024
const FRAME_EM_WIDTH = 8.047;
const BISMILLAH_EM_WIDTH = 6.412;
// The Bismillah spans about half the line, as printed; the surah name fills about half the frame's height
const BISMILLAH_SHARE = 0.5;
const NAME_TO_FRAME = 0.62;

type Props = PageProps;

// The sizes of a page of a given width and shape (15 Madani lines unless told otherwise; 13 bigger lines on an Indo-Pak
// 13-line page): its content width, its line height and its full height
export function pageGeometry(width: number, shape: PageShape = MADANI_SHAPE): { contentWidth: number; lineHeight: number; height: number; paddingTop: number } {
  const contentWidth = width - 2 * PAGE_PADDING;
  const lineHeight = (contentWidth / shape.lineEm) * LINE_HEIGHT_RATIO;
  return { contentWidth, lineHeight, height: PAGE_PADDING_TOP + shape.linesPerPage * lineHeight + PAGE_PADDING_BOTTOM + PAGE_NUMBER_HEIGHT, paddingTop: PAGE_PADDING_TOP };
}

// The page, drawn once its font is loaded, at the size its widest line allows
export const MushafPage = memo(function MushafPage(props: Props) {
  const styles = useStyles();
  const revision = useTextRevision();
  const fontReady = usePageFont(props.page);
  const lines = useMemo(() => pageLines(props.page), [props.page, revision]);
  const widths = pageLineWidths(props.page) ?? [];
  const { contentWidth, lineHeight, height } = pageGeometry(props.width);
  const fontSize = contentWidth / Math.max(NOMINAL_LINE_EM, ...widths);
  return (
    <View style={[styles.page, { height }]}>
      {fontReady &&
        lines.map((line) => (
          <View key={line.line} style={[styles.line, { height: lineHeight }]}>
            <PageLineView line={line} {...props} fontSize={fontSize} lineHeight={lineHeight} short={(widths[line.line - 1] ?? 0) * fontSize < contentWidth * SHORT_LINE_SHARE} />
          </View>
        ))}
      <Text allowFontScaling={false} style={styles.pageNumber}>{props.page}</Text>
    </View>
  );
}, makeSamePageView<Props>(pageLines));

// True once a page's font is loaded; loads it the first time the page is drawn (the reader turns to any page)
function usePageFont(page: number): boolean {
  const [ready, setReady] = useState(() => isPageFontLoaded(page));
  useEffect(() => {
    if (isPageFontLoaded(page)) {
      setReady(true);
      return;
    }
    let current = true;
    void loadPageFontThen(page, () => {
      if (current) setReady(true);
    });
    return () => {
      current = false;
    };
  }, [page]);
  return ready;
}

// Loads one page's font, then reports it is ready (a failed load leaves the page blank and says why in the log)
async function loadPageFontThen(page: number, onReady: () => void): Promise<void> {
  try {
    await loadPageFonts([page]);
    onReady();
  } catch (error) {
    console.warn(`Loading the font of page ${page} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type LineProps = Props & { line: PageLine; fontSize: number; lineHeight: number; short: boolean };

// One of the 15 lines: words, a surah-name frame, the Bismillah, or an empty filler line
function PageLineView(props: LineProps) {
  const styles = useStyles();
  const { line, fontSize, lineHeight } = props;
  if (line.kind === 'header') return <SurahFrame surahNumber={line.surah.number} width={props.width - 2 * PAGE_PADDING} lineHeight={lineHeight} />;
  if (line.kind === 'bismillah') return <BismillahLine {...props} surahNumber={line.surah.number} />;
  if (line.kind === 'blank') return null;
  return (
    <View style={[styles.wordsRow, props.short && styles.shortRow]}>
      {line.tokens.map((token) => (token.kind === 'end' ? <AyahEnd key={token.key} token={token} fontSize={fontSize} lineHeight={lineHeight} hidden={ayahNumberHidden(props, token)} /> : <WordGlyph key={token.key} token={token} {...wordGlyphProps(props, token, { fontSize, lineHeight }, { fontFamily: pageFontFamily(token.word.page ?? 1), text: token.word.glyph ?? token.word.textUthmani })} />))}
    </View>
  );
}

// The ornate surah frame of the printed Mushaf (one quran-common glyph) across the line, with the surah's name in its
// centre (one glyph of the surah-name font). Both fonts put the glyph's middle at the middle of a box one em tall. The
// Indo-Pak pages use it too
export function SurahFrame({ surahNumber, width, lineHeight }: { surahNumber: number; width: number; lineHeight: number }) {
  const styles = useStyles();
  const colors = useColors();
  const frameSize = Math.min(width / FRAME_EM_WIDTH, lineHeight * 0.95);
  return (
    <View style={[styles.frameBox, { height: frameSize }]}>
      <Text allowFontScaling={false} style={[styles.frame, { fontSize: frameSize, lineHeight: frameSize }, UNCLIPPED]}>{FRAME_LIGATURE}</Text>
      <View style={styles.frameNameBox}>
        <SurahName surah={surahNumber} size={frameSize * NAME_TO_FRAME} color={colors.ink} />
      </View>
    </View>
  );
}

// The Bismillah as printed above a surah (one quran-common glyph), in ink; the session surah's Bismillah turns green
// while it is what was just heard
function BismillahLine(props: LineProps & { surahNumber: number }) {
  const styles = useStyles();
  const colors = useColors();
  const heard = props.surahNumber === props.sessionSurah && props.latestKey !== null && props.latestKey.startsWith(`${props.surahNumber}:0:`);
  const fontSize = ((props.width - 2 * PAGE_PADDING) * BISMILLAH_SHARE) / BISMILLAH_EM_WIDTH;
  return (
    <View style={[styles.wordsRow, styles.shortRow]}>
      <Text allowFontScaling={false} style={[styles.bismillah, { fontSize, lineHeight: props.lineHeight, color: heard ? colors.accent : colors.ink }, UNCLIPPED]}>{BISMILLAH_GLYPH}</Text>
    </View>
  );
}

// The ayah-number glyph, printed in ink and always visible, so the learner sees where each ayah ends
function AyahEnd({ token, fontSize, lineHeight, hidden }: { token: Extract<PageToken, { kind: 'end' }>; fontSize: number; lineHeight: number; hidden: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  if (hidden) return <Text allowFontScaling={false} style={[styles.glyph, styles.invisible, { fontFamily: pageFontFamily(token.page), fontSize, lineHeight }, UNCLIPPED]}>{token.glyph}</Text>;
  return <FadeInText allowFontScaling={false} durationMs={REVEAL_FADE_MS} style={[styles.glyph, { fontFamily: pageFontFamily(token.page), fontSize, lineHeight, color: colors.ink }, UNCLIPPED]}>{token.glyph}</FadeInText>;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  page: { paddingHorizontal: PAGE_PADDING, paddingTop: PAGE_PADDING_TOP, paddingBottom: PAGE_PADDING_BOTTOM, backgroundColor: colors.page },
  line: { justifyContent: 'center' },
  wordsRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
  shortRow: { justifyContent: 'center' },
  glyph: { textAlign: 'center', includeFontPadding: false },
  invisible: { opacity: 0 },
  frameBox: { justifyContent: 'center', alignItems: 'center' },
  frame: { fontFamily: QURAN_COMMON_FAMILY, color: colors.ink, includeFontPadding: false, textAlign: 'center' },
  frameNameBox: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', alignItems: 'center' },
  bismillah: { fontFamily: QURAN_COMMON_FAMILY, includeFontPadding: false, textAlign: 'center' },
  pageNumber: { textAlign: 'center', fontSize: 12, lineHeight: 18, height: PAGE_NUMBER_HEIGHT, paddingTop: 6, color: colors.textSecondary },
}));

