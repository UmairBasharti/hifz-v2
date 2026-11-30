// The recitation screen (UI_UX_SPEC §5): the surah's Madani pages as printed, with live reveal; a centred title that
// follows the ayah being recited; the bar with Hide words, Recite and Hint; and, at the end, the session summary with
// "Recite again". Stuck hints climb the ladder (§5.3); tapping a marked word opens its detail sheet (§5.5). A surah
// outside Juz ʿAmma first offers its download (MUSHAF_DATA §8.2). Only the pages near the one in view are drawn, so a
// long surah (Al-Baqarah, 48 pages) stays smooth
import type { Strictness, Tempo } from '@hifzai/engine';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Animated, BackHandler, FlatList, LayoutAnimation, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useDragToClose } from '../../components/BottomSheet';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GateNote } from '../../components/GateNote';
import { FadeIn } from '../../components/Motion';
import { NeedsPractice } from '../../components/NeedsPractice';
import { JuzDownload, surahDownloadTitle } from '../../components/JuzDownload';
import { t, tn } from '../../i18n';
import type { PlainKey } from '../../i18n';
import { IndoPakPage } from '../../components/IndoPakPage';
import { ListenPanel, PlayButton, ReciterSheet } from '../../components/ListenPanel';
import { ListenSettingsSheet } from '../../components/ListenSettingsSheet';
import { Dock, DockButton, DockRound, DockStatus } from '../../components/Dock';
import { AyahList, AyahMenu, ayahReciteLink, SurahSteps } from '../../components/AyahList';
import type { IndexRow } from '../../data/search';
import { ViewTabs } from '../../components/ViewTabs';
import { MicButton } from '../../components/MicButton';
import { MushafPage, pageGeometry } from '../../components/MushafPage';
import { JumpSheet } from '../../components/JumpSheet';
import { RecitationBar } from '../../components/RecitationBar';
import { WordSheet } from '../../components/WordSheet';
import { bismillahWords, loadSurahFonts, pagesOfSurah, surahByNumber, surahInfo, useTextRevision, UTHMANIC_FAMILY } from '../../data/quran';
import type { AppSurah, AppWord, SurahInfo } from '../../data/quran';
import { ayahNumberLabel, needsDownload, pageShapeFor, surahForStyle } from '../../data/edition';
import { INDOPAK_FAMILY, loadIndoPakFont } from '../../data/indopak';
import { loadJuzs, usePackStatuses } from '../../data/packs';
import { RecitationController } from '../../recitation/controller';
import { ListenController } from '../../recitation/listen';
import type { AyahRange, RecitationView, WordView } from '../../recitation/controller';
import { prepareModel, readyModel, useModelState } from '../../recitation/model';
import type { ModelState } from '../../recitation/model';
import { currentStreak, localDay, wholeSurahsRecited } from '../../progress/progress-model';
import type { Progress } from '../../progress/progress-model';
import { recordSession, useProgress } from '../../progress/store';
import { partLink, partPlace, planFor } from '../../progress/today-plan';
import { fluencyOf, nextPart } from '../../progress/tutor';
import { scheduleReminders } from '../../recitation/reminders';
import { saveLastPlace } from '../../recitation/progress';
import type { LastPlace } from '../../recitation/progress';
import { currentSettings, updateSettings, useSettings } from '../../recitation/settings';
import type { MushafStyle } from '../../recitation/settings';
import { prefersReducedMotion } from '../../motion';
import { makeStyles, useColors } from '../../theme';

// Offers the download when the surah is not on the phone yet, then reads its words and fonts and makes sure the model
// is ready, then shows the recitation. The screen can open without Home first (a link, or Android restoring the app
// after closing it in the background), so it prepares the model too
export default function ReciteScreen() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ surah: string; from?: string; to?: string; hidden?: string; listen?: string; repeat?: string; start?: string }>();
  const info = surahInfo(Number(params.surah));
  const model = useModelState();
  usePackStatuses();
  useTextRevision();
  const mushafStyle = useSettings().mushafStyle;
  // The surah and Mushaf whose words and fonts are loaded: a switch of Mushaf (or surah) waits for its own fonts (drawn
  // before them, page glyphs show as gaps)
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const fontsReady = info !== undefined && readyFor === `${info.number}:${mushafStyle}`;
  // The Mushaf last drawn stays on screen while a newly chosen one loads, so switching Mushaf never closes the screen:
  // the qari and the recitation carry on where they are (owner, 2026-11-30: "smoothly continue, no reset")
  const lastDrawn = useRef<{ surah: AppSurah; style: MushafStyle } | null>(null);
  const onPhone = info !== undefined && !needsDownload(mushafStyle, info);
  // Listen opened before the speech model is ready stays a listening screen until it closes (the model is only for
  // reciting), so the qari is never cut off when the download finishes
  const [listenOnly] = useState(params.listen === '1' && model.status !== 'ready');
  useEffect(() => {
    void prepareModel();
  }, []);
  useEffect(() => {
    if (info !== undefined && onPhone) void loadSurahThen(info, mushafStyle, () => setReadyFor(`${info.number}:${mushafStyle}`));
  }, [info, onPhone, mushafStyle]);
  if (info === undefined) return <Text style={styles.message}>{t('recite.noSurah', { surah: params.surah })}</Text>;
  if (!onPhone) return <DownloadSurah info={info} />;
  const fresh = surahForStyle(mushafStyle, info.number);
  if (fresh !== undefined && fontsReady) lastDrawn.current = { surah: fresh, style: mushafStyle };
  const drawn = lastDrawn.current?.surah.number === info.number ? lastDrawn.current : null;
  const surah = drawn?.surah;
  const indoPak = drawn?.style === 'indopak';
  if (listenOnly && surah !== undefined) return <ListenOnly surah={surah} indoPak={indoPak} range={rangeFromParams(surah, params.from, params.to)} model={model} />;
  if (model.status === 'failed') return <ModelFailed error={model.error} />;
  if (surah === undefined || model.status !== 'ready') return <Preparing model={model} />;
  return <Recitation surah={surah} indoPak={indoPak} range={rangeFromParams(surah, params.from, params.to)} initiallyHidden={params.hidden === '1'} startListening={params.listen === '1'} startNow={params.start === '1'} repeatAyah={params.repeat === '1'} />;
}

// Gets a surah ready to draw: on Indo-Pak pages the one Indo-Pak font; on Madani pages its juz read from the phone and
// its page fonts. Then reports it is ready
async function loadSurahThen(info: SurahInfo, mushafStyle: MushafStyle, onReady: () => void): Promise<void> {
  if (mushafStyle === 'indopak') {
    await loadIndoPakFont();
    onReady();
    return;
  }
  const loaded = await loadJuzs(info.juzs);
  const surah = loaded ? surahByNumber(info.number) : undefined;
  if (surah === undefined) return;
  await loadSurahFonts(surah);
  onReady();
}

// Before a surah outside Juz ʿAmma: which juz it is in, what the download fetches, and one Download button with its
// progress. The download happens once; after that the surah works offline
function DownloadSurah({ info }: { info: SurahInfo }) {
  const styles = useStyles();
  return (
    <View style={styles.downloadScreen}>
      <JuzDownload title={surahDownloadTitle(info)} juzs={info.juzs} />
    </View>
  );
}

// Close (or Back) in a Listen the reader opened: back to the reader as it was, not to a recitation screen left behind
function closeListenBack(listen: ListenController): void {
  listen.close();
  if (router.canGoBack()) router.back();
}

// The ayahs to recite from the link (?from=2&to=3), kept inside the surah; the whole surah when none are given
function rangeFromParams(surah: AppSurah, from: string | undefined, to: string | undefined): AyahRange {
  const count = surah.ayahs.length;
  const first = Math.min(Math.max(Number(from) || 1, 1), count);
  const last = Math.min(Math.max(Number(to) || count, first), count);
  return { from: first, to: last };
}

// Opens the recitation of some ayahs of a surah in place of this screen (Back still returns to Home). Words the learner
// hid stay hidden (Practise ayah, Change, Next surah); a surah opened from Home always starts with its words shown
function openRange(surahNumber: number, ayahCount: number, range: AyahRange, wordsHidden: boolean): void {
  const query: string[] = [];
  if (range.from !== 1 || range.to !== ayahCount) query.push(`from=${range.from}`, `to=${range.to}`);
  if (wordsHidden) query.push('hidden=1');
  router.replace(query.length === 0 ? `/recite/${surahNumber}` : `/recite/${surahNumber}?${query.join('&')}`);
}

// The speech model could not be prepared: what to do about it, and Try again (#27)
function ModelFailed({ error }: { error: string }) {
  const styles = useStyles();
  return (
    <View style={styles.download}>
      <Text style={styles.downloadTitle}>{t('recite.modelNotReady')}</Text>
      <Text style={styles.downloadBody}>{error}</Text>
      <Pressable onPress={() => void prepareModel()} style={({ pressed }) => [styles.primaryButton, styles.downloadButton, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.primaryButtonText}>{t('common.tryAgain')}</Text>
      </Pressable>
    </View>
  );
}

// The wait before the first recitation: the model's download progress the first time, a spinner otherwise
function Preparing({ model }: { model: ModelState }) {
  const styles = useStyles();
  const colors = useColors();
  // A surah usually opens at once: the spinner shows only when it takes longer, so nothing flashes
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SPINNER_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return <View style={styles.preparing} />;
  return (
    <FadeIn style={styles.preparing}>
      <ActivityIndicator color={colors.accent} />
      {model.status === 'preparing' && <Text style={styles.preparingText}>{model.detail}</Text>}
    </FadeIn>
  );
}

// How long a surah may take to open before the spinner shows
const SPINNER_AFTER_MS = 350;

// Listen before the speech model is ready (owner, 2026-11-29: Listen waited for the 53 MB download it does not need):
// the surah's pages and the player, the words filling in as the qari says them. Over the player, how the model is
// getting on; once it is ready, the mic opens the recitation
function ListenOnly({ surah, indoPak, range, model }: { surah: AppSurah; indoPak: boolean; range: AyahRange; model: ModelState }) {
  const styles = useStyles();
  const listen = useMemo(() => new ListenController(surah.number, range), [surah.number, range.from, range.to]);
  const listening = useSyncExternalStore(listen.subscribe, listen.getView);
  useEffect(() => {
    void listen.open();
    return () => listen.dispose();
  }, [listen]);
  // Out of sight while the qari is paused (Settings over it), he rests: nothing left for a headset to start
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) listen.restIfPaused();
  }, [focused, listen]);
  const [choosingReciter, setChoosingReciter] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<IndexRow | null>(null);
  const { width: screenWidth, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sideways = screenWidth > height;
  const width = screenWidth - insets.left - insets.right;
  const pages = useMemo(() => pagesOfSurah(surah), [surah]);
  const geometry = pageGeometry(width, pageShapeFor(indoPak ? 'indopak' : 'madani'));
  const PageView = indoPak ? IndoPakPage : MushafPage;
  const list = useFollowCursor(surah, pages, listenFollowKey(surah.number, listening), geometry, height, range.from);
  const pressWord = useCallback((wordKey: string) => listen.playFromWord(wordKey), [listen]);
  // Kept the same functions across renders, so the ayah rows redraw only when their own words change
  const listenFrom = useCallback((ayah: number) => listenFromAyah(listen, surah, ayah), [listen, surah]);
  const reciteFrom = useCallback((ayah: number) => router.replace(ayahReciteLink(surah.number, ayah, surah.ayahs.length, false)), [surah]);
  const readerView = useSettings().readerView;
  const recite = () => router.replace(range.from === 1 && range.to === surah.ayahs.length ? `/recite/${surah.number}?start=1` : `/recite/${surah.number}?from=${range.from}&to=${range.to}&start=1`);
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ headerTitle: () => <ReciteTitle surah={surah} range={range} cursorKey={null} onChooseRange={null} />, headerRight: () => <SettingsButton disabled={false} /> }} />
      <ViewTabs view={readerView} />
      <View style={styles.pages}>
        {readerView === 'ayahs' ? (
          <AyahList
            surah={surah.number}
            startAyah={range.from}
            onMore={setMenuFor}
            onSurah={(number) => openRange(number, surahInfo(number)?.ayahCount ?? 1, { from: 1, to: surahInfo(number)?.ayahCount ?? 1 }, false)}
            recitation={{
              surah,
              indoPak,
              range,
              words: listening.words,
              latestKey: listening.wordKey,
              followKey: listenFollowKey(surah.number, listening),
              wordsHidden: false,
              hideAyahNumbers: false,
              peekKeys: NO_KEYS,
              addedAfter: NO_ADDED,
              cursorKey: null,
              stuckLevel: 0,
              buzz: null,
              onWordPress: pressWord,
              onListenFrom: listenFrom,
              onReciteFrom: reciteFrom,
              busy: false,
            }}
          />
        ) : (
        <FlatList
          ref={list.ref}
          data={pages}
          keyExtractor={(page) => String(page)}
          getItemLayout={(_data, index) => ({ length: geometry.height, offset: geometry.height * index, index })}
          initialScrollIndex={list.initialIndex}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={5}
          extraData={[listening.words, listening.wordKey]}
          contentContainerStyle={styles.scroll}
          ListFooterComponent={<View style={styles.pageSteps}><SurahSteps surah={surah.number} onSurah={(number) => openRange(number, surahInfo(number)?.ayahCount ?? 1, { from: 1, to: surahInfo(number)?.ayahCount ?? 1 }, false)} /></View>}
          renderItem={({ item: page }) => (
            <PageView page={page} sessionSurah={surah.number} words={listening.words} latestKey={listening.wordKey} cursorKey={null} stuckLevel={0} wordsHidden={false} hideAyahNumbers={false} peekKeys={NO_KEYS} addedAfter={NO_ADDED} width={width} buzz={null} onWordPress={pressWord} tapAnyWord />
          )}
        />
        )}
      </View>
      <View style={styles.bottom}>
        {model.status !== 'ready' && <ModelNote model={model} />}
        {listening.open ? (
          <ListenPanel listen={listen} view={listening} onChooseReciter={() => setChoosingReciter(true)} onOpenSettings={() => setSettingsOpen(true)} onClose={() => closeListenBack(listen)} slim={sideways} />
        ) : (
          <Dock
            slim={sideways}
            middle={model.status === 'ready' ? <DockRound icon="mic" onPress={recite} accessibilityLabel={t('reader.micSurah', { surah: surah.nameSimple })} /> : <PlayButton playing={false} loading={false} onPress={() => void listen.open()} />}
            right={model.status === 'ready' ? <DockButton icon="play-outline" label={t('bar.listen')} onPress={() => void listen.open()} /> : undefined}
          />
        )}
      </View>
      {settingsOpen && !choosingReciter && <ListenSettingsSheet listen={listen} view={listening} onChooseReciter={() => setChoosingReciter(true)} onClose={() => setSettingsOpen(false)} />}
      {choosingReciter && (
        <ReciterSheet current={listening.reciter} surah={surah.number} onChoose={(reciter) => { listen.chooseReciter(reciter); setChoosingReciter(false); }} onClose={() => setChoosingReciter(false)} />
      )}
      {menuFor !== null && <AyahMenu row={menuFor} replace onClose={() => setMenuFor(null)} />}
    </SafeAreaView>
  );
}

const NO_KEYS: string[] = [];
const NO_ADDED = {};

// What an ayah's listen button does on the recite screen: the qari plays it here when it is among the chosen ayahs; an
// ayah outside them (shown with Earlier ayahs, or after them) opens Listen from it to the end of the surah, as the
// reader does
function listenFromAyah(listen: ListenController, surah: AppSurah, ayah: number): void {
  if (listen.hasAyah(ayah)) {
    listen.playFromAyah(ayah);
    return;
  }
  router.replace(`/recite/${surah.number}?from=${ayah}&to=${surah.ayahs.length}&listen=1`);
}

// Over the player while the model is not ready: how far its download has got (or what failed), and that reciting
// comes when it is ready
function ModelNote({ model }: { model: ModelState }) {
  const styles = useStyles();
  const detail = model.status === 'preparing' ? model.detail : model.status === 'failed' ? model.error : '';
  return (
    <View style={styles.modelNote}>
      <DockStatus text={t('recite.listenFirst')} />
      {detail !== '' && <Text style={styles.modelNoteDetail} numberOfLines={2}>{detail}</Text>}
    </View>
  );
}

// How many times Repeat this ayah recites the ayah (one of the player's Repeat choices, so its chip shows chosen)
const REPEAT_AYAH_TIMES = 5;

// One session over the surah or a range of its ayahs. "Recite again" starts a new one; a new strictness or speed applies
// at once if nothing has been recited yet, and otherwise from the next session. The words start shown (read-along)
// and are hidden only when the learner taps Hide words. A session begun with the words hidden runs in the hifz gate
// (step 4.5): Hide words tapped before anything is recited starts the session again in the gate (or out of it)
function Recitation({ surah, indoPak, range, initiallyHidden, startListening, startNow, repeatAyah }: { surah: AppSurah; indoPak: boolean; range: AyahRange; initiallyHidden: boolean; startListening: boolean; startNow: boolean; repeatAyah: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const settings = useSettings();
  const [wordsHidden, setWordsHidden] = useState(initiallyHidden);
  const [attempt, setAttempt] = useState(0);
  const [choosingRange, setChoosingRange] = useState(false);
  const [choosingReciter, setChoosingReciter] = useState(false);
  const [listenSettingsOpen, setListenSettingsOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<IndexRow | null>(null);
  // Read when a session is made, so a new session takes the words' state at that moment
  const hiddenNow = useRef(wordsHidden);
  hiddenNow.current = wordsHidden;
  // Keyed on the surah number, not the Mushaf's surah object: both Mushafs share the word keys (MUSHAF_DATA §6), so a
  // switch of Mushaf keeps the session and its marks
  const controller = useMemo(() => new RecitationController(surah, range, hiddenNow.current), [surah.number, range.from, range.to, attempt]);
  const view = useSyncExternalStore(controller.subscribe, controller.getView);
  // Listen: the qari recites the chosen ayahs while the page fills in (the microphone stays off meanwhile)
  // Keyed on the surah number, not the Mushaf's surah object, so switching Mushaf keeps the qari playing
  // Repeat this ayah (the ayah view's ⋯): the qari recites it REPEAT_AYAH_TIMES times, unless more are chosen
  const listen = useMemo(() => new ListenController(surah.number, range, repeatAyah ? Math.max(REPEAT_AYAH_TIMES, currentSettings().listenRepeats) : undefined), [surah.number, range.from, range.to, repeatAyah]);
  const listening = useSyncExternalStore(listen.subscribe, listen.getView);
  useEffect(() => () => listen.dispose(), [listen]);
  // Opened with Listen from the reader: the qari starts at once
  useEffect(() => {
    if (startListening) void listen.open();
  }, [listen, startListening]);
  // Opened by a mic or Start button (start=1): the microphone starts at once, so one tap begins the recitation. The
  // link then forgets it, so Android restoring the screen later never starts the microphone by itself
  const startedByLink = useRef(false);
  useEffect(() => {
    if (!startNow || startedByLink.current) return;
    startedByLink.current = true;
    router.setParams({ start: '0' });
    void controller.start();
  }, [controller, startNow]);
  const [openWord, setOpenWord] = useState<string | null>(null);
  const sheetWord = openWord === null ? undefined : findWord(surah, openWord);
  // Stops "How you said it" (kept the same function so the word sheet's cleanup runs only when it closes)
  const stopReplay = useCallback(() => controller.stopPlayback(), [controller]);
  // A tapped word: while Listen is open the qari moves there; otherwise the word's sheet opens. Kept the same function
  // across renders, so the pages do not all redraw
  const pressWord = useCallback((wordKey: string) => {
    if (listen.getView().open) {
      listen.playFromWord(wordKey);
      return;
    }
    setOpenWord(wordKey);
  }, [listen]);
  // Kept the same functions across renders, so the ayah rows redraw only when their own words change
  const listenFrom = useCallback((ayah: number) => listenFromAyah(listen, surah, ayah), [listen, surah]);
  const reciteFrom = useCallback((ayah: number) => router.replace(ayahReciteLink(surah.number, ayah, surah.ayahs.length, wordsHidden)), [surah, wordsHidden]);
  const { width, height } = useWindowDimensions();
  const pages = useMemo(() => pagesOfSurah(surah), [surah]);
  // With the phone on its side the page fills the width (less the room kept clear of the navigation buttons and the
  // camera) and the controls are one slim row under it (owner, 2026-11-29, as quran.com)
  const insets = useSafeAreaInsets();
  const sideways = width > height;
  const pageWidth = width - insets.left - insets.right;
  const geometry = pageGeometry(pageWidth, pageShapeFor(indoPak ? 'indopak' : 'madani'));
  const PageView = indoPak ? IndoPakPage : MushafPage;
  const list = useFollowCursor(surah, pages, listening.open ? listenFollowKey(surah.number, listening) : view.cursorKey, geometry, height, range.from);
  // The session's place and record are kept in the Mushaf on screen when it ends
  const shownNow = useRef({ surah, indoPak });
  shownNow.current = { surah, indoPak };
  useEffect(() => () => {
    const shown = shownNow.current;
    rememberPlace(shown.surah, controller);
    rememberSession(shown.surah, controller, shown.indoPak ? 'indopak' : 'madani');
    void controller.dispose();
  }, [controller]);
  useEffect(() => {
    controller.setWordsHidden(wordsHidden);
  }, [controller, wordsHidden]);
  useEffect(() => {
    const changed = controller.strictness !== settings.strictness || controller.tempo !== settings.tempo || (controller.gateLevel !== null) !== wordsHidden;
    const untouched = controller.getView().phase === 'idle' && controller.getView().latestKey === null;
    if (changed && untouched) setAttempt((count) => count + 1);
  }, [controller, settings.strictness, settings.tempo, wordsHidden]);
  const active = view.phase === 'starting' || view.phase === 'reciting' || view.phase === 'stopping';
  // The controls slide down out of the way (owner, 2026-11-21: a full page did not fit above them), leaving a floating
  // mic; what the learner must see (the summary, Listen to yourself, a mic problem) always brings them back
  const [controlsOpen, setControlsOpen] = useState(true);
  const mustShowControls = view.phase === 'complete' || (view.phase === 'idle' && view.latestKey !== null) || view.error !== null || view.micDenied;
  // The results or paused panel put away by a swipe down or a tap on the page (owner, 2026-12-01); the floating button
  // brings it back, and a new state of the recitation shows it again
  const [panelPutAway, setPanelPutAway] = useState(false);
  useEffect(() => setPanelPutAway(false), [view.phase]);
  const showControls = sideways || (mustShowControls ? !panelPutAway : controlsOpen);
  const slideControls = (open: boolean) => {
    if (!prefersReducedMotion()) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setControlsOpen(open);
    if (open) setPanelPutAway(false);
  };
  // Puts the panel away: the results or paused panel until brought back, the controls as their handle does
  const putPanelAway = () => {
    if (!mustShowControls) {
      slideControls(false);
      return;
    }
    if (!prefersReducedMotion()) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setPanelPutAway(true);
  };
  const panelDrag = useDragToClose(putPanelAway);
  // The microphone never starts while the qari is playing or Listen is open (his voice would be taken for the learner's)
  const recite = () => {
    if (listening.open) return;
    void (view.phase === 'reciting' ? controller.stop() : controller.start());
  };
  // While listening, Back stops the recitation (as the mic does) instead of leaving the surah; a second Back leaves.
  // A child or an older reader pressing Back by accident keeps their place and results (owner, 2026-11-21)
  // Both Back rules apply only while this screen is on top: with Settings open over it, Back leaves Settings (owner,
  // 2026-11-21: Back in Settings closed Listen instead)
  const focused = useIsFocused();
  // Out of sight while the qari is paused (Settings over it), he rests: nothing left for a headset to start
  useEffect(() => {
    if (!focused) listen.restIfPaused();
  }, [focused, listen]);
  useEffect(() => {
    if (!active || !focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void controller.stop();
      return true;
    });
    return () => subscription.remove();
  }, [active, focused, controller]);
  // While Listen is open, Back closes it first
  useEffect(() => {
    if (!listening.open || !focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (startListening) closeListenBack(listen);
      else listen.close();
      return true;
    });
    return () => subscription.remove();
  }, [listening.open, focused, listen, startListening]);
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen
        options={{
          headerTitle: () => <ReciteTitle surah={surah} range={range} cursorKey={view.phase === 'idle' ? null : view.cursorKey} onChooseRange={view.phase === 'idle' && view.latestKey === null ? () => setChoosingRange(true) : null} />,
          // The same ⚙ as the reader's: the app's Settings (owner, 2026-11-29); each ayah's ⋯ has the reading settings
          headerRight: () => <SettingsButton disabled={active} />,
        }}
      />
      <ViewTabs view={settings.readerView} />
      {/* A tap on the page puts the results or paused panel away; words keep their own taps */}
      <Pressable style={styles.pages} onPress={putPanelAway} disabled={!(mustShowControls && showControls && !sideways)} accessible={false}>
      {settings.readerView === 'ayahs' ? (
        <AyahList
          surah={surah.number}
          startAyah={range.from}
          onMore={setMenuFor}
          onSurah={(number) => openRange(number, surahInfo(number)?.ayahCount ?? 1, { from: 1, to: surahInfo(number)?.ayahCount ?? 1 }, wordsHidden)}
          recitation={{
            surah,
            indoPak,
            range,
            words: listening.open ? listening.words : view.words,
            latestKey: listening.open ? listening.wordKey : view.latestKey,
            followKey: listening.open ? listenFollowKey(surah.number, listening) : view.cursorKey,
            wordsHidden: wordsHidden && !listening.open,
            hideAyahNumbers: settings.hideAyahNumbers,
            peekKeys: view.peekKeys,
            addedAfter: view.addedAfter,
            cursorKey: listening.open ? null : view.cursorKey,
            stuckLevel: listening.open ? 0 : view.stuckKey === view.cursorKey ? view.stuckLevel : 0,
            buzz: buzzOf(view),
            onWordPress: pressWord,
            onListenFrom: listenFrom,
            onReciteFrom: reciteFrom,
            busy: active,
          }}
        />
      ) : (
      <FlatList
        ref={list.ref}
        data={pages}
        keyExtractor={(page) => String(page)}
        getItemLayout={(_data, index) => ({ length: geometry.height, offset: geometry.height * index, index })}
        initialScrollIndex={list.initialIndex}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={5}
        extraData={[view, wordsHidden, settings.hideAyahNumbers, listening.words, listening.wordKey]}
        contentContainerStyle={styles.scroll}
        ListFooterComponent={active ? undefined : <View style={styles.pageSteps}><SurahSteps surah={surah.number} onSurah={(number) => openRange(number, surahInfo(number)?.ayahCount ?? 1, { from: 1, to: surahInfo(number)?.ayahCount ?? 1 }, wordsHidden)} /></View>}
        renderItem={({ item: page }) => (
          <PageView
            page={page}
            sessionSurah={surah.number}
            words={listening.open ? listening.words : view.words}
            latestKey={listening.open ? listening.wordKey : view.latestKey}
            cursorKey={listening.open ? null : view.cursorKey}
            stuckLevel={listening.open ? 0 : view.stuckKey === view.cursorKey ? view.stuckLevel : 0}
            wordsHidden={wordsHidden && !listening.open}
            hideAyahNumbers={settings.hideAyahNumbers}
            peekKeys={view.peekKeys}
            addedAfter={view.addedAfter}
            width={pageWidth}
            buzz={buzzOf(view)}
            onWordPress={pressWord}
            tapAnyWord
          />
        )}
      />
      )}
      {!showControls && (
        <FloatingControls onShowControls={() => slideControls(true)}>
          {listening.open ? (
            <PlayButton playing={listening.playing} loading={listening.loading} onPress={() => (listening.playing ? listen.pause() : listen.play())} />
          ) : view.phase === 'complete' ? null : (
            <View style={styles.capsuleMic}>
              <MicButton listening={view.phase === 'reciting'} busy={view.phase === 'starting' || view.phase === 'stopping'} levels={controller.levels} onPress={recite} />
            </View>
          )}
        </FloatingControls>
      )}
      </Pressable>
      {showControls && (
      <Animated.View style={[styles.bottom, { transform: [{ translateY: panelDrag.offset }] }]} {...(sideways ? {} : panelDrag.handlers)}>
        {!sideways && <HideControlsHandle onPress={putPanelAway} />}
        {wordsHidden && view.luqmaKeys.length === 0 && view.gateFail === null && <StuckHint view={view} surah={surah} />}
        {view.luqmaKeys.length > 0 && view.phase === 'reciting' && (
          <FadeIn style={[styles.slipNote, styles.luqmaNote]}>
            <Ionicons name="headset" size={20} color={colors.accent} />
            <Text style={styles.slipNoteText}>{t('gate.luqma')}</Text>
          </FadeIn>
        )}
        {view.gateFail !== null && view.phase === 'reciting' && view.luqmaKeys.length === 0 && (
          <GateNote triesUsed={view.gateFail.triesUsed} triesAllowed={view.gateFail.triesAllowed} canOverride={view.gateFail.canOverride} count={view.gateFail.count} onOverride={() => controller.saidItRight()} />
        )}
        {view.hintNote && view.phase === 'reciting' && view.luqmaKeys.length === 0 && (
          <FadeIn style={styles.slipNote}>
            <Text style={styles.slipNoteText}>{t('gate.tapHint')}</Text>
          </FadeIn>
        )}
        {view.cantFollow && view.phase === 'reciting' && (
          <FadeIn style={styles.slipNote}>
            <Text style={styles.slipNoteText}>{t('recite.cantFollow')}</Text>
          </FadeIn>
        )}
        {view.stoppedQuiet && view.phase === 'idle' && (
          <FadeIn style={styles.slipNote}>
            <Text style={styles.slipNoteText}>{t('recite.stoppedQuiet')}</Text>
          </FadeIn>
        )}
        {view.slipNote && view.phase === 'reciting' && view.differentWord !== null && view.differentWord.retryKeys.length > 0 ? (
          <FadeIn key={view.differentWord.count} style={[styles.slipNote, styles.differentNote]}>
            <Text style={styles.slipNoteText}>{t('recite.differentWord')}</Text>
            <Text allowFontScaling={false} style={styles.retryWords}>{view.differentWord.retryKeys.map((key) => findWordOrUndefined(surah, key)?.textUthmani ?? '').join(' ')}</Text>
          </FadeIn>
        ) : view.slipNote && view.phase === 'reciting' ? (
          <FadeIn style={styles.slipNote}>
            <Text style={styles.slipNoteText}>{t(view.cursorKey === null ? 'recite.slipFix' : 'recite.slipFixOrCarryOn')}</Text>
          </FadeIn>
        ) : null}
        {view.paceSuggestion !== null && view.phase === 'reciting' && (
          <FadeIn rise={8} style={styles.stretch}>
            <PaceNote current={controller.tempo} suggested={view.paceSuggestion} onDismiss={() => controller.dismissPaceSuggestion()} />
          </FadeIn>
        )}
        {view.phase === 'reciting' && view.cursorKey === null && view.latestKey !== null && (
          <FadeIn rise={8} style={styles.finishing}>
            <Text style={styles.finishingText}>{t('recite.finishing')}</Text>
            <Pressable onPress={recite} style={({ pressed }) => [styles.finishNow, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.finishNowText}>{t('recite.finishNow')}</Text>
            </Pressable>
          </FadeIn>
        )}
        {view.error !== null && <Text style={styles.error}>{view.error}</Text>}
        {view.micDenied && (
          <Pressable onPress={() => void Linking.openSettings()} style={({ pressed }) => [styles.openSettings, pressed && styles.pressed]}>
            <Text style={styles.openSettingsText}>{t('recite.openSettings')}</Text>
          </Pressable>
        )}
        {listening.open ? (
          <ListenPanel listen={listen} view={listening} onChooseReciter={() => setChoosingReciter(true)} onOpenSettings={() => setListenSettingsOpen(true)} onClose={startListening ? () => closeListenBack(listen) : undefined} slim={sideways} />
        ) : view.phase === 'complete' && view.needsPractice ? (
          <FadeIn rise={16} style={styles.stretch}>
            <NeedsPractice onListen={() => void listen.open()} onRead={() => router.push(`/read/${pageOfWord(surah, view.cursorKey) ?? pages[0] ?? 1}`)} onTryAgain={() => setAttempt((count) => count + 1)} />
          </FadeIn>
        ) : view.phase === 'complete' ? (
          <FadeIn rise={16} style={styles.stretch}>
            <Summary surah={surah} range={range} view={view} strictness={controller.strictness} wordsHidden={wordsHidden} startedAtMs={controller.startedAtMs()} onReciteAgain={() => setAttempt((count) => count + 1)} replay={replayOf(controller, surah, range)} onOpenWord={setOpenWord} onScroll={panelDrag.onScroll} />
          </FadeIn>
        ) : (
          <>
          {view.phase === 'idle' && view.latestKey !== null && (
            <FadeIn rise={8} style={styles.stretch}>
              <PausedPanel surah={surah} view={view} replay={replayOf(controller, surah, range)} onResults={() => controller.finishEarly()} />
            </FadeIn>
          )}
          <RecitationBar
            phase={view.phase}
            levels={controller.levels}
            wordsHidden={wordsHidden}
            onToggleWords={() => setWordsHidden((hidden) => !hidden)}
            onRecite={recite}
            onHint={() => controller.peek()}
            onListen={view.phase === 'idle' ? () => void listen.open() : null}
            slim={sideways}
          />
          </>
        )}
      </Animated.View>
      )}
      {openWord !== null && sheetWord !== undefined && view.words[openWord] !== undefined && (
        <WordSheet
          key={openWord}
          word={sheetWord}
          state={view.words[openWord] as WordView}
          vocabulary={readyModel().vocabulary}
          units={controller.wordUnitNames(openWord)}
          canReplay={currentSettings().keepReplay && (view.words[openWord] as WordView).mark !== 'hidden'}
          micOn={active}
          onReplay={() => controller.playWord(openWord)}
          onStopReplay={stopReplay}
          addedAfter={(view.addedAfter[openWord] ?? 0) > 0}
          onPractiseAyah={ayahOfKey(openWord) > 0 ? () => openRange(surah.number, surah.ayahs.length, { from: ayahOfKey(openWord), to: ayahOfKey(openWord) }, wordsHidden) : undefined}
          onClose={() => setOpenWord(null)}
        />
      )}
      {menuFor !== null && <AyahMenu row={menuFor} replace onClose={() => setMenuFor(null)} />}
      {listenSettingsOpen && !choosingReciter && (
        <ListenSettingsSheet listen={listen} view={listening} onChooseReciter={() => setChoosingReciter(true)} onClose={() => setListenSettingsOpen(false)} />
      )}
      {choosingReciter && (
        <ReciterSheet
          current={listening.reciter}
          surah={surah.number}
          onChoose={(reciter) => {
            listen.chooseReciter(reciter);
            setChoosingReciter(false);
          }}
          onClose={() => setChoosingReciter(false)}
        />
      )}
      {choosingRange && (
        <JumpSheet
          surah={surah.number}
          onAyah={(number, ayah) => {
            const count = surahInfo(number)?.ayahCount ?? ayah;
            openRange(number, count, { from: ayah, to: count }, wordsHidden);
          }}
          range={{ ayahCount: surah.ayahs.length, current: range, onStart: (chosen) => openRange(surah.number, surah.ayahs.length, chosen, wordsHidden) }}
          onClose={() => setChoosingRange(false)}
        />
      )}
    </SafeAreaView>
  );
}

// The header's title: the surah's name, and under it the ayah being recited (no cursor before the first take). Before
// reciting, the line under the name is the button that chooses the ayahs ("Ayahs 1–88 ▾")
function ReciteTitle({ surah, range, cursorKey, onChooseRange }: { surah: AppSurah; range: AyahRange; cursorKey: string | null; onChooseRange: (() => void) | null }) {
  const styles = useStyles();
  const colors = useColors();
  if (onChooseRange === null) {
    return (
      <View style={styles.titleBox}>
        <Text style={styles.title}>{surah.nameSimple}</Text>
        <Text style={styles.subtitle}>{ayahLabel(surah, range, cursorKey)}</Text>
      </View>
    );
  }
  const label = rangeLabel(range);
  return (
    <Pressable onPress={onChooseRange} hitSlop={8} style={({ pressed }) => [styles.titleBox, pressed && styles.pressedTitle]} accessibilityRole="button" accessibilityLabel={t('recite.titleLabel', { surah: surah.nameSimple, range: label })}>
      <Text style={styles.title}>{surah.nameSimple}</Text>
      <View style={styles.rangeButton}>
        <Text style={styles.rangeButtonText}>{label}</Text>
        <Ionicons name="chevron-down" size={14} color={colors.accent} />
      </View>
    </Pressable>
  );
}

// "Ayahs 1–88", or "Ayah 3" for a single ayah
function rangeLabel(range: AyahRange): string {
  return range.from === range.to ? t('place.ayah', { ayah: range.from }) : t('place.ayahRange', { from: range.from, to: range.to });
}

// "Surah 95, ayah 4 of 8" while reciting, numbered as the Mushaf in use numbers it; before the first word, the surah's
// length or the chosen ayahs
function ayahLabel(surah: AppSurah, range: AyahRange, cursorKey: string | null): string {
  const ayah = cursorKey === null ? undefined : Number(cursorKey.split(':')[1]);
  if (ayah === undefined || Number.isNaN(ayah)) return t('recite.surahRange', { number: surah.number, range: rangeWords(surah, range) });
  const number = ayah === 0 ? null : ayahNumberLabel(currentSettings().mushafStyle, surah.number, ayah);
  if (number === null) return t('recite.surahBismillah', { number: surah.number });
  return t('recite.surahAyah', { number: surah.number, ayah: number, count: surah.ayahs.length });
}

// "3 ayahs" for the whole surah, or "ayahs 2–3" / "ayah 3" for a chosen range
function rangeWords(surah: AppSurah, range: AyahRange): string {
  if (range.from === 1 && range.to === surah.ayahs.length) return tn('place.ayahs', surah.ayahs.length);
  return range.from === range.to ? t('recite.ayahLower', { ayah: range.from }) : t('recite.ayahsLower', { from: range.from, to: range.to });
}

// The ayah number of a word key (0 for the isti'adha and Bismillah)
function ayahOfKey(wordKey: string): number {
  return Number(wordKey.split(':')[1]) || 0;
}

// The labelled button at the top of the controls that slides them down, so the whole page shows. Words with the arrow,
// so children and older readers see what it does (owner, 2026-11-21: a bare arrow is hard to find)
function HideControlsHandle({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.handle, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('recite.fullPageLabel')}>
      <Ionicons name="chevron-down" size={18} color={colors.ink} />
      <Text style={styles.handleText}>{t('recite.fullPage')}</Text>
    </Pressable>
  );
}

// With the controls down: one floating capsule over the foot of the page, holding the main button (the mic, which still
// starts and stops a recitation, or the qari's Play / Pause while Listen is open) and a labelled button that brings
// the controls back up
function FloatingControls({ children, onShowControls }: { children: React.ReactNode; onShowControls: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <FadeIn rise={12} style={styles.floating} pointerEvents="box-none">
      <View style={styles.capsule}>
        {children}
        <Pressable onPress={onShowControls} hitSlop={8} style={({ pressed }) => [styles.showControls, pressed && styles.pressedFloating]} accessibilityRole="button" accessibilityLabel={t('recite.showControls')}>
          <Ionicons name="chevron-up" size={20} color={colors.accent} />
          <Text style={styles.showControlsText}>{t('recite.showControls')}</Text>
        </Pressable>
      </View>
    </FadeIn>
  );
}

// The gear in the header: the app's Settings, which cannot change in the middle of a recitation
function SettingsButton({ disabled }: { disabled: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={() => router.push('/settings')} disabled={disabled} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('home.settings')} style={disabled && styles.disabled}>
      <Ionicons name="settings-outline" size={22} color={colors.accent} />
    </Pressable>
  );
}

// How often the player moves its bar, and the size of the bar's round handle
const PLAYER_TICK_MS = 250;
const SEEK_THUMB = 16;

// The speeds in plain words, for the pace note
const TEMPO_WORDS: Record<Tempo, { name: PlainKey; pace: PlainKey }> = {
  auto: { name: 'settings.auto', pace: 'pace.yourOwn' },
  hadr: { name: 'settings.hadr', pace: 'pace.fast' },
  tadwir: { name: 'settings.tadwir', pace: 'pace.medium' },
  tahqiq: { name: 'settings.tahqiq', pace: 'pace.slow' },
};

// A gentle note when the learner's pace has differed from their speed setting for a while (the engine notices after
// about 30 s). Choosing the suggested speed applies from the next recitation, so this one is not interrupted
function PaceNote({ current, suggested, onDismiss }: { current: Tempo; suggested: Tempo; onDismiss: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const choose = () => {
    updateSettings({ tempo: suggested });
    onDismiss();
  };
  return (
    <View style={styles.paceNote}>
      <Text style={styles.paceText}>{t('pace.note', { suggested: t(TEMPO_WORDS[suggested].pace), current: t(TEMPO_WORDS[current].pace) })}</Text>
      <View style={styles.paceButtons}>
        <Pressable onPress={choose} style={({ pressed }) => [styles.paceChoose, pressed && styles.pressed]}>
          <Text style={styles.paceChooseText}>{t('pace.useNextTime', { name: t(TEMPO_WORDS[suggested].name) })}</Text>
        </Pressable>
        <Pressable onPress={onDismiss} hitSlop={10} accessibilityLabel={t('recite.dismiss')}>
          <Ionicons name="close" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

// Keeps the line being recited about a quarter of the way down the screen. Every page has the same height, so a line's
// place is arithmetic: the page's index times the page height, plus the line's top. Before the first word of the surah
// is reached (isti'adha, Bismillah) it aims at the range's first ayah, so a surah at the bottom of a page opens in view
type PageGeometry = ReturnType<typeof pageGeometry>;

function useFollowCursor(surah: AppSurah, pages: number[], cursorKey: string | null, geometry: PageGeometry, screenHeight: number, firstAyah: number) {
  const ref = useRef<FlatList<number>>(null);
  const firstScroll = useRef(true);
  // The page size the list was last laid out at: after the phone turns, the place is found again at once, not slid to
  const laidOutAt = useRef(geometry.height);
  const [initialIndex] = useState(() => Math.max(0, pages.indexOf(targetLine(surah, null, firstAyah)?.page ?? pages[0] ?? 0)));
  useEffect(() => {
    const goal = targetLine(surah, cursorKey, firstAyah);
    const index = goal === null ? -1 : pages.indexOf(goal.page);
    if (goal === null || index < 0) return;
    const turned = laidOutAt.current !== geometry.height;
    laidOutAt.current = geometry.height;
    const offset = index * geometry.height + geometry.paddingTop + (goal.line - 1) * geometry.lineHeight - screenHeight * 0.25;
    ref.current?.scrollToOffset({ offset: Math.max(0, offset), animated: !firstScroll.current && !turned });
    firstScroll.current = false;
  }, [surah, pages, cursorKey, geometry.height, geometry.lineHeight, geometry.paddingTop, screenHeight, firstAyah]);
  return { ref, initialIndex };
}

// The word Listen keeps in view: the qari's word, or the first word of the ayah playing while he is between words. The
// green word is cleared in the pause before an ayah's first word, and following nothing sent the page back to the
// range's start, so it jumped up and down at every ayah (Build 16)
function listenFollowKey(surahNumber: number, listening: { ayah: number; wordKey: string | null }): string {
  return listening.wordKey ?? `${surahNumber}:${listening.ayah}:1`;
}

// The page and line to keep in view: the cursor's word, or the range's first word before reciting
function targetLine(surah: AppSurah, cursorKey: string | null, firstAyah: number): { page: number; line: number } | null {
  const word = (cursorKey === null ? undefined : findWordOrUndefined(surah, cursorKey)) ?? surah.ayahs[firstAyah - 1]?.words[0];
  if (word === undefined || word.page === null || word.line === null) return null;
  return { page: word.page, line: word.line };
}

// The hint ladder (UI_UX_SPEC §5.3): level 1 the slot pulses (in the Mushaf), level 2 the first letter appears here,
// level 3 the word appears in muted ink (in the Mushaf, counted as hinted)
function StuckHint({ view, surah }: { view: RecitationView; surah: AppSurah }) {
  const styles = useStyles();
  if (view.stuckLevel < 2 || view.stuckKey === null) return null;
  const firstLetter = [...(stuckWordText(surah, view.stuckKey) ?? '')][0];
  if (firstLetter === undefined) return null;
  return (
    <View style={styles.hint}>
      <Text style={styles.hintText}>{t('recite.nextStartsWith')}</Text>
      <Text style={styles.hintLetter}>{firstLetter}</Text>
    </View>
  );
}

// After stopping part-way (UI_UX_SPEC §7): where the learner stopped, Listen to yourself, and the results so far. The mic
// below carries on from the same place
// What "Listen to yourself" needs from the session: how long the kept audio is, playing it from a point, and stopping;
// and the learner's Save (Android 10 and later) and Share of it
type Replay = { lengthMs: number; playFrom: (offsetMs: number) => number; stop: () => void; owner: () => number; canSave: boolean; save: () => Promise<string>; share: () => Promise<void> };

// The session's replay as the player and the Save / Share buttons use it
function replayOf(controller: RecitationController, surah: AppSurah, range: AyahRange): Replay {
  return {
    lengthMs: controller.replayLengthMs(),
    playFrom: (offsetMs) => controller.playSessionFrom(offsetMs),
    stop: () => controller.stopPlayback(),
    owner: () => controller.playbackOwner(),
    canSave: controller.canSaveRecording(),
    save: () => controller.saveRecording(recordingName(surah, range)),
    share: () => controller.shareRecording(recordingName(surah, range)),
  };
}

// The file name of a saved or shared recording: "HifzAI - Al-Jumu'ah 5-10 - 2026-11-27 15-40" (no ayahs for the whole
// surah), with the time of the tap
function recordingName(surah: AppSurah, range: AyahRange): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const wholeSurah = range.from === 1 && range.to === surah.ayahs.length;
  const ayahs = wholeSurah ? '' : ` ${range.from}-${range.to}`;
  return `HifzAI - ${surah.nameSimple}${ayahs} - ${date}`;
}

type PausedProps = { surah: AppSurah; view: RecitationView; replay: Replay; onResults: () => void };

function PausedPanel({ surah, view, replay, onResults }: PausedProps) {
  const styles = useStyles();
  const colors = useColors();
  const ayah = view.cursorKey === null ? null : ayahOfKey(view.cursorKey);
  return (
    <View style={styles.paused}>
      <Text style={styles.pausedTitle}>{ayah === null || ayah === 0 ? t('paused.title') : t('paused.titleAt', { ayah, count: surah.ayahs.length })}</Text>
      {view.pausedBy !== null && <Text style={styles.summaryCounts}>{t(view.pausedBy === 'call' ? 'paused.byCall' : 'paused.byBackground')}</Text>}
      <Text style={styles.summaryCounts}>{t('paused.carryOn')}</Text>
      {currentSettings().keepReplay && <ListenToYourself replay={replay} />}
      {currentSettings().keepReplay && <RecordingActions replay={replay} />}
      <View style={styles.pausedButtons}>
        <Pressable onPress={onResults} style={({ pressed }) => [styles.listenButton, pressed && styles.pressed]} accessibilityRole="button">
          <Ionicons name="list" size={18} color={colors.accent} />
          <Text style={styles.listenText}>{t('paused.resultsSoFar')}</Text>
        </Pressable>
      </View>
      {!currentSettings().keepReplay && <Text style={styles.summaryCounts}>{t('paused.turnOnReplay')}</Text>}
    </View>
  );
}

// The session summary (UI_UX_SPEC §7): what was found, the info line when the Bismillah was not heard, and the way on.
// After "See results so far" it says where the learner stopped and offers to continue from there. No celebration
// (owner, 2026-12-01: "keep things simple and easy to use"): a clean recitation shows the same headline with a tick
// onScroll: the summary's list tells the panel's drag whether it is at its top (a swipe down then puts the panel away)
type SummaryProps = { surah: AppSurah; range: AyahRange; view: RecitationView; strictness: Strictness; wordsHidden: boolean; startedAtMs: number | null; onReciteAgain: () => void; replay: Replay; onOpenWord: (wordKey: string) => void; onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => void };

function Summary({ surah, range, view, strictness, wordsHidden, startedAtMs, onReciteAgain, replay, onOpenWord, onScroll }: SummaryProps) {
  const styles = useStyles();
  const colors = useColors();
  const { height } = useWindowDimensions();
  const states = Object.values(view.words);
  const slips = states.filter((state) => state.mark === 'skipped' || state.mark === 'wrong' || state.verdict === 'red').length + Object.values(view.addedAfter).reduce((sum, count) => sum + count, 0);
  const tips = states.filter((state) => state.verdict === 'amber').length;
  const hinted = states.filter((state) => state.mark === 'hinted' || state.peeked).length;
  const corrected = states.filter((state) => state.corrected).length;
  const next = surahInfo(surah.number + 1);
  const cursorAyah = view.cursorKey === null ? 0 : ayahOfKey(view.cursorKey);
  const stoppedAt = cursorAyah >= range.from && cursorAyah <= range.to ? cursorAyah : null;
  const slipAyahs = ayahsWithSlips(view, wordsHidden);
  const practise = slipAyahs.length === 0 ? null : { from: slipAyahs[0] ?? 1, to: slipAyahs[slipAyahs.length - 1] ?? 1 };
  const unclear = states.filter((state) => state.verdict === 'unclear').length;
  // The Tutor (docs/TUTOR_PROPOSAL.md §4): how fluent this recitation was, and the next part of today's plan, counting it
  const fluency = fluencyOf(view.words);
  const progress = useProgress();
  const settings = useSettings();
  const nextInPlan = useMemo(() => {
    const plan = planFor(progress, settings, { surah: surah.number, fromAyah: range.from, toAyah: range.to, wordsHidden, endedEarly: view.endedEarly, words: view.words });
    const next = nextPart(plan);
    // A part inside what was just recited is not a next step (An-Nas 1–3 was offered after the whole of An-Nas)
    const inside = next !== null && next.surah === surah.number && next.fromAyah >= range.from && next.toAyah <= range.to;
    return next === null || inside ? null : next;
  }, [progress, settings, surah.number, range.from, range.to, wordsHidden, view.endedEarly, view.words]);
  return (
    <ScrollView style={[styles.summaryScroll, { maxHeight: height * SUMMARY_MAX_SHARE }]} contentContainerStyle={styles.summary} showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16}>
      <View style={styles.headline}>
        <View style={[styles.headlineBadge, { backgroundColor: slips === 0 ? colors.accent : colors.jali }]}>
          {slips === 0 ? <Ionicons name="checkmark" size={26} color={colors.onAccent} /> : <Text style={styles.headlineCount}>{slips}</Text>}
        </View>
        <View style={styles.headlineText}>
          <Text style={styles.summaryTitle}>{t(view.endedEarly ? 'summary.resultsSoFar' : 'summary.complete', { surah: surah.nameSimple })}</Text>
          <Text style={styles.summaryResult}>{slips === 0 ? t('summary.noIssues') : tn('summary.slips', slips)}</Text>
        </View>
      </View>
      <MarkCounts amber={tips} unclear={unclear} helped={hinted} fixed={corrected} />
      {wordsHidden && fluency !== null && <Text style={styles.summaryCounts}>{t('summary.fluency', { percent: Math.round(fluency * 100) })}</Text>}
      {nextInPlan !== null && (
        <Pressable style={({ pressed }) => [styles.primaryButton, styles.practiseButton, pressed && styles.pressed]} onPress={() => router.replace(partLink(nextInPlan))}>
          <Text style={styles.primaryButtonText} numberOfLines={1}>{t('summary.nextInPlan', { place: partPlace(nextInPlan) })}</Text>
        </Pressable>
      )}
      <WordsToLookAt surah={surah} view={view} onOpenWord={onOpenWord} />
      {otherLevelsLine(states, strictness) !== null && <Text style={styles.summaryCounts}>{otherLevelsLine(states, strictness)}</Text>}
      {view.bismillahNotHeard && <Text style={styles.summaryCounts}>{t('summary.bismillahNotHeard')}</Text>}
      {currentSettings().keepReplay ? (
        <>
          <ListenToYourself replay={replay} />
          <RecordingActions replay={replay} />
        </>
      ) : (
        <Text style={styles.summaryCounts}>{t('summary.turnOnReplay')}</Text>
      )}
      {practise !== null && (
        <Pressable style={({ pressed }) => [styles.primaryButton, styles.practiseButton, pressed && styles.pressed]} onPress={() => openRange(surah.number, surah.ayahs.length, practise, wordsHidden)}>
          <Text style={styles.primaryButtonText}>{practise.from === practise.to ? t('summary.practiseAyah', { ayah: practise.from }) : t('summary.practiseAyahs', { from: practise.from, to: practise.to })}</Text>
        </Pressable>
      )}
      <View style={styles.summaryButtons}>
        <Pressable style={({ pressed }) => [practise === null ? styles.primaryButton : styles.secondaryButton, pressed && styles.pressed]} onPress={onReciteAgain}>
          <Text style={practise === null ? styles.primaryButtonText : styles.secondaryButtonText}>{t('summary.reciteAgain')}</Text>
        </Pressable>
        {view.endedEarly && stoppedAt !== null ? (
          <Pressable style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} onPress={() => openRange(surah.number, surah.ayahs.length, { from: stoppedAt, to: range.to }, wordsHidden)}>
            <Text style={styles.secondaryButtonText} numberOfLines={1}>{t('summary.continueFrom', { ayah: stoppedAt })}</Text>
          </Pressable>
        ) : next === undefined ? (
          <Pressable style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
            <Text style={styles.secondaryButtonText}>{t('summary.done')}</Text>
          </Pressable>
        ) : (
          <Pressable style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} onPress={() => openRange(next.number, next.ayahCount, { from: 1, to: next.ayahCount }, wordsHidden)}>
            <Text style={styles.secondaryButtonText} numberOfLines={1}>{t('summary.next', { surah: next.nameSimple })}</Text>
          </Pressable>
        )}
      </View>
      <Pressable onPress={() => router.push('/colours')} hitSlop={8} style={styles.coloursLink}>
        <Text style={styles.coloursLinkText}>{t('summary.colours')}</Text>
      </Pressable>
      <Text style={styles.summaryFooter}>{t('common.feedbackCanBeWrong')}</Text>
    </ScrollView>
  );
}

// The other marks as small chips with the page's own dots (amber, grey) and looks (needed help, fixed), only those
// that happened; red is in the headline
function MarkCounts({ amber, unclear, helped, fixed }: { amber: number; unclear: number; helped: number; fixed: number }) {
  const styles = useStyles();
  const colors = useColors();
  const chips = [
    { key: 'amber', count: amber, dot: colors.khafi, label: tn('summary.amber', amber) },
    { key: 'unclear', count: unclear, dot: colors.unclear, label: t('summary.unclear', { count: unclear }) },
    { key: 'helped', count: helped, dot: colors.inkMuted, label: t('summary.helped', { count: helped }) },
    { key: 'fixed', count: fixed, dot: colors.accentSoft, label: t('summary.corrected', { count: fixed }) },
  ].filter((chip) => chip.count > 0);
  if (chips.length === 0) return null;
  return (
    <View style={styles.chips}>
      {chips.map((chip) => (
        <View key={chip.key} style={styles.chip}>
          <View style={[styles.chipDot, { backgroundColor: chip.dot }]} />
          <Text style={styles.chipText}>{chip.label}</Text>
        </View>
      ))}
    </View>
  );
}

const MAX_LISTED_WORDS = 12;
// The summary scrolls once it would take more than this share of the screen, so the pages stay in view above it
const SUMMARY_MAX_SHARE = 0.62;

// Every word marked red or amber (and every skipped one), in reading order, as the page writes it: tap one to open its
// sheet, with the word as it should sound and as the learner said it (the results redesign, step 4.6)
function WordsToLookAt({ surah, view, onOpenWord }: { surah: AppSurah; view: RecitationView; onOpenWord: (wordKey: string) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const indoPak = useSettings().mushafStyle === 'indopak';
  const marked = Object.entries(view.words).filter(([key, state]) => ayahOfKey(key) > 0 && markColourOf(state, colors) !== null).sort(([first], [second]) => compareWordKeys(first, second));
  if (marked.length === 0) return null;
  return (
    <View style={styles.lookAt}>
      <Text style={styles.lookAtTitle}>{t('summary.wordsToLookAt')}</Text>
      {marked.slice(0, MAX_LISTED_WORDS).map(([key, state]) => {
        const word = findWordOrUndefined(surah, key);
        return (
          <Pressable key={key} onPress={() => onOpenWord(key)} style={({ pressed }) => [styles.lookAtRow, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('summary.wordLabel', { ayah: ayahOfKey(key) })}>
            <View style={[styles.chipDot, { backgroundColor: markColourOf(state, colors) ?? colors.jali }]} />
            <Text style={styles.lookAtAyah}>{t('place.ayah', { ayah: ayahOfKey(key) })}</Text>
            <Text allowFontScaling={false} style={[styles.lookAtWord, { fontFamily: indoPak ? INDOPAK_FAMILY : UTHMANIC_FAMILY }]} numberOfLines={1}>{indoPak ? (word?.glyph ?? word?.textUthmani ?? '') : (word?.textUthmani ?? '')}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </Pressable>
        );
      })}
      {marked.length > MAX_LISTED_WORDS && <Text style={styles.summaryCounts}>{t('summary.moreWords', { count: marked.length - MAX_LISTED_WORDS })}</Text>}
    </View>
  );
}

// The colour of a word's mark on the page (red for a different, skipped or red word; amber), or null for none
function markColourOf(state: WordView, colors: ReturnType<typeof useColors>): string | null {
  if (state.mark === 'skipped' || state.mark === 'wrong' || state.verdict === 'red') return colors.jali;
  if (state.verdict === 'amber') return colors.khafi;
  return null;
}

// Reading order of two word keys ("2:5:3" before "2:10:1")
function compareWordKeys(first: string, second: string): number {
  const [, firstAyah = 0, firstWord = 0] = first.split(':').map(Number);
  const [, secondAyah = 0, secondWord = 0] = second.split(':').map(Number);
  return firstAyah - secondAyah || firstWord - secondWord;
}

// "Listen to yourself": plays the session back from memory, with play / pause, a bar to tap or drag to any moment (to
// find a slip quickly) and the time. Playing to the end returns to the start
function ListenToYourself({ replay }: { replay: Replay }) {
  const styles = useStyles();
  const colors = useColors();
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [barWidth, setBarWidth] = useState(1);
  const started = useRef<{ atMs: number; fromMs: number; owner: number } | null>(null);
  useEffect(() => {
    if (!playing) return;
    const ticker = setInterval(() => {
      const start = started.current;
      if (start === null) return;
      // Something else took over the audio (a word's replay, a sheet closing): stop here, keeping the place
      if (replay.owner() !== start.owner) {
        started.current = null;
        setPlaying(false);
        return;
      }
      const at = start.fromMs + (Date.now() - start.atMs);
      if (at < replay.lengthMs) {
        setPositionMs(at);
        return;
      }
      started.current = null;
      setPlaying(false);
      setPositionMs(0);
    }, PLAYER_TICK_MS);
    return () => clearInterval(ticker);
  }, [playing, replay.lengthMs]);
  useEffect(() => () => replay.stop(), []);
  if (replay.lengthMs <= 0) return null;
  const playFrom = (fromMs: number) => {
    if (replay.playFrom(fromMs) <= 0) return;
    started.current = { atMs: Date.now(), fromMs, owner: replay.owner() };
    setPositionMs(fromMs);
    setPlaying(true);
  };
  const pause = () => {
    replay.stop();
    started.current = null;
    setPlaying(false);
  };
  const pointAt = (x: number) => Math.min(1, Math.max(0, x / barWidth)) * replay.lengthMs;
  const share = positionMs / replay.lengthMs;
  return (
    <View style={styles.player}>
      <Pressable onPress={playing ? pause : () => playFrom(positionMs)} style={({ pressed }) => [styles.playButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t(playing ? 'replay.pause' : 'replay.listen')} hitSlop={8}>
        <Ionicons name={playing ? 'pause' : 'play'} size={20} color={colors.onAccent} />
      </Pressable>
      <View
        style={styles.seekArea}
        onLayout={(event) => setBarWidth(Math.max(1, event.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          if (playing) pause();
          setPositionMs(pointAt(event.nativeEvent.locationX));
        }}
        onResponderMove={(event) => setPositionMs(pointAt(event.nativeEvent.locationX))}
        onResponderRelease={(event) => playFrom(pointAt(event.nativeEvent.locationX))}
        accessibilityRole="adjustable"
        accessibilityLabel={t('replay.position')}
      >
        <View pointerEvents="none" style={styles.seekTrack}>
          <View style={[styles.seekFill, { width: `${Math.round(share * 100)}%` }]} />
        </View>
        <View pointerEvents="none" style={[styles.seekThumb, { left: Math.max(0, share * barWidth - SEEK_THUMB / 2) }]} />
      </View>
      <Text style={styles.playerTime}>{clockTime(positionMs)} / {clockTime(replay.lengthMs)}</Text>
    </View>
  );
}

type RecordingAction = 'save' | 'share';

// Save and Share of the learner's own recitation (UI_UX_SPEC §7, owner decision 2026-11-27): a copy is made only when
// they tap. Two equal buttons in one row under the player; Save puts the recording in the phone's Music › HifzAI folder
// and then reads "Saved", Share opens Android's share sheet. The file is made once and serves both. The audio in memory
// is still forgotten when they leave this screen
function RecordingActions({ replay }: { replay: Replay }) {
  const styles = useStyles();
  const colors = useColors();
  const [busy, setBusy] = useState<RecordingAction | null>(null);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (replay.lengthMs <= 0) return null;
  const run = async (action: RecordingAction) => {
    if (busy !== null) return;
    setBusy(action);
    setProblem(null);
    try {
      if (action === 'save') {
        await replay.save();
        setSaved(true);
      } else {
        await replay.share();
      }
    } catch (error) {
      console.warn(`Recording ${action} failed: ${String(error)}`);
      setProblem(t(action === 'save' ? 'replay.saveFailed' : 'replay.shareFailed'));
    } finally {
      setBusy(null);
    }
  };
  const saveLabel = t(busy === 'save' ? 'replay.saving' : saved ? 'replay.saved' : 'replay.save');
  return (
    <View style={styles.recordingBlock}>
      <View style={styles.recordingRow}>
        {replay.canSave && (
          <Pressable onPress={() => void run('save')} disabled={busy !== null || saved} style={({ pressed }) => [styles.recordingButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t(saved ? 'replay.savedLabel' : 'replay.saveLabel')}>
            {busy === 'save' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name={saved ? 'checkmark-circle' : 'download-outline'} size={18} color={colors.accent} />}
            <Text style={styles.listenText} numberOfLines={1}>{saveLabel}</Text>
          </Pressable>
        )}
        <Pressable onPress={() => void run('share')} disabled={busy !== null} style={({ pressed }) => [styles.recordingButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('replay.shareLabel')}>
          {busy === 'share' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="share-social-outline" size={18} color={colors.accent} />}
          <Text style={styles.listenText} numberOfLines={1}>{t(busy === 'share' ? 'replay.preparing' : 'replay.share')}</Text>
        </Pressable>
      </View>
      {saved && <Text style={styles.summaryCounts}>{t('replay.savedWhere')}</Text>}
      {problem !== null && <Text style={styles.summaryCounts}>{problem}</Text>}
    </View>
  );
}

// "1:05": a duration as minutes and seconds
function clockTime(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// Saves where to continue (Home's Continue card): after a finished session, the ayah after it or the next surah; after
// leaving part-way, the ayah being recited. A session with nothing recited changes nothing
function rememberPlace(surah: AppSurah, controller: RecitationController): void {
  const view = controller.getView();
  if (view.latestKey === null) return;
  if (view.phase === 'complete' && !view.endedEarly) {
    saveLastPlace(placeAfter(surah, controller.range.to));
    return;
  }
  const ayah = view.cursorKey === null ? controller.range.from : Math.max(ayahOfKey(view.cursorKey), controller.range.from);
  saveLastPlace({ surah: surah.number, ayah });
}

// Adds the session to the progress history on the phone (Stage 3 step 7), with its marks counted as the summary counts
// them. A session with nothing recited is not a session
function rememberSession(surah: AppSurah, controller: RecitationController, mushaf: MushafStyle): void {
  const view = controller.getView();
  const startedAt = controller.startedAtMs();
  if (view.latestKey === null || startedAt === null) return;
  recordSession({
    startedAt,
    // Only the time the microphone listened, so leaving the results open adds nothing to today's minutes
    endedAt: startedAt + controller.recitedTimeMs(),
    surah: surah.number,
    fromAyah: controller.range.from,
    toAyah: controller.range.to,
    wordsHidden: controller.isHidingWords(),
    strictness: controller.strictness,
    mushaf,
    words: view.words,
    addedAfter: view.addedAfter,
    endedEarly: view.phase !== 'complete' || view.endedEarly,
  });
  // Today now counts as practised, so today's reminder is skipped
  void scheduleReminders();
}

// The place after an ayah: the next ayah, or the next surah's first, or nothing after the last bundled surah
function placeAfter(surah: AppSurah, lastAyah: number): LastPlace | null {
  if (lastAyah < surah.ayahs.length) return { surah: surah.number, ayah: lastAyah + 1 };
  const next = surahInfo(surah.number + 1);
  return next === undefined ? null : { surah: next.number, ayah: 1 };
}

// The ayahs with a possible slip (a red, skipped or different word, or added words), in order
function ayahsWithSlips(view: RecitationView, wordsHidden: boolean): number[] {
  const ayahs = new Set<number>();
  for (const [key, state] of Object.entries(view.words)) {
    // From memory, a word that had to be shown needs practice too
    const slipped = state.mark === 'skipped' || state.mark === 'wrong' || state.verdict === 'red' || (wordsHidden && state.mark === 'hinted');
    if (slipped && ayahOfKey(key) > 0) ayahs.add(ayahOfKey(key));
  }
  for (const [key, count] of Object.entries(view.addedAfter)) {
    if (count > 0 && ayahOfKey(key) > 0) ayahs.add(ayahOfKey(key));
  }
  return [...ayahs].sort((first, second) => first - second);
}

// What the other strictness levels would have shown ("Strict would show 2 more possible slips."), or null when they agree
function otherLevelsLine(states: WordView[], strictness: Strictness): string | null {
  const count = (level: Strictness) => states.filter((state) => state.redAt.includes(level)).length;
  const current = count(strictness);
  const parts: string[] = [];
  const more = strictness === 'strict' ? 0 : count('strict') - current;
  const fewer = strictness === 'lenient' ? 0 : current - count('lenient');
  if (more > 0) parts.push(tn('summary.strictMore', more));
  if (fewer > 0) parts.push(t('summary.lenientFewer', { count: fewer }));
  return parts.length === 0 ? null : t('list.sentence', { text: parts.join(t('list.semicolon')) });
}


// The word that flashes on the page: a wrong try at the hidden word in the hifz gate, or a different word heard while
// reading along (count changes per event, so it flashes once each time)
function buzzOf(view: RecitationView): { key: string; count: number } | null {
  if (view.gateFail !== null) return { key: view.gateFail.wordKey, count: view.gateFail.count };
  return view.differentWord === null ? null : { key: view.differentWord.wordKey, count: view.differentWord.count };
}

// The page a word of the surah is on, in the Mushaf in use, or undefined (no word, or a Bismillah word)
function pageOfWord(surah: AppSurah, wordKey: string | null): number | undefined {
  return wordKey === null ? undefined : (findWordOrUndefined(surah, wordKey)?.page ?? undefined);
}

// A word of the surah itself by key (not its Bismillah), or undefined
function findWordOrUndefined(surah: AppSurah, wordKey: string): AppWord | undefined {
  const [, ayah, word] = wordKey.split(':').map(Number);
  if (ayah === undefined || ayah === 0) return undefined;
  return surah.ayahs[ayah - 1]?.words[(word ?? 1) - 1];
}

// A word of the surah (or of its Bismillah line) by key; undefined for the isti'adha (0:0:n), which no page draws
function findWord(surah: AppSurah, wordKey: string): AppWord | undefined {
  const [surahNumber, ayah, word] = wordKey.split(':').map(Number);
  if (surahNumber === 0) return undefined;
  if (ayah === 0) return bismillahWords()[(word ?? 1) - 1];
  return surah.ayahs[(ayah ?? 1) - 1]?.words[(word ?? 1) - 1];
}

// The isti'adha as the learner says it, for the stuck hint's first letter. The tracker follows it as the words
// 0:0:1–5; it is not Quran text and no page draws it
const ISTIADHA_WORDS = ['أعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];

// The plain text of the word the learner is stuck on: of the surah, its Bismillah, or the isti'adha. A pause after
// "aʿūdhu" once looked up word 5 of the four-word Bismillah and crashed (#12)
function stuckWordText(surah: AppSurah, wordKey: string): string | undefined {
  const [surahNumber, , word] = wordKey.split(':').map(Number);
  if (surahNumber === 0) return ISTIADHA_WORDS[(word ?? 1) - 1];
  return findWord(surah, wordKey)?.textMatch;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  scroll: { paddingBottom: 24 },
  pageSteps: { paddingHorizontal: 16 },
  preparing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, backgroundColor: colors.surface },
  preparingText: { fontSize: 15, color: colors.textSecondary, textAlign: 'center' },
  modelNote: { alignItems: 'center', gap: 2, paddingHorizontal: 16, paddingTop: 6 },
  modelNoteDetail: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  message: { margin: 24, fontSize: 16, color: colors.ink },
  titleBox: { alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '600', color: colors.ink },
  subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  disabled: { opacity: 0.3 },
  bottom: { alignItems: 'center', paddingTop: 2, paddingBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  pages: { flex: 1 },
  handle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 16, marginTop: 4, marginBottom: 2, borderRadius: 18, backgroundColor: colors.fill },
  handleText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' },
  // The mic's holder leaves room for its voice ring; the capsule hugs the button itself and lets the ring spill over
  capsuleMic: { margin: -16 },
  capsule: { flexDirection: 'row', alignItems: 'center', gap: 22, paddingVertical: 4, paddingLeft: 4, paddingRight: 6, borderRadius: 48, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, elevation: 8, shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  showControls: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: 24, backgroundColor: colors.fill },
  showControlsText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  pressedFloating: { opacity: 0.7 },
  rangeButton: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  rangeButtonText: { fontSize: 13, color: colors.accent, fontWeight: '600' },
  pressedTitle: { opacity: 0.6 },
  paceNote: { alignSelf: 'stretch', marginHorizontal: 16, marginBottom: 6, padding: 12, borderRadius: 14, backgroundColor: colors.fill, gap: 8 },
  paceText: { fontSize: 14, lineHeight: 20, color: colors.ink },
  paceButtons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  paceChoose: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.accent },
  paceChooseText: { color: colors.onAccent, fontSize: 14, fontWeight: '600' },
  hint: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.fill, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 6 },
  hintText: { fontSize: 14, color: colors.textSecondary },
  hintLetter: { fontFamily: UTHMANIC_FAMILY, fontSize: 24, color: colors.accent },
  error: { color: colors.jali, textAlign: 'center', paddingHorizontal: 16, paddingBottom: 6 },
  finishing: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.fill },
  finishingText: { flex: 1, fontSize: 14, color: colors.ink },
  finishNow: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.accent },
  finishNowText: { fontSize: 14, fontWeight: '600', color: colors.onAccent },
  openSettings: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.accent, marginBottom: 8 },
  openSettingsText: { color: colors.onAccent, fontSize: 15, fontWeight: '600' },
  stretch: { alignSelf: 'stretch' },
  paused: { alignSelf: 'stretch', paddingHorizontal: 20, paddingBottom: 6, gap: 6 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  playButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  seekArea: { flex: 1, height: 32, justifyContent: 'center' },
  seekTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  seekFill: { height: 6, backgroundColor: colors.accent },
  seekThumb: { position: 'absolute', width: SEEK_THUMB, height: SEEK_THUMB, borderRadius: SEEK_THUMB / 2, backgroundColor: colors.accent, top: 8 },
  playerTime: { fontSize: 13, color: colors.textSecondary, minWidth: 74, textAlign: 'right' },
  pausedTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  pausedButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  download: { flex: 1, justifyContent: 'center', padding: 28, gap: 12, backgroundColor: colors.surface },
  downloadTitle: { fontSize: 22, fontWeight: '700', color: colors.ink },
  downloadBody: { fontSize: 16, lineHeight: 23, color: colors.textSecondary },
  downloadButton: { flex: 0, alignSelf: 'stretch', marginTop: 8 },
  downloadScreen: { flex: 1, backgroundColor: colors.surface },
  slipNote: { backgroundColor: colors.fill, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, marginBottom: 6 },
  slipNoteText: { fontSize: 14, color: colors.ink, textAlign: 'center' },
  differentNote: { alignItems: 'center', borderWidth: 1.5, borderColor: colors.jali },
  luqmaNote: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  retryWords: { fontFamily: UTHMANIC_FAMILY, fontSize: 24, lineHeight: 44, color: colors.ink, textAlign: 'center', writingDirection: 'rtl' },
  practiseButton: { flex: 0, marginTop: 10 },
  coloursLink: { alignSelf: 'center', marginTop: 6 },
  coloursLinkText: { fontSize: 14, color: colors.accent, fontWeight: '600' },
  listenButton: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.fill, marginTop: 6 },
  listenText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  recordingBlock: { gap: 4, marginTop: 6 },
  recordingRow: { flexDirection: 'row', gap: 10 },
  recordingButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 18, backgroundColor: colors.fill },
  summary: { alignSelf: 'stretch', paddingHorizontal: 20, paddingTop: 6, gap: 4 },
  summaryScroll: { alignSelf: 'stretch', flexGrow: 0 },
  headline: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  headlineBadge: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  headlineCount: { fontSize: 20, fontWeight: '700', color: colors.onAccent },
  headlineText: { flex: 1, gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.fill },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { fontSize: 14, color: colors.ink },
  lookAt: { marginTop: 6, gap: 2 },
  lookAtTitle: { fontSize: 15, fontWeight: '700', color: colors.ink, marginBottom: 2 },
  lookAtRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  lookAtAyah: { fontSize: 14, color: colors.textSecondary, minWidth: 64 },
  lookAtWord: { flex: 1, fontSize: 24, lineHeight: 44, color: colors.ink, textAlign: 'right', writingDirection: 'rtl' },
  summaryTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  summaryResult: { fontSize: 15, color: colors.ink },
  summaryCounts: { fontSize: 13, color: colors.textSecondary },
  summaryButtons: { flexDirection: 'row', gap: 10, marginTop: 10 },
  primaryButton: { flex: 1, alignItems: 'center', paddingVertical: 13, borderRadius: 24, backgroundColor: colors.accent },
  primaryButtonText: { color: colors.onAccent, fontSize: 16, fontWeight: '600' },
  secondaryButton: { flex: 1, alignItems: 'center', paddingVertical: 13, borderRadius: 24, backgroundColor: colors.fill },
  secondaryButtonText: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.85 },
  summaryFooter: { fontSize: 12, color: colors.unclear, marginTop: 8, textAlign: 'center' },
}));
