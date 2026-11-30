// Home (UI_UX_SPEC §3, redesigned in Stage 4 step 4.2 for children and older readers, O18, and again on 2026-11-30 as one
// calm screen with one main action, owner: "feels too cluttered"): the title with the streak and Settings, one search
// bar with a mic to recite and find an ayah, one Today card (today's minutes, the next part of today's plan and Start;
// its title opens Progress), Continue and Practise again as two slim rows, then
// the Quran by Surah, by Juz or by Page on three pages that slide with the finger (G7). Juz ʿAmma is part of the app;
// any other surah or juz is downloaded once, with its size shown first (MUSHAF_DATA §8.2). The model's progress shows
// while it is first downloaded
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Animated, AppState, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardSafe } from '../components/KeyboardSafe';
import { downloadProblemText } from '../components/JuzDownload';
import { SurahName } from '../components/SurahName';
import { ayahLink, firstPageOfSurah, juzPagesFor, mushafKey, needsDownload, pageCountFor, surahLink } from '../data/edition';
import { appSearchData } from '../data/search-data';
import { indoPakJuzName, INDOPAK_FAMILY, indoPakSurahsOnPage, isIndoPakFontLoaded } from '../data/indopak';
import { allJuzs, allSurahs, surahInfo, surahsOnPage, UTHMANIC_FAMILY } from '../data/quran';
import { useLastReadPage } from '../data/reading-history';
import type { JuzInfo, SurahInfo } from '../data/quran';
import { downloadJuzs, megabytes, usePackStatuses } from '../data/packs';
import { t, tn } from '../i18n';
import type { PlainKey } from '../i18n';
import type { PackStatus } from '../data/packs';
import { failedForConnection, prepareModel, useModelState } from '../recitation/model';
import { prefersReducedMotion } from '../motion';
import { currentStreak, localDay, practiseAgain, wholeSurahsRecited } from '../progress/progress-model';
import { useProgress } from '../progress/store';
import { HomeTodayCard } from '../components/HomeTodayCard';
import { GoalSheet } from '../components/PracticeSheets';
import { useLastPlace } from '../recitation/progress';
import { useSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';

const STAR_SIZE = 34;
// The padding inside the tab bar, around the sliding highlight
const TABS_PADDING = 4;

type Tab = 'surah' | 'juz' | 'page';
const TABS: { tab: Tab; label: PlainKey }[] = [
  { tab: 'surah', label: 'home.tabSurah' },
  { tab: 'juz', label: 'home.tabJuz' },
  { tab: 'page', label: 'home.tabPage' },
];

// A part of a surah inside a juz (Al-Baqarah 1–141 in Juz 1)
type JuzPart = { juz: number; surah: SurahInfo; from: number; to: number };

type Row = { kind: 'surah'; surah: SurahInfo } | { kind: 'juz'; juz: JuzInfo } | { kind: 'part'; part: JuzPart };

// The home screen: the header stays in place while the three pages slide beneath it
export default function Home() {
  const styles = useStyles();
  // The pager's page width: the screen's, less the room kept clear of the navigation buttons and the camera when the
  // phone is on its side (the lists were cut off on the right)
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const width = screenWidth - insets.left - insets.right;
  const [tab, setTab] = useState<Tab>('surah');
  const [goalSheet, setGoalSheet] = useState(false);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  usePackStatuses();
  usePrepareModelWhenWelcomed();
  const surahRows = useMemo(() => allSurahs().map((surah): Row => ({ kind: 'surah', surah })), []);
  const juzList = useMemo(juzRows, []);
  const sessions = useProgress().sessions;
  const recited = useMemo(() => wholeSurahsRecited(sessions, (surah) => surahInfo(surah)?.ayahCount ?? 0), [sessions]);
  // A tapped tab slides its page into view
  const chooseTab = (next: Tab) => {
    setTab(next);
    pager.current?.scrollTo({ x: TABS.findIndex((entry) => entry.tab === next) * width, animated: !prefersReducedMotion() });
  };
  // Turning the phone changes the pages' width: the chosen tab's page goes back into place at once, never left half way
  useEffect(() => {
    pager.current?.scrollTo({ x: TABS.findIndex((entry) => entry.tab === tab) * width, animated: false });
  }, [width]);
  // A page swiped into view becomes the chosen tab
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = TABS[Math.round(event.nativeEvent.contentOffset.x / width)];
    if (next !== undefined) setTab(next.tab);
  };
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <TitleRow />
        <SearchBar />
        <ModelBanner />
        <HomeTodayCard onSetGoal={() => setGoalSheet(true)} />
        <Shortcuts />
        <Tabs tab={tab} onChange={chooseTab} scrollX={scrollX} pageWidth={width} />
      </View>
      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
        onMomentumScrollEnd={settle}
      >
        <FlatList style={{ width }} data={surahRows} extraData={recited} keyExtractor={rowKey} contentContainerStyle={styles.list} initialNumToRender={12} renderItem={({ item }) => <HomeRow row={item} recited={recited} />} />
        <FlatList style={{ width }} data={juzList} keyExtractor={rowKey} contentContainerStyle={styles.list} initialNumToRender={12} renderItem={({ item }) => <HomeRow row={item} recited={recited} />} />
        <KeyboardSafe style={{ width, flex: 0 }}>
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            <GoToPage />
          </ScrollView>
        </KeyboardSafe>
      </Animated.ScrollView>
      {goalSheet && <GoalSheet onClose={() => setGoalSheet(false)} />}
    </SafeAreaView>
  );
}

// The app's name, the streak (when there is one) and the Settings gear; Progress opens from the Today card's title and
// from the streak
function TitleRow() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.titleRow}>
      <Text style={styles.title} accessibilityRole="header">{t('home.title')}</Text>
      <View style={styles.titleActions}>
        <StreakChip />
        <Pressable onPress={() => router.push('/settings')} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('home.settings')} style={styles.iconButton}>
          <Ionicons name="settings-outline" size={26} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

// Days in a row with a recitation: a filled leaf once today counts, an outlined one while today is still to come (the
// streak is never shown broken before the day is over, and there is nothing at all before the first day: no guilt, O10)
function StreakChip() {
  const styles = useStyles();
  const colors = useColors();
  const days = useProgress().days;
  const today = localDay(Date.now());
  const streak = currentStreak(days, today);
  if (streak === 0) return null;
  const doneToday = days.includes(today);
  return (
    <Pressable onPress={() => router.push('/progress')} style={({ pressed }) => [styles.streak, pressed && styles.pressedButton]} accessibilityRole="button" accessibilityLabel={tn('home.streakLabel', streak)}>
      <Ionicons name={doneToday ? 'leaf' : 'leaf-outline'} size={20} color={doneToday ? colors.accent : colors.textSecondary} />
      <Text style={styles.streakText}>{streak}</Text>
    </Pressable>
  );
}

// One bar: tap it to type a search, or tap its mic to recite and find an ayah
function SearchBar() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.searchBar}>
      <Pressable onPress={() => router.push('/search')} style={({ pressed }) => [styles.searchTap, pressed && styles.pressedButton]} accessibilityRole="search" accessibilityLabel={t('home.searchLabel')}>
        <Ionicons name="search" size={22} color={colors.textSecondary} />
        <Text style={styles.searchText} numberOfLines={1}>{t('home.searchHint')}</Text>
      </Pressable>
      <Pressable onPress={() => router.push('/search?voice=1')} style={({ pressed }) => [styles.searchMic, pressed && styles.pressedButton]} accessibilityRole="button" accessibilityLabel={t('home.voiceSearchLabel')} hitSlop={6}>
        <Ionicons name="mic" size={22} color={colors.onAccent} />
      </Pressable>
    </View>
  );
}

// Surah / Juz / Page: three labelled buttons in one row, with a highlight that slides along as the pages are swiped
type TabsProps = { tab: Tab; onChange: (tab: Tab) => void; scrollX: Animated.Value; pageWidth: number };

function Tabs({ tab, onChange, scrollX, pageWidth }: TabsProps) {
  const styles = useStyles();
  const [barWidth, setBarWidth] = useState(0);
  const slot = Math.max(0, (barWidth - 2 * TABS_PADDING) / TABS.length);
  const last = TABS.length - 1;
  const translateX = scrollX.interpolate({ inputRange: [0, Math.max(1, pageWidth * last)], outputRange: [0, slot * last], extrapolate: 'clamp' });
  return (
    <View style={styles.tabs} onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)} accessibilityRole="tablist">
      {slot > 0 && <Animated.View style={[styles.tabHighlight, { width: slot, transform: [{ translateX }] }]} />}
      {TABS.map((item) => (
        <Pressable key={item.tab} onPress={() => onChange(item.tab)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: tab === item.tab }}>
          <Text style={[styles.tabText, tab === item.tab && styles.tabTextChosen]}>{t(item.label)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Prepares the model once the Welcome steps are done, never before the learner agreed to the download (#22). When it
// failed only for want of Wi-Fi or a connection, it tries again each time the learner comes back to the app (after
// turning on Wi-Fi in the phone's settings, say)
function usePrepareModelWhenWelcomed(): void {
  const onboarded = useSettings().onboarded;
  const model = useModelState();
  useEffect(() => {
    if (onboarded) void prepareModel();
  }, [onboarded]);
  useEffect(() => {
    if (!failedForConnection(model)) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void prepareModel();
    });
    return () => subscription.remove();
  }, [model]);
}

// Shown only while the model really downloads (its progress), or when preparing it failed (what to do, and a retry).
// Checking and opening a model already on the phone show nothing: testers took a banner at every start for the model
// downloading every time (#21)
function ModelBanner() {
  const styles = useStyles();
  const colors = useColors();
  const model = useModelState();
  if (model.status === 'ready' || model.status === 'idle') return null;
  if (model.status === 'preparing' && model.phase !== 'downloading') return null;
  if (model.status === 'failed') {
    return (
      <View style={styles.banner}>
        <Text style={[styles.bannerTitle, { color: colors.jali }]}>{t('home.modelFailed')}</Text>
        <Text style={styles.bannerDetail}>{model.error}</Text>
        <Pressable style={styles.retry} onPress={() => void prepareModel()}>
          <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerTitle}>{t('home.modelGettingReady')}</Text>
      <Text style={styles.bannerDetail}>{t('home.modelOnce', { detail: model.detail })}</Text>
      <ProgressBar share={model.progress} />
    </View>
  );
}

// Continue where the learner stopped, and Practise again the ayahs last marked red: slim rows in one quiet box under the
// Today card (owner, 2026-11-30: the big cards crowded Home). Each shows only when it has somewhere to go
function Shortcuts() {
  const styles = useStyles();
  const place = useLastPlace();
  const sessions = useProgress().sessions;
  const again = useMemo(() => practiseAgain(sessions), [sessions]);
  const continueSurah = place === null ? undefined : surahInfo(place.surah);
  const againSurah = again === null ? undefined : surahInfo(again.surah);
  if (continueSurah === undefined && againSurah === undefined) return null;
  const continuePlace = place === null || place.ayah <= 1 ? continueSurah?.nameSimple ?? '' : t('tutor.placeOne', { surah: continueSurah?.nameSimple ?? '', ayah: place.ayah });
  const againPlace = again === null ? '' : again.from === again.to ? t('tutor.placeOne', { surah: againSurah?.nameSimple ?? '', ayah: again.from }) : t('tutor.placeMany', { surah: againSurah?.nameSimple ?? '', from: again.from, to: again.to });
  return (
    <View style={styles.shortcuts}>
      {place !== null && continueSurah !== undefined && (
        <Shortcut
          icon="arrow-forward"
          label={t('home.continue')}
          place={continuePlace}
          accessibilityLabel={t('home.continueLabel', { surah: continuePlace })}
          onPress={() => router.push(place.ayah <= 1 ? `/recite/${continueSurah.number}` : `/recite/${continueSurah.number}?from=${place.ayah}&to=${continueSurah.ayahCount}`)}
        />
      )}
      {continueSurah !== undefined && againSurah !== undefined && <View style={styles.shortcutDivider} />}
      {again !== null && againSurah !== undefined && (
        <Shortcut
          icon="refresh"
          label={t('home.practiseAgain')}
          place={againPlace}
          accessibilityLabel={t('home.practiseLabel', { surah: againPlace })}
          onPress={() => router.push(`/recite/${again.surah}?from=${again.from}&to=${again.to}${again.wordsHidden ? '&hidden=1' : ''}`)}
        />
      )}
    </View>
  );
}

type ShortcutProps = { icon: 'arrow-forward' | 'refresh' | 'book'; label: string; place: string; accessibilityLabel: string; onPress: () => void };

// One slim row: an icon, what it does and where ("→ Continue  Al-Baqarah 13"), and an arrow
function Shortcut({ icon, label, place, accessibilityLabel, onPress }: ShortcutProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.shortcut, pressed && styles.shortcutPressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Ionicons name={icon} size={20} color={colors.accent} />
      <Text style={styles.shortcutText} numberOfLines={1}>
        <Text style={styles.shortcutLabel}>{label}</Text>
        {'  '}
        {place}
      </Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

// One surah: its number in an eight-pointed star, its name and length (a small grey cloud when its juz still needs a
// download: a quiet mark, not a line of green text under most of the list), a tick once it has been recited from start
// to end, and its calligraphic name. Tapping it opens the surah, which offers the download when it is needed
function SurahRow({ surah, recited }: { surah: SurahInfo; recited: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const mushafStyle = useSettings().mushafStyle;
  const onPhone = !needsDownload(mushafStyle, surah);
  return (
    <Pressable onPress={() => router.push(surahLink(mushafStyle, surah))} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityLabel={t(onPhone ? 'home.surahLabel' : 'home.surahNeedsDownloadLabel', { surah: surah.nameSimple, number: surah.number }) + (recited ? `, ${t('home.recited')}` : '')}>
      <NumberStar number={surah.number} />
      <View style={styles.rowNames}>
        <View style={styles.nameLine}>
          <Text style={styles.rowName}>{surah.nameSimple}</Text>
          {recited && <Ionicons name="checkmark-circle" size={16} color={colors.accent} />}
        </View>
        <View style={styles.nameLine}>
          <Text style={styles.rowDetail}>{t('place.ayahsAndPage', { ayahs: tn('place.ayahs', surah.ayahCount), page: firstPageOfSurah(mushafStyle, surah) })}</Text>
          {!onPhone && <Ionicons name="cloud-download-outline" size={14} color={colors.textSecondary} />}
        </View>
      </View>
      <SurahName surah={surah.number} size={30} color={colors.ink} />
    </Pressable>
  );
}

// One row of the Surah or Juz list
function HomeRow({ row, recited }: { row: Row; recited: Set<number> }) {
  if (row.kind === 'surah') return <SurahRow surah={row.surah} recited={recited.has(row.surah.number)} />;
  if (row.kind === 'juz') return <JuzRow juz={row.juz} />;
  return <JuzPartRow part={row.part} />;
}

// A stable key for each row of the list
function rowKey(row: Row): string {
  if (row.kind === 'surah') return `s${row.surah.number}`;
  if (row.kind === 'juz') return `j${row.juz.juz}`;
  return `p${row.part.juz}-${row.part.surah.number}`;
}

// The Juz list: each juz, then the surahs (or parts of surahs) it holds, as Tarteel lists them (owner, 2026-11-21)
function juzRows(): Row[] {
  const juzs = allJuzs();
  return juzs.flatMap((juz, index) => [{ kind: 'juz', juz } as Row, ...partsOfJuz(juz, juzs[index + 1]).map((part): Row => ({ kind: 'part', part }))]);
}

// The surahs a juz holds, from its first ayah up to the ayah before the next juz begins (the end of the Quran for 30)
function partsOfJuz(juz: JuzInfo, nextJuz: JuzInfo | undefined): JuzPart[] {
  const [startSurah = 1, startAyah = 1] = juz.start.split(':').map(Number);
  const [nextSurah = 115, nextAyah = 1] = nextJuz === undefined ? [] : nextJuz.start.split(':').map(Number);
  const parts: JuzPart[] = [];
  for (let number = startSurah; number <= Math.min(nextSurah, 114); number++) {
    const surah = surahInfo(number);
    if (surah === undefined) continue;
    const from = number === startSurah ? startAyah : 1;
    const to = number === nextSurah ? nextAyah - 1 : surah.ayahCount;
    if (to >= from) parts.push({ juz: juz.juz, surah, from, to });
  }
  return parts;
}

// A surah inside a juz: its name and which ayahs; opens the reader at its first ayah, the same screen as a surah from the
// Surah list (owner, 2026-11-29: it opened the recitation, a different screen)
function JuzPartRow({ part }: { part: JuzPart }) {
  const styles = useStyles();
  const colors = useColors();
  const mushafStyle = useSettings().mushafStyle;
  const whole = part.from === 1 && part.to === part.surah.ayahCount;
  const open = () => {
    const row = appSearchData('madani').rows().find((candidate) => candidate[0] === part.surah.number && candidate[1] === part.from);
    router.push(ayahLink(mushafStyle, part.surah.number, part.from, row?.[2] ?? part.surah.firstPage));
  };
  const ayahs = whole ? tn('place.ayahs', part.surah.ayahCount) : part.from === part.to ? t('place.ayah', { ayah: part.from }) : t('place.ayahRange', { from: part.from, to: part.to });
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.partRow, pressed && styles.rowPressed]} accessibilityLabel={t('home.partLabel', { surah: part.surah.nameSimple, ayahs })}>
      <Text style={styles.partNumber}>{part.surah.number}</Text>
      <Text style={styles.partName} numberOfLines={1}>{part.surah.nameSimple}</Text>
      <Text style={styles.partAyahs}>{ayahs}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

// One juz, drawn the same for both Mushafs (owner, 2026-11-21): its number, its pages in the Mushaf being read, and its
// traditional name in that Mushaf's own script (#35: the Madani name comes with the Madani data, so the Indo-Pak file is
// not loaded for it); a Madani juz not on the phone yet has a small download button beside the row (not inside it, so
// each is its own button for TalkBack, #34). The surahs it holds are listed under it
function JuzRow({ juz }: { juz: JuzInfo }) {
  const styles = useStyles();
  const indoPak = useSettings().mushafStyle === 'indopak';
  const status: PackStatus = usePackStatuses()[juz.juz] ?? { state: 'missing', neededBytes: juz.bytes };
  const pages = indoPak ? juzPagesFor('indopak', juz.juz) : { firstPage: juz.firstPage, lastPage: juz.lastPage };
  return (
    <View>
      <View style={[styles.row, styles.juzRow]}>
        <Pressable onPress={() => router.push(`/read/${pages.firstPage}`)} style={({ pressed }) => [styles.juzOpen, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityLabel={t('home.juzLabel', { juz: juz.juz, first: pages.firstPage, last: pages.lastPage })}>
          <NumberStar number={juz.juz} />
          <View style={styles.rowNames}>
            <Text style={styles.rowName}>{t('place.juz', { juz: juz.juz })}</Text>
            <Text style={styles.rowDetail}>{t('place.pages', { first: pages.firstPage, last: pages.lastPage })}</Text>
          </View>
          {indoPak ? (
            <Text style={[styles.paraName, isIndoPakFontLoaded() && styles.paraNameIndoPak]}>{indoPakJuzName(juz.juz)}</Text>
          ) : (
            <Text style={styles.paraName}>{juz.name}</Text>
          )}
        </Pressable>
        {!indoPak && <JuzState juz={juz} status={status} />}
      </View>
      {!indoPak && status.state === 'failed' && <Text style={styles.rowError}>{downloadProblemText(status.problem, status.neededBytes)}</Text>}
    </View>
  );
}

// The end of a Madani juz row: nothing when it is in the app, a check when downloaded, the progress while downloading,
// and otherwise a small download button that shows its size before it is tapped (#25)
function JuzState({ juz, status }: { juz: JuzInfo; status: PackStatus }) {
  const styles = useStyles();
  const colors = useColors();
  if (status.state === 'built-in') return null;
  if (status.state === 'installed') return <Ionicons name="checkmark-circle" size={18} color={colors.accent} accessibilityLabel={t('home.downloaded')} />;
  if (status.state === 'downloading') {
    return (
      <View style={styles.stateProgress}>
        <Text style={styles.stateText}>{t('units.percent', { percent: Math.round((status.doneBytes / Math.max(1, status.totalBytes)) * 100) })}</Text>
        <ProgressBar share={status.doneBytes / Math.max(1, status.totalBytes)} />
      </View>
    );
  }
  const bytes = status.state === 'missing' || status.state === 'failed' ? status.neededBytes : juz.bytes;
  return (
    <Pressable onPress={() => void downloadJuzs([juz.juz])} style={({ pressed }) => [styles.downloadButton, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityLabel={t(status.state === 'failed' ? 'home.retryJuzLabel' : 'home.downloadJuzLabel', { juz: juz.juz, size: megabytes(bytes) })} hitSlop={8}>
      <Ionicons name={status.state === 'failed' ? 'refresh' : 'cloud-download-outline'} size={18} color={colors.accent} />
      <Text style={styles.downloadSize}>{megabytes(bytes)}</Text>
    </Pressable>
  );
}

// The Page tab: Continue reading where the reader was last left (in this Mushaf), then type a page number and open it
function GoToPage() {
  const styles = useStyles();
  const colors = useColors();
  const mushafStyle = useSettings().mushafStyle;
  const indoPak = mushafStyle === 'indopak';
  const pageCount = pageCountFor(mushafStyle);
  const lastRead = useLastReadPage(mushafKey(mushafStyle));
  const [text, setText] = useState('');
  const page = Number(text);
  const valid = text !== '' && page >= 1 && page <= pageCount;
  const open = () => {
    if (valid) router.push(`/read/${page}`);
  };
  return (
    <View style={styles.pageBox}>
      {lastRead !== null && lastRead <= pageCount && (
        <View style={styles.shortcuts}>
          <Shortcut icon="book" label={t('home.continueReading')} place={t('home.readingPlace', { page: lastRead, surahs: readingDetail(lastRead, indoPak) })} accessibilityLabel={t('home.continueReadingLabel', { page: lastRead })} onPress={() => router.push(`/read/${lastRead}`)} />
        </View>
      )}
      <Text style={styles.pageLabel}>{t('home.goToPage')}</Text>
      <View style={styles.pageRow}>
        <TextInput
          value={text}
          onChangeText={(typed) => setText(typed.replace(/[^0-9]/g, ''))}
          onSubmitEditing={open}
          placeholder={t('home.pageRange', { count: pageCount })}
          placeholderTextColor={colors.inkUnread}
          keyboardType="number-pad"
          returnKeyType="go"
          maxLength={3}
          cursorColor={colors.accent}
          accessibilityLabel={t('home.pageNumberLabel', { count: pageCount })}
          style={styles.pageInput}
        />
        <Pressable onPress={open} disabled={!valid} style={({ pressed }) => [styles.pageOpen, !valid && styles.disabled, pressed && styles.pressedButton]} accessibilityRole="button">
          <Text style={styles.pageOpenText}>{t('home.openPage')}</Text>
        </Pressable>
      </View>
      <Text style={styles.pageHint}>{indoPak ? t('home.indoPakInApp', { count: pageCount }) : t('home.madaniInApp')}</Text>
    </View>
  );
}

// The surahs on a page, for Continue reading
function readingDetail(page: number, indoPak: boolean): string {
  const numbers = indoPak ? indoPakSurahsOnPage(page) : surahsOnPage(page).map((surah) => surah.number);
  return numbers.map((number) => surahInfo(number)?.nameSimple ?? '').join(', ');
}

// A thin bar showing how much of something is done (0–1)
function ProgressBar({ share }: { share: number }) {
  const styles = useStyles();
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` }]} />
    </View>
  );
}

// A number inside two overlapping squares, the eight-pointed star of the Mushaf's margins
function NumberStar({ number }: { number: number }) {
  const styles = useStyles();
  return (
    <View style={styles.star}>
      <View style={styles.starSquare} />
      <View style={[styles.starSquare, styles.starSquareTurned]} />
      <Text style={styles.starNumber}>{number}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  list: { paddingHorizontal: 20, paddingBottom: 40 },
  header: { paddingHorizontal: 20, paddingTop: 10, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 30, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconButton: { padding: 6 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: colors.fill },
  streakText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 54, paddingLeft: 14, paddingRight: 6, borderRadius: 27, backgroundColor: colors.fill },
  searchTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  searchText: { flex: 1, fontSize: 16, color: colors.inkUnread },
  searchMic: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  shortcuts: { borderRadius: 16, backgroundColor: colors.fill, overflow: 'hidden' },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 16, paddingVertical: 12 },
  shortcutPressed: { backgroundColor: colors.border },
  shortcutDivider: { height: StyleSheet.hairlineWidth, marginLeft: 46, backgroundColor: colors.border },
  shortcutText: { flex: 1, fontSize: 16, fontWeight: '500', color: colors.ink },
  shortcutLabel: { fontWeight: '700', color: colors.accent },
  tabs: { flexDirection: 'row', backgroundColor: colors.fill, borderRadius: 14, padding: TABS_PADDING, marginBottom: 4 },
  tabHighlight: { position: 'absolute', top: TABS_PADDING, bottom: TABS_PADDING, left: TABS_PADDING, borderRadius: 11, backgroundColor: colors.card, elevation: 2, shadowColor: '#000000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 11 },
  tabText: { fontSize: 16, fontWeight: '600', color: colors.textSecondary },
  tabTextChosen: { color: colors.ink },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  juzOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  banner: { backgroundColor: colors.fill, borderRadius: 14, padding: 16, gap: 6, marginTop: 14 },
  bannerTitle: { fontSize: 16, fontWeight: '600', color: colors.ink },
  bannerDetail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bannerRowText: { flex: 1 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden', marginTop: 6, alignSelf: 'stretch' },
  progressFill: { height: 6, backgroundColor: colors.accent },
  retry: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.accent },
  retryText: { color: colors.onAccent, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowPressed: { backgroundColor: colors.fill },
  rowNames: { flex: 1, gap: 2 },
  rowName: { fontSize: 16, fontWeight: '600', color: colors.ink },
  rowDetail: { fontSize: 13, color: colors.textSecondary },
  rowError: { fontSize: 13, color: colors.jali, paddingVertical: 6 },
  paraName: { fontSize: 20, fontFamily: UTHMANIC_FAMILY, marginHorizontal: 6, color: colors.ink, writingDirection: 'rtl' },
  paraNameIndoPak: { fontFamily: INDOPAK_FAMILY, fontSize: 18 },
  juzRow: { borderBottomWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: 6 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingLeft: STAR_SIZE + 20, paddingRight: 4 },
  partNumber: { fontSize: 13, color: colors.textSecondary, minWidth: 24 },
  partName: { flex: 1, fontSize: 15, fontWeight: '500', color: colors.ink },
  partAyahs: { fontSize: 13, color: colors.textSecondary },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stateText: { fontSize: 13, color: colors.textSecondary },
  stateProgress: { width: 72, alignItems: 'flex-end' },
  downloadButton: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 10, borderRadius: 18, backgroundColor: colors.fill },
  downloadSize: { fontSize: 13, fontWeight: '600', color: colors.accent },
  pageBox: { gap: 10, paddingVertical: 12 },
  pageLabel: { fontSize: 16, fontWeight: '600', color: colors.ink },
  pageRow: { flexDirection: 'row', gap: 10 },
  pageInput: { width: 110, height: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, textAlign: 'center', fontSize: 22, fontWeight: '600', color: colors.ink, padding: 0 },
  pageOpen: { flex: 1, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  pageOpenText: { fontSize: 16, fontWeight: '600', color: colors.onAccent },
  pageHint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  disabled: { opacity: 0.4 },
  pressedButton: { opacity: 0.85 },
  star: { width: STAR_SIZE + 6, height: STAR_SIZE + 6, alignItems: 'center', justifyContent: 'center' },
  starSquare: { position: 'absolute', width: STAR_SIZE * 0.78, height: STAR_SIZE * 0.78, borderWidth: 1.2, borderColor: colors.accentSoft, borderRadius: 3 },
  starSquareTurned: { transform: [{ rotate: '45deg' }] },
  starNumber: { fontSize: 13, fontWeight: '600', color: colors.ink },
}));
