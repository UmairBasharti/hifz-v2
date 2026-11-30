// What every Mushaf page draws the same way, Madani or Indo-Pak: the word in the colour and shape of its state (UI_UX_SPEC
// §2.2), hidden over its faint line while memorizing, glimmering at the first hint, fading in when it appears; and the
// rule that redraws a page only when something it shows changed (a reveal redraws one page, not every page)
import { memo, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { bismillahWords, pageWordKeys, UTHMANIC_FAMILY } from '../data/quran';
import type { PageLine, PageToken } from '../data/quran';
import { t } from '../i18n';
import { prefersReducedMotion } from '../motion';
import type { RecitationView, WordView } from '../recitation/controller';
import { makeStyles, useColors } from '../theme';
import { FadeInText } from './Motion';
import { lookOf, plainLook, underlineOf, WordSigns } from './WordLook';
import type { Look } from './WordLook';

// A revealed word fades in this quickly (UI_UX_SPEC §2.4), so a fast reciter never waits for it
export const REVEAL_FADE_MS = 120;

// React Native's Text cuts its ink at the edges of its box by default (overflow: 'hidden'), and many Quran glyphs
// reach past their own width: the tail of a final م or و (0.36 em in مَثَلُهُمْ; 3,937 of the 106,109 Madani word glyphs
// reach more than 0.3 em, and the Indo-Pak font's up to 0.57 em). Every glyph on a page is drawn with this style
export const UNCLIPPED = { overflow: 'visible' } as const;

// On the owner's phone (MIUI 12.5, Android 11) the ink was still cut at the edges of the text with any style or padding
// (2026-11-21), so a glyph is written between no-break spaces of the Uthmanic font (450/2048 em each; the page fonts
// have no space) and, in a line, pulled back by negative margins: the text then holds the tails and nothing moves.
// Four spaces give 0.88 em on each side (97 of the 106,109 Madani word glyphs reach further than 0.8 em)
const ROOM_SPACES = 4;
const ROOM_EM = (ROOM_SPACES * 450) / 2048;
const ROOM = String.fromCharCode(0x00a0).repeat(ROOM_SPACES);

// The style of a glyph's text in a line: unclipped, pulled back by the width of the spaces around it
export function roomyGlyph(fontSize: number): { overflow: 'visible'; marginHorizontal: number } {
  return { overflow: 'visible', marginHorizontal: -ROOM_EM * fontSize };
}

// A glyph's text between the spaces that give its tails room
export function withRoom(text: string): ReactNode {
  return (
    <>
      <Text style={roomStyle}>{ROOM}</Text>
      {text}
      <Text style={roomStyle}>{ROOM}</Text>
    </>
  );
}
const roomStyle = { fontFamily: UTHMANIC_FAMILY };

// What a page needs from the recitation screen (or the reader, with no session)
export type PageProps = {
  page: number;
  sessionSurah: number;
  words: RecitationView['words'];
  latestKey: string | null;
  cursorKey: string | null;
  stuckLevel: number;
  // Memorize (hidden) or read-along (shown), and the word the Hint button is showing
  wordsHidden: boolean;
  // With hidden words, keep each session ayah's number hidden until its last word is recited
  hideAyahNumbers: boolean;
  peekKeys: string[];
  addedAfter: RecitationView['addedAfter'];
  width: number;
  onWordPress: (wordKey: string) => void;
  // Every word of the session can be tapped (its sheet, or in Listen the qari moves there); with hidden words only the
  // ones already recited, so a tap never gives the next word away
  tapAnyWord?: boolean;
  // The page reader: every word can be tapped to hear it
  readerTaps?: boolean;
  // A different word was just heard in place of this word: it flashes once (count changes per event)
  buzz?: { key: string; count: number } | null;
};

type WordToken = Extract<PageToken, { kind: 'word' }>;

type GlyphProps = {
  token: WordToken;
  state: WordView | undefined;
  inSession: boolean;
  isLatest: boolean;
  hintLevel: number;
  wordsHidden: boolean;
  peeking: boolean;
  added: number;
  fontSize: number;
  lineHeight: number;
  // The font and text the word is written in (its QCF glyph on a Madani page, its Indo-Pak text on an Indo-Pak page)
  fontFamily: string;
  text: string;
  tappable: boolean;
  // Changes when a different word was just heard here (0: never)
  buzzCount: number;
  onPress: (wordKey: string) => void;
};

// The props one word needs, so it re-renders only when its own state changes
export function wordGlyphProps(props: PageProps, token: WordToken, sizes: { fontSize: number; lineHeight: number }, writing: { fontFamily: string; text: string }): Omit<GlyphProps, 'token'> {
  return {
    state: props.words[token.key],
    // Only the ayahs of this session (the whole surah or the chosen range) hide and reveal; the rest is plain ink
    inSession: props.words[token.key] !== undefined,
    isLatest: props.latestKey === token.key,
    hintLevel: props.cursorKey === token.key ? props.stuckLevel : 0,
    wordsHidden: props.wordsHidden,
    peeking: props.peekKeys.includes(token.key),
    added: props.addedAfter[token.key] ?? 0,
    fontSize: sizes.fontSize,
    lineHeight: sizes.lineHeight,
    fontFamily: writing.fontFamily,
    text: writing.text,
    buzzCount: props.buzz?.key === token.key ? props.buzz.count : 0,
    tappable: props.readerTaps === true || (props.tapAnyWord === true && props.words[token.key] !== undefined && !(props.wordsHidden && props.words[token.key]?.mark === 'hidden')),
    onPress: props.onWordPress,
  };
}

// True when "Hide ayah numbers too" applies: words hidden, a session ayah, and its last word not yet recited
export function ayahNumberHidden(props: PageProps, token: Extract<PageToken, { kind: 'end' }>): boolean {
  if (!props.wordsHidden || !props.hideAyahNumbers) return false;
  const lastWord = props.words[token.lastWordKey];
  return lastWord !== undefined && lastWord.mark === 'hidden';
}

// One word in the colour and shape of its state; a stuck learner sees a faint glimmer of it
export const WordGlyph = memo(function WordGlyph({ token, state, inSession, isLatest, hintLevel, wordsHidden, peeking, added, fontSize, lineHeight, fontFamily, text, tappable, buzzCount, onPress }: GlyphProps) {
  const styles = useStyles();
  const colors = useColors();
  const look = inSession ? lookOf(colors, state, isLatest, wordsHidden, peeking) : plainLook(colors);
  const marked = state !== undefined && (state.mark === 'skipped' || state.mark === 'wrong' || state.verdict === 'red' || state.verdict === 'amber' || state.verdict === 'unclear');
  const textStyle = [styles.glyph, { fontFamily, fontSize, lineHeight, color: look.color }, roomyGlyph(fontSize)];
  // The wider text takes no touches (its view does not either), so a tap near a word's edge goes to that word, not to
  // the neighbour whose text reaches over it. TalkBack reads the word's Arabic, not its glyph code, and never a hidden
  // word (#34)
  return (
    <Pressable onPress={() => onPress(token.key)} disabled={!marked && !tappable} style={styles.wordBox} accessibilityRole={marked || tappable ? 'button' : 'text'} accessibilityLabel={look.invisible ? t('mushaf.hiddenWord') : token.word.textUthmani}>
      <WordBuzz count={buzzCount} hidden={look.invisible} size={fontSize} />
      <View collapsable={false} pointerEvents="none" style={underlineOf(look)}>
        <WordText look={look} hintLevel={hintLevel} style={textStyle} text={text} />
      </View>
      <WordSigns look={look} added={added > 0} size={fontSize} />
    </Pressable>
  );
});

// The "buzzer" on the word itself when a different word is heard in its place (owner, 2026-11-22): a shown word
// flashes a soft red behind its text; a hidden word gets a small red dot at its start, the same size for every word, so neither its
// text nor its length is given away. It fades in under a second and never takes touches
function WordBuzz({ count, hidden, size }: { count: number; hidden: boolean; size: number }) {
  const styles = useStyles();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (count === 0) return;
    opacity.setValue(hidden ? 1 : BUZZ_WORD_OPACITY);
    Animated.timing(opacity, { toValue: 0, duration: BUZZ_FADE_MS, useNativeDriver: true }).start();
  }, [count, hidden, opacity]);
  if (count === 0) return null;
  const dot = size * BUZZ_DOT_EM;
  return <Animated.View pointerEvents="none" style={[hidden ? [styles.buzzDot, { width: dot, height: dot, borderRadius: dot / 2, marginTop: -dot / 2 }] : styles.buzzWord, { opacity }]} />;
}

const BUZZ_FADE_MS = 900;
const BUZZ_DOT_EM = 0.3;
// A shown word's red wash starts this strong, so the word stays readable through it
const BUZZ_WORD_OPACITY = 0.35;

// The word itself: invisible while hidden, with no line or mark that would show its length (owner, 2026-11-28),
// glimmering at the first hint, fading in when it appears
function WordText({ look, hintLevel, style, text }: { look: Look; hintLevel: number; style: object[]; text: string }) {
  const styles = useStyles();
  if (look.invisible && hintLevel >= 1) return <Glimmer style={style} text={text} />;
  if (look.invisible) return <Text allowFontScaling={false} style={[...style, styles.invisible]}>{withRoom(text)}</Text>;
  return <FadeInText allowFontScaling={false} durationMs={REVEAL_FADE_MS} style={style}>{withRoom(text)}</FadeInText>;
}

// A hidden word glimmering faintly: the first rung of the hint ladder (UI_UX_SPEC §5.3); held
// at a faint, steady glow when the phone asks for reduced motion
function Glimmer({ style, text }: { style: object[]; text: string }) {
  const opacity = useRef(new Animated.Value(prefersReducedMotion() ? 0.2 : 0.05)).current;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.05, duration: 700, useNativeDriver: true }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);
  return <Animated.Text allowFontScaling={false} style={[...style, { opacity }]}>{withRoom(text)}</Animated.Text>;
}

// The comparison that keeps a page from redrawing unless something it shows changed: one of its words, or the latest,
// cursor or Hint word moving onto or off it. `linesOf` gives a page's lines (Madani or Indo-Pak)
export function makeSamePageView<P extends PageProps>(linesOf: (page: number) => PageLine[]): (previous: P, next: P) => boolean {
  // A page's lines come from a cache that gives the same array until its text changes (new juz, another Indo-Pak
  // edition), so the keys are worked out again only then
  const keysByPage = new Map<number, { lines: PageLine[]; keys: Set<string> }>();
  const relevantKeys = (page: number): Set<string> => {
    const lines = linesOf(page);
    const cached = keysByPage.get(page);
    if (cached !== undefined && cached.lines === lines) return cached.keys;
    const keys = new Set(pageWordKeys(lines));
    const bismillahWordCount = bismillahWords().length;
    for (const line of lines) {
      if (line.kind !== 'bismillah') continue;
      for (let word = 1; word <= bismillahWordCount; word++) keys.add(`${line.surah.number}:0:${word}`);
    }
    keysByPage.set(page, { lines, keys });
    return keys;
  };
  return (previous, next) => {
    if (previous.page !== next.page || previous.sessionSurah !== next.sessionSurah || previous.width !== next.width || previous.wordsHidden !== next.wordsHidden || previous.hideAyahNumbers !== next.hideAyahNumbers) return false;
    if (previous.onWordPress !== next.onWordPress || previous.tapAnyWord !== next.tapAnyWord || previous.readerTaps !== next.readerTaps) return false;
    if (previous.buzz?.count !== next.buzz?.count && next.buzz !== null && next.buzz !== undefined && relevantKeys(next.page).has(next.buzz.key)) return false;
    const keys = relevantKeys(next.page);
    for (const key of keys) {
      if (previous.words[key] !== next.words[key] || previous.addedAfter[key] !== next.addedAfter[key]) return false;
    }
    return !movedOnPage(keys, previous.latestKey, next.latestKey) && !peeksChangedOnPage(keys, previous.peekKeys, next.peekKeys) && !cursorChangedOnPage(keys, previous, next);
  };
}

// True when a highlighted word changed and the old or new one is on this page
function movedOnPage(keys: Set<string>, before: string | null, after: string | null): boolean {
  if (before === after) return false;
  return (before !== null && keys.has(before)) || (after !== null && keys.has(after));
}

// True when the words the Hint shows changed and one of the old or new ones is on this page
function peeksChangedOnPage(keys: Set<string>, before: string[], after: string[]): boolean {
  if (before === after) return false;
  return before.some((key) => keys.has(key)) || after.some((key) => keys.has(key));
}

// True when the cursor or its hint level changed and the cursor is (or was) on this page
function cursorChangedOnPage(keys: Set<string>, previous: PageProps, next: PageProps): boolean {
  if (previous.cursorKey === next.cursorKey && previous.stuckLevel === next.stuckLevel) return false;
  return (previous.cursorKey !== null && keys.has(previous.cursorKey)) || (next.cursorKey !== null && keys.has(next.cursorKey));
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  buzzWord: { position: 'absolute', top: '15%', bottom: '15%', left: -4, right: -4, borderRadius: 8, backgroundColor: colors.jali },
  buzzDot: { position: 'absolute', top: '50%', right: 0, backgroundColor: colors.jali },
  wordBox: { flexDirection: 'row-reverse', alignItems: 'center' },
  glyph: { textAlign: 'center', includeFontPadding: false },
  invisible: { opacity: 0 },
}));
