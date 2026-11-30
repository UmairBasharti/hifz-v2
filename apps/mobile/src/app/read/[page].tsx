// The Mushaf reader (UI_UX_SPEC §3): the pages one under the other, scrolled up and down like the recitation screen
// (the owner found it smoother and cleaner than turning sideways, 2026-11-21): the Madani 604 pages, or the chosen
// Indo-Pak Mushaf's (Settings → Mushaf). Every page has the same height, so the list jumps straight to any page. The
// title says which surah and juz the page in view is in. A Madani page whose juz is not on the phone yet shows its size
// and a Download button in its place (the Indo-Pak pages are built in). "Recite from here" opens the recitation at the
// ayah the page starts with, through to the end of that surah. Under the header: Ayah by ayah | Reading, which swaps the
// pages for one ayah under another (C1). In the header: ⚙ Reading settings (text sizes, translations, qari) and, on the
// pages, a bookmark for the page's first ayah. At the foot, the Dock every Quran screen has; with the phone on its side
// the page fills the width and the Dock is one slim row, and the picker opens as a panel on the left (owner,
// 2026-11-29, as quran.com). The page in view is remembered for "Continue reading"
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AyahList, AyahMenu } from '../../components/AyahList';
import type { ListPlace } from '../../components/AyahList';
import type { IndexRow } from '../../data/search';
import { ViewTabs } from '../../components/ViewTabs';
import { pageStarts, ReaderBottomBar } from '../../components/ReaderBottomBar';
import type { PageStart } from '../../components/ReaderBottomBar';
import { IndoPakPage } from '../../components/IndoPakPage';
import { JuzDownload } from '../../components/JuzDownload';
import { JumpSheet } from '../../components/JumpSheet';
import { MushafPage, pageGeometry } from '../../components/MushafPage';
import { WordAudioSheet } from '../../components/WordSheet';
import { juzPagesFor, mushafKey, pageCountFor, pageOfAyahFor, pageShapeFor } from '../../data/edition';
import { appSearchData } from '../../data/search-data';
import { indoPakPageDetails, indoPakPageLines, indoPakSurahsOnPage } from '../../data/indopak';
import { isPageReady, juzsOfPage, pageLines, surahInfo, surahsOnPage, useTextRevision } from '../../data/quran';
import type { AppWord, PageLine } from '../../data/quran';
import { saveLastReadPage } from '../../data/reading-history';
import { addBookmark, removeBookmark, useProgress } from '../../progress/store';
import { useSettings } from '../../recitation/settings';
import type { MushafStyle } from '../../recitation/settings-schema';
import { isJuzOnPhone, loadJuzs, usePackStatuses } from '../../data/packs';
import { t } from '../../i18n';
import { makeStyles, useColors } from '../../theme';

const NO_WORDS = {};
const NO_KEYS: string[] = [];
// The page counts as "in view" (title, Recite from here) once half of it is on screen
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

// The reader, opened at the page in the link (/read/42)
export default function Reader() {
  const styles = useStyles();
  // ?surah=113: opened from a surah, so the ayah view starts at it (and its chip is the one chosen on the page)
  const params = useLocalSearchParams<{ page: string; surah?: string; ayah?: string }>();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sideways = screenWidth > screenHeight;
  // The pages' width: the screen's, less the room kept clear of the navigation buttons and the camera on its side
  const width = screenWidth - insets.left - insets.right;
  const settings = useSettings();
  const indoPak = settings.mushafStyle === 'indopak';
  const mushaf = mushafKey(settings.mushafStyle);
  const pageCount = pageCountFor(settings.mushafStyle);
  const pages = useMemo(() => Array.from({ length: pageCount }, (_unused, index) => index + 1), [pageCount]);
  const [page, setPage] = useState(() => Math.min(Math.max(Number(params.page) || 1, 1), pageCount));
  usePackStatuses();
  useTextRevision();
  const height = pageGeometry(width, pageShapeFor(settings.mushafStyle)).height;
  // The ayah the picker went to (the ayah view starts there), and the page it is on
  const [ayahStart, setAyahStart] = useState<{ surah: number; ayah: number } | null>(() => (surahInfo(Number(params.surah)) === undefined ? null : { surah: Number(params.surah), ayah: Math.max(1, Number(params.ayah) || 1) }));
  const jumpedPage = useRef(ayahStart === null ? 0 : page);
  const listRef = useRef<FlatList<number>>(null);
  const [jumping, setJumping] = useState(false);
  // Where the ayah view's list starts (it moves on with Next surah), for the Dock
  const [listPlace, setListPlace] = useState<ListPlace | null>(null);
  // The ayah whose ⋯ sheet is open (drawn here, over the Dock as well)
  const [menuFor, setMenuFor] = useState<IndexRow | null>(null);
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: number }[] }) => {
    const first = viewableItems[0]?.item;
    if (typeof first !== 'number') return;
    setPage(first);
    if (first !== jumpedPage.current) setAyahStart(null);
  }).current;
  // Goes to a page (and, from the picker's Surah or Verse tab, an ayah on it)
  const goTo = (target: number, ayah: { surah: number; ayah: number } | null) => {
    setJumping(false);
    jumpedPage.current = target;
    setAyahStart(ayah);
    setPage(target);
    listRef.current?.scrollToIndex({ index: target - 1, animated: false });
  };
  const goToAyah = (surah: number, ayah: number) => goTo(pageOfAyah(settings.mushafStyle, surah, ayah), { surah, ayah });
  useEffect(() => {
    saveLastReadPage(mushaf, page);
  }, [mushaf, page]);
  // Turning the phone changes every page's height, so the list would land on another page: it goes back at once to the
  // page in view before the turn (kept while the width is unchanged, as the list may report other pages mid-turn)
  const placeBeforeTurn = useRef({ width, page });
  if (placeBeforeTurn.current.width === width) placeBeforeTurn.current.page = page;
  useEffect(() => {
    const before = placeBeforeTurn.current;
    if (before.width === width) return;
    placeBeforeTurn.current = { width, page: before.page };
    setPage(before.page);
    listRef.current?.scrollToIndex({ index: before.page - 1, animated: false });
  }, [width]);
  // A tapped word opens its sheet with its clear recording (owner, 2026-11-21: no need to start a recitation first)
  const [heardKey, setHeardKey] = useState<string | null>(null);
  const pressWord = useCallback((wordKey: string) => setHeardKey(wordKey), []);
  // A word tapped in the ayah view opens the same sheet (it may be far from the page in view, so it comes as itself)
  const [listWord, setListWord] = useState<AppWord | null>(null);
  const heardWord = listWord ?? (heardKey === null ? undefined : wordNearPage(heardKey, page, indoPak));
  const closeWord = () => {
    setHeardKey(null);
    setListWord(null);
  };
  const start = firstAyahOfPage(page, indoPak);
  const ayahFrom = ayahStart ?? start;
  const showAyahs = settings.readerView === 'ayahs' && ayahFrom !== null;
  const inView = showAyahs ? (listPlace ?? ayahFrom) : start;
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ headerTitle: () => <ReaderTitle page={page} indoPak={indoPak} onPress={() => setJumping(true)} />, headerRight: () => <ReaderActions start={start} /> }} />
      {ayahFrom !== null && <ViewTabs view={settings.readerView} />}
      <View style={styles.body}>
      <View style={styles.content}>
      {showAyahs && ayahFrom !== null ? (
        <AyahList key={`${ayahFrom.surah}:${ayahFrom.ayah}`} surah={ayahFrom.surah} startAyah={ayahFrom.ayah} onPlaceChange={setListPlace} onMore={setMenuFor} onSurah={(surah) => goToAyah(surah, 1)} onWordOpen={setListWord} />
      ) : (
      <FlatList
        ref={listRef}
        key={mushaf}
        data={pages}
        keyExtractor={(item) => String(item)}
        getItemLayout={(_data, index) => ({ length: height, offset: height * index, index })}
        // Read once when the list appears: at first the page in the link, after the ayah view the page left in view
        initialScrollIndex={page - 1}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={5}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        renderItem={({ item }) => (indoPak ? <IndoPakPage page={item} {...READ_ONLY} readerTaps onWordPress={pressWord} width={width} /> : <ReaderPage page={item} width={width} height={height} onWordPress={pressWord} />)}
      />
      )}
      </View>
      <View style={[styles.bottom, sideways && styles.bottomSlim]}>
        {showAyahs && inView !== null ? (
          <ReaderBottomBar starts={[inView]} slim={sideways} />
        ) : (
          <ReaderBottomBar starts={startsOfPage(page, indoPak)} preferSurah={ayahStart?.surah} slim={sideways} />
        )}
      </View>
      </View>
      {menuFor !== null && <AyahMenu row={menuFor} onClose={() => setMenuFor(null)} />}
      {heardWord !== undefined && <WordAudioSheet key={heardWord.key} word={heardWord} onClose={closeWord} />}
      {jumping && (
        <JumpSheet
          surah={ayahFrom?.surah ?? 1}
          onAyah={goToAyah}
          pages={{ page, pageCount, onJuz: (juz) => goTo(juzPagesFor(settings.mushafStyle, juz).firstPage, null), onPage: (target) => goTo(target, null) }}
          onClose={() => setJumping(false)}
        />
      )}
    </SafeAreaView>
  );
}

// The surah (or surahs) on the page with ⌄, and under it the page and juz (para); tapping it opens the picker, as on
// quran.com
function ReaderTitle({ page, indoPak, onPress }: { page: number; indoPak: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const surahs = (indoPak ? indoPakSurahsOnPage(page).map((number) => surahInfo(number)?.nameSimple ?? '') : surahsOnPage(page).map((surah) => surah.nameSimple)).join(', ');
  const juzs = indoPak ? String(indoPakPageDetails(page).juz) : twoOrOne(juzsOfPage(page));
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.titleBox, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('jump.label')}>
      <View style={styles.titleLine}>
        <Text style={styles.title} numberOfLines={1}>{surahs === '' ? t('place.page', { page }) : surahs}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.accent} />
      </View>
      <Text style={styles.subtitle} numberOfLines={1}>{t('reader.pageAndJuz', { page, juz: juzs })}</Text>
    </Pressable>
  );
}

// The page an ayah starts on in the Mushaf in use (the Madani page from the built-in index)
function pageOfAyah(style: MushafStyle, surah: number, ayah: number): number {
  const row = appSearchData(style).rows().find((entry) => entry[0] === surah && entry[1] === ayah);
  return pageOfAyahFor(style, surah, ayah, row?.[2] ?? surahInfo(surah)?.firstPage ?? 1);
}

// The header's bookmark, on the page view: for the first ayah on the page, filled when it is bookmarked (in the ayah
// view each ayah has its own)
function ReaderActions({ start }: { start: { surah: number; ayah: number } | null }) {
  const styles = useStyles();
  const colors = useColors();
  const view = useSettings().readerView;
  const key = start === null ? '' : `${start.surah}:${start.ayah}`;
  const bookmark = useProgress().bookmarks.find((entry) => entry.ayah === key);
  const toggleBookmark = () => {
    if (bookmark === undefined) addBookmark(key);
    else removeBookmark(bookmark.id);
  };
  // A page whose juz is not on the phone has no ayahs to bookmark yet; in the ayah view each ayah has its own bookmark
  return (
    <View style={styles.actions}>
      {start !== null && view === 'pages' && (
        <Pressable onPress={toggleBookmark} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={t(bookmark === undefined ? 'reader.bookmarkLabel' : 'reader.unbookmarkLabel', { ayah: key })}>
          <Ionicons name={bookmark === undefined ? 'bookmark-outline' : 'bookmark'} size={22} color={colors.accent} />
        </Pressable>
      )}
      <Pressable onPress={() => router.push('/settings')} hitSlop={8} style={styles.action} accessibilityRole="button" accessibilityLabel={t('home.settings')}>
        <Ionicons name="settings-outline" size={22} color={colors.accent} />
      </Pressable>
    </View>
  );
}

// The first ayah on a page of the Mushaf in use, or null while its words are not loaded
function firstAyahOfPage(page: number, indoPak: boolean): { surah: number; ayah: number } | null {
  if (indoPak) return firstAyahOnPage(indoPakPageLines(page));
  return isPageReady(page) ? firstAyahOnPage(pageLines(page)) : null;
}

// One page, always the same height: drawn when its juz is loaded, read from the phone when it is downloaded, otherwise
// its download card
function ReaderPage({ page, width, height, onWordPress }: { page: number; width: number; height: number; onWordPress: (wordKey: string) => void }) {
  const styles = useStyles();
  const juzs = juzsOfPage(page);
  const onPhone = juzs.every(isJuzOnPhone);
  const ready = isPageReady(page);
  useEffect(() => {
    if (onPhone && !ready) void loadJuzs(juzs);
  }, [onPhone, ready, juzs]);
  if (!onPhone) return <PageDownload page={page} width={width} height={height} />;
  return (
    <View style={[styles.pageBackground, { width, height }]}>
      {ready && (
        <MushafPage
          page={page}
          {...READ_ONLY}
          readerTaps
          onWordPress={onWordPress}
          width={width}
        />
      )}
    </View>
  );
}

// The default for the read-only props; the reader passes its own word handler
function ignoreWordPress(): void {}

// A tapped word, found on the page in view or the pages either side of it
function wordNearPage(wordKey: string, page: number, indoPak: boolean): AppWord | undefined {
  for (const candidate of [page, page - 1, page + 1]) {
    if (candidate < 1 || (!indoPak && !isPageReady(candidate))) continue;
    const lines = indoPak ? indoPakPageLines(candidate) : pageLines(candidate);
    const token = lines.flatMap((line) => (line.kind === 'words' ? line.tokens : [])).find((entry) => entry.kind === 'word' && entry.key === wordKey);
    if (token?.kind === 'word') return token.word;
  }
  return undefined;
}

// What a page needs when nothing is being recited
const READ_ONLY = { sessionSurah: 0, words: NO_WORDS, latestKey: null, cursorKey: null, stuckLevel: 0, wordsHidden: false, hideAyahNumbers: false, peekKeys: NO_KEYS, addedAfter: NO_WORDS, onWordPress: ignoreWordPress };

// In place of a page whose juz is not on the phone: which juz, what the download fetches, and one Download button with
// progress
function PageDownload({ page, width, height }: { page: number; width: number; height: number }) {
  const styles = useStyles();
  const missing = juzsOfPage(page).filter((juz) => !isJuzOnPhone(juz));
  return (
    <View style={[styles.pageBackground, { width, height }]}>
      <JuzDownload title={t('reader.pageInJuz', { page, juz: twoOrOne(missing) })} juzs={missing} centred />
    </View>
  );
}

// Where each surah on a page of the Mushaf in use starts on it (none while its words are not loaded)
function startsOfPage(page: number, indoPak: boolean): PageStart[] {
  if (indoPak) return pageStarts(indoPakPageLines(page));
  return isPageReady(page) ? pageStarts(pageLines(page)) : [];
}

// One juz number, or two as "2 and 3" (a page holds at most two juz)
function twoOrOne(juzs: number[]): string {
  return juzs.length === 2 ? t('list.two', { first: juzs[0] ?? 0, second: juzs[1] ?? 0 }) : juzs.join(', ');
}

// The surah and ayah of the first word on a page
function firstAyahOnPage(lines: PageLine[]): { surah: number; ayah: number } | null {
  for (const line of lines) {
    if (line.kind !== 'words') continue;
    const word = line.tokens.find((token) => token.kind === 'word');
    if (word === undefined) continue;
    const [surah, ayah] = word.key.split(':').map(Number);
    if (surah !== undefined && ayah !== undefined) return { surah, ayah };
  }
  return null;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  titleBox: { alignItems: 'center', maxWidth: 230 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: '700', color: colors.ink },
  subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 1, maxWidth: 240 },
  pageBackground: { backgroundColor: colors.page, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  body: { flex: 1 },
  content: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  bottomSlim: { paddingTop: 6, paddingBottom: 6 },
  bottom: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.85 },
  action: { padding: 6 },
}));
