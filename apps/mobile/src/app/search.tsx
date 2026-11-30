// Search (UI_UX_SPEC §3): one box for a surah name, "2:255", a page or juz, or Arabic words. Before typing it shows a
// few examples to tap; with nothing found it says what to try. A surah opens its recitation, a page or juz the reader,
// and an ayah offers Read (its page) and Recite (from that ayah to the end of its surah). Under the box, "Recite to find
// an ayah" listens to a few seconds of recitation and lists the ayahs it matches (PRODUCT_PLAN #3). Home's mic opens it
// listening at once (/search?voice=1)
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as Clipboard from 'expo-clipboard';
import { KeyboardSafe } from '../components/KeyboardSafe';
import { BackHandler, FlatList, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { AyahScript, ayahTextFor } from '../components/AyahScript';
import { EmptyState } from '../components/EmptyState';
import { MicButton } from '../components/MicButton';
import { SurahName } from '../components/SurahName';
import { hizbStarts, surahInfo, surahsOnPage } from '../data/quran';
import { search } from '../data/search';
import type { SearchResult } from '../data/search';
import { appSearchData } from '../data/search-data';
import { clearSearchHistory, forgetSearch, rememberSearch, useSearchHistory } from '../data/search-history';
import { pageOfAyahFor, surahLink } from '../data/edition';
import { indoPakSurahsOnPage } from '../data/indopak';
import { removeBookmark, useProgress } from '../progress/store';
import { prepareModel, useModelState } from '../recitation/model';
import { useSettings } from '../recitation/settings';
import type { MushafStyle } from '../recitation/settings';
import { VoiceSearch } from '../recitation/voice-search';
import { t, tn } from '../i18n';
import { makeStyles, useColors } from '../theme';


// The screen
export default function SearchScreen() {
  const styles = useStyles();
  const colors = useColors();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const mushafStyle = useSettings().mushafStyle;
  const results = useMemo(() => search(appSearchData(mushafStyle), deferred), [deferred, mushafStyle]);
  const fromMic = useLocalSearchParams<{ voice?: string }>().voice === '1';
  const [listening, setListening] = useState(fromMic);
  useRememberSearchOnLeave(query);
  return (
    <KeyboardSafe style={styles.screen}>
      <View style={styles.inputRow}>
        <Ionicons name="search" size={20} color={colors.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => rememberSearch(query)}
          autoFocus={!fromMic}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.inkUnread}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          cursorColor={colors.accent}
          style={styles.input}
          accessibilityLabel={t('search.label')}
        />
        {query !== '' && (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel={t('search.clear')}>
            <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>
      {listening ? (
        <VoicePanel onClose={() => setListening(false)} onBack={fromMic ? () => (router.canGoBack() ? router.back() : router.replace('/')) : () => setListening(false)} />
      ) : (
      <>
      <Pressable onPress={() => setListening(true)} style={({ pressed }) => [styles.reciteToFind, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.reciteToFind')}>
        <Ionicons name="mic-outline" size={18} color={colors.accent} />
        <Text style={styles.reciteToFindText}>{t('search.reciteToFind')}</Text>
      </Pressable>
      <FlatList
        data={results}
        keyExtractor={resultKey}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListHeaderComponent={results.length >= 50 && results[results.length - 1]?.kind === 'ayah' ? <Text style={styles.note}>{t('search.first50')}</Text> : undefined}
        ListEmptyComponent={deferred.trim() === '' ? <StartPanel onPick={setQuery} /> : <Text style={styles.empty}>{t('search.nothingFound', { query: deferred.trim() })}</Text>}
        renderItem={({ item }) => <ResultRow result={item} />}
      />
      </>
      )}
    </KeyboardSafe>
  );
}

// A search that led somewhere is kept in the recent searches: when the learner leaves Search for a result it found
function useRememberSearchOnLeave(query: string): void {
  const focused = useIsFocused();
  const latest = useRef(query);
  latest.current = query;
  useEffect(() => {
    if (!focused) rememberSearch(latest.current);
  }, [focused]);
}

// Before typing: the recent searches, the sessions recited lately, examples to tap, and every hizb. With no search,
// bookmark or recitation yet, one line says they will show here (G5), instead of three empty boxes
function StartPanel({ onPick }: { onPick: (query: string) => void }) {
  const styles = useStyles();
  const searches = useSearchHistory();
  const { bookmarks, sessions } = useProgress();
  const nothingYet = searches.length === 0 && bookmarks.length === 0 && sessions.length === 0;
  return (
    <View style={styles.start}>
      {nothingYet && <EmptyState small icon="time-outline" text={t('search.emptyStart')} />}
      <RecentSearches onPick={onPick} />
      <Bookmarks />
      <RecentlyRecited />
      <Examples onPick={onPick} />
      <HizbGrid />
    </View>
  );
}

// The recent searches, newest first: tap one to search it again, or remove it; Clear empties the list
function RecentSearches({ onPick }: { onPick: (query: string) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const searches = useSearchHistory();
  if (searches.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{t('search.recent')}</Text>
        <Pressable onPress={clearSearchHistory} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('search.clearHistoryLabel')}>
          <Text style={styles.sectionAction}>{t('search.clearHistory')}</Text>
        </Pressable>
      </View>
      {searches.map((entry) => (
        <View key={entry} style={styles.recentRow}>
          <Pressable onPress={() => onPick(entry)} style={({ pressed }) => [styles.recentTap, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name="time-outline" size={20} color={colors.textSecondary} />
            <Text style={styles.recentText} numberOfLines={1}>{entry}</Text>
          </Pressable>
          <Pressable onPress={() => forgetSearch(entry)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('search.removeRecent', { query: entry })}>
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

// The bookmarked ayahs, newest first (bookmarked from the reader): each opens its page in the Mushaf in use; the ✕
// removes it
function Bookmarks() {
  const styles = useStyles();
  const colors = useColors();
  const bookmarks = useProgress().bookmarks;
  const mushafStyle = useSettings().mushafStyle;
  if (bookmarks.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('search.bookmarksTitle')}</Text>
      {bookmarks.map((bookmark) => {
        const [surah = 1, ayah = 1] = bookmark.ayah.split(':').map(Number);
        const name = surahInfo(surah)?.nameSimple ?? '';
        return (
          <View key={bookmark.id} style={styles.recentRow}>
            <Pressable onPress={() => openAyahPage(bookmark.ayah, mushafStyle)} style={({ pressed }) => [styles.recentTap, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.ayahPlace', { surah: name, ayah })}>
              <Ionicons name="bookmark" size={20} color={colors.accent} />
              <Text style={styles.recentText} numberOfLines={1}>{t('search.ayahPlace', { surah: name, ayah })}</Text>
            </Pressable>
            <Pressable onPress={() => removeBookmark(bookmark.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('reader.unbookmarkLabel', { ayah: bookmark.ayah })}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

// The last few recitations (each surah and ayahs once), to open again in one tap
function RecentlyRecited() {
  const styles = useStyles();
  const colors = useColors();
  const sessions = useProgress().sessions;
  const recent = useMemo(() => recentRanges(sessions), [sessions]);
  if (recent.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('search.recitedTitle')}</Text>
      {recent.map((range) => (
        <RecitedRow key={`${range.surah}:${range.fromAyah}-${range.toAyah}`} range={range} />
      ))}
    </View>
  );
}

type RecitedRange = { surah: number; fromAyah: number; toAyah: number };

// One recent recitation: the surah and its ayahs; opens the same ayahs to recite again
function RecitedRow({ range }: { range: RecitedRange }) {
  const styles = useStyles();
  const colors = useColors();
  const info = surahInfo(range.surah);
  if (info === undefined) return null;
  const whole = range.fromAyah === 1 && range.toAyah === info.ayahCount;
  const ayahs = whole ? tn('place.ayahs', info.ayahCount) : t('place.ayahRange', { from: range.fromAyah, to: range.toAyah });
  const href = whole ? `/recite/${range.surah}` : `/recite/${range.surah}?from=${range.fromAyah}&to=${range.toAyah}`;
  return (
    <Pressable onPress={() => router.push(href)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.placeLabel', { title: info.nameSimple, detail: ayahs })}>
      <View style={styles.badge}>
        <Ionicons name="mic-outline" size={18} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{info.nameSimple}</Text>
        <Text style={styles.rowDetail}>{ayahs}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

const RECENT_RANGES = 4;

// The newest sessions' surahs and ayahs, each once, newest first
function recentRanges(sessions: ReturnType<typeof useProgress>['sessions']): RecitedRange[] {
  const seen = new Set<string>();
  const ranges: RecitedRange[] = [];
  for (let index = sessions.length - 1; index >= 0 && ranges.length < RECENT_RANGES; index--) {
    const session = sessions[index];
    const key = session === undefined ? '' : `${session.surah}:${session.fromAyah}-${session.toAyah}`;
    if (session === undefined || seen.has(key)) continue;
    seen.add(key);
    ranges.push({ surah: session.surah, fromAyah: session.fromAyah, toAyah: session.toAyah });
  }
  return ranges;
}

// The 60 hizb as numbered buttons: each opens the page its first ayah is on, in the Mushaf in use
function HizbGrid() {
  const styles = useStyles();
  const mushafStyle = useSettings().mushafStyle;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('search.hizbTitle')}</Text>
      <View style={styles.hizbGrid}>
        {hizbStarts().map((start, index) => (
          <Pressable key={start} onPress={() => openAyahPage(start, mushafStyle)} style={({ pressed }) => [styles.hizb, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.hizbLabel', { hizb: index + 1 })}>
            <Text style={styles.hizbText}>{index + 1}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// Opens the reader at the page an ayah ("2:75") is on, in the Mushaf in use, the ayah view starting at that ayah
function openAyahPage(ayahKey: string, mushafStyle: MushafStyle): void {
  const [surah = 1, ayah = 1] = ayahKey.split(':').map(Number);
  const row = appSearchData(mushafStyle).rows().find((candidate) => candidate[0] === surah && candidate[1] === ayah);
  router.push(`/read/${pageOfAyahFor(mushafStyle, surah, ayah, row?.[2] ?? 1)}?surah=${surah}&ayah=${ayah}`);
}

// "Recite to find an ayah": prepares the model if needed, listens, and lists the ayahs heard (best first) with Read and
// Recite from here, or says to recite a little longer
function VoicePanel({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const styles = useStyles();
  const model = useModelState();
  const voice = useMemo(() => new VoiceSearch(), []);
  const view = useSyncExternalStore(voice.subscribe, voice.getView);
  const mushafStyle = useSettings().mushafStyle;
  const focused = useIsFocused();
  useEffect(() => () => voice.dispose(), [voice]);
  // Covered by another screen (an ayah opened to recite), the search stops listening, so it never runs behind that
  // screen or stops its recitation (#17)
  useEffect(() => {
    if (!focused) voice.dispose();
  }, [focused, voice]);
  // Back closes the voice search and returns to typing, instead of leaving Search (opened from Home's mic, it goes back
  // Home: the learner never saw the typing box); only while Search is in front, so
  // Back on a screen opened from here still works
  const latestBack = useRef(onBack);
  latestBack.current = onBack;
  useEffect(() => {
    if (!focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latestBack.current();
      return true;
    });
    return () => subscription.remove();
  }, [focused]);
  useEffect(() => {
    if (model.status === 'idle') void prepareModel();
    if (focused && model.status === 'ready' && view.phase === 'idle') void voice.start();
  }, [model.status, voice, view.phase, focused]);
  const listening = view.phase === 'listening' || view.phase === 'starting';
  return (
    <View style={styles.voice}>
      <Text style={styles.voiceStatus}>{voiceStatus(model.status, view.phase, view.matches.length)}</Text>
      {view.error !== null && <Text style={styles.empty}>{view.error}</Text>}
      <View style={styles.voiceButtons}>
        <MicButton listening={listening} busy={view.phase === 'starting' || model.status !== 'ready'} levels={voice.levels} onPress={() => void (listening ? voice.stop() : voice.start())} />
      </View>
      <FlatList
        data={view.matches}
        keyExtractor={(match) => match.key}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <VoiceMatch matchKey={item.key} mushafStyle={mushafStyle} />}
        ListFooterComponent={
          <Pressable onPress={onClose} style={({ pressed }) => [styles.backToTyping, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.smallButtonText}>{t('search.byTyping')}</Text>
          </Pressable>
        }
      />
    </View>
  );
}

// What the voice search is doing, in a few words
function voiceStatus(modelStatus: string, phase: string, found: number): string {
  if (modelStatus === 'failed') return t('search.voiceModelFailed');
  if (modelStatus !== 'ready') return t('search.voicePreparing');
  if (phase === 'starting') return t('search.voiceStarting');
  if (phase === 'listening') return found > 0 ? t('search.voiceMatching') : t('search.voiceListening');
  if (phase === 'done' && found === 0) return t('search.voiceNotSure');
  if (phase === 'done') return t('search.voiceMatches');
  return '';
}

// One ayah the recitation matched, as an ayah result with its text and page
function VoiceMatch({ matchKey, mushafStyle }: { matchKey: string; mushafStyle: ReturnType<typeof useSettings>['mushafStyle'] }) {
  const [surah, ayah] = matchKey.split(':').map(Number) as [number, number];
  const row = appSearchData(mushafStyle).rows().find((candidate) => candidate[0] === surah && candidate[1] === ayah);
  if (row === undefined) return null;
  return <AyahResult surah={surah} ayah={ayah} page={pageOfAyahFor(mushafStyle, surah, ayah, row[2])} madaniPage={row[2]} text={row[3]} />;
}

// A stable key per result
function resultKey(result: SearchResult): string {
  if (result.kind === 'surah') return `s${result.surah.number}`;
  if (result.kind === 'ayah') return `a${result.surah}:${result.ayah}`;
  if (result.kind === 'page') return `p${result.page}`;
  return `j${result.juz.juz}`;
}

// Before typing: what can be searched, as examples to tap (names, numbers and Arabic stay as typed; "page 50" and
// "juz 30" in the app's language)
function Examples({ onPick }: { onPick: (query: string) => void }) {
  const styles = useStyles();
  const examples = ['Al-Mulk', 'Yaseen', '2:255', t('search.examplePage'), t('search.exampleJuz'), 'الحمد لله'];
  return (
    <View style={styles.examples}>
      <Text style={styles.examplesTitle}>{t('search.examplesTitle')}</Text>
      <View style={styles.chips}>
        {examples.map((example) => (
          <Pressable key={example} onPress={() => onPick(example)} style={({ pressed }) => [styles.chip, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.chipText}>{example}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// One result, drawn by its kind
function ResultRow({ result }: { result: SearchResult }) {
  const mushafStyle = useSettings().mushafStyle;
  if (result.kind === 'surah') return <SurahResult number={result.surah.number} page={result.page} />;
  if (result.kind === 'ayah') return <AyahResult surah={result.surah} ayah={result.ayah} page={result.page} madaniPage={result.madaniPage} text={result.text} />;
  if (result.kind === 'page') {
    const names = mushafStyle === 'indopak' ? indoPakSurahsOnPage(result.page).map((number) => surahInfo(number)?.nameSimple ?? '') : surahsOnPage(result.page).map((surah) => surah.nameSimple);
    return <PlaceResult title={t('place.page', { page: result.page })} detail={names.join(', ')} href={`/read/${result.page}`} icon="book-outline" />;
  }
  return <PlaceResult title={t('place.juz', { juz: result.juz.juz })} detail={t('place.pages', { first: result.firstPage, last: result.lastPage })} href={`/read/${result.firstPage}`} icon="albums-outline" />;
}

// A surah: its number, name and length, the page it starts on in the Mushaf in use, and its calligraphic name; opens
// its recitation
function SurahResult({ number, page }: { number: number; page: number }) {
  const styles = useStyles();
  const colors = useColors();
  const surah = surahInfo(number);
  const mushafStyle = useSettings().mushafStyle;
  if (surah === undefined) return null;
  return (
    <Pressable onPress={() => router.push(surahLink(mushafStyle, surah))} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityLabel={t('search.surahLabel', { number: surah.number, surah: surah.nameSimple })}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{surah.number}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{surah.nameSimple}</Text>
        <Text style={styles.rowDetail}>{t('place.ayahsAndPage', { ayahs: tn('place.ayahs', surah.ayahCount), page })}</Text>
      </View>
      <SurahName surah={surah.number} size={28} color={colors.ink} />
    </Pressable>
  );
}

// A page or juz: opens the reader there
function PlaceResult({ title, detail, href, icon }: { title: string; detail: string; href: string; icon: 'book-outline' | 'albums-outline' }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={() => router.push(href)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityLabel={t('search.placeLabel', { title, detail })}>
      <View style={styles.badge}>
        <Ionicons name={icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDetail} numberOfLines={1}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

type AyahResultProps = { surah: number; ayah: number; page: number; madaniPage: number; text: string };

// An ayah: where it is, with Copy and Share; its text as the Mushaf in use draws it (#72); and Read / Recite
function AyahResult({ surah, ayah, page, madaniPage, text }: AyahResultProps) {
  const styles = useStyles();
  const colors = useColors();
  const indoPak = useSettings().mushafStyle === 'indopak';
  const [copied, setCopied] = useState(false);
  const info = surahInfo(surah);
  if (info === undefined) return null;
  const message = () => `${ayahTextFor(indoPak, surah, ayah, text)}\n\n${info.nameSimple} ${surah}:${ayah}`;
  const copy = async () => {
    await Clipboard.setStringAsync(message());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <View style={styles.ayahRow}>
      <View style={styles.ayahHead}>
        <Text style={[styles.rowTitle, styles.ayahPlace]}>
          {t('search.ayahPlace', { surah: info.nameSimple, ayah })} <Text style={styles.rowDetail}>{t('search.onPage', { page })}</Text>
        </Text>
        <Pressable onPress={() => void copy()} hitSlop={8} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t(copied ? 'search.copied' : 'search.copyLabel', { surah: info.nameSimple, ayah })}>
          <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={colors.accent} />
        </Pressable>
        <Pressable onPress={() => void Share.share({ message: message() })} hitSlop={8} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.shareLabel', { surah: info.nameSimple, ayah })}>
          <Ionicons name="share-social-outline" size={18} color={colors.accent} />
        </Pressable>
      </View>
      <AyahScript surah={surah} ayah={ayah} madaniPage={madaniPage} uthmaniText={text} numberOfLines={4} />
      <View style={styles.ayahButtons}>
        <Pressable onPress={() => router.push(`/read/${page}?surah=${surah}&ayah=${ayah}`)} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.readLabel', { page })}>
          <Ionicons name="book-outline" size={16} color={colors.accent} />
          <Text style={styles.smallButtonText}>{t('search.read')}</Text>
        </Pressable>
        <Pressable onPress={() => router.push(ayah === 1 ? `/recite/${surah}` : `/recite/${surah}?from=${ayah}&to=${info.ayahCount}`)} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('search.reciteFromLabel', { surah: info.nameSimple, ayah })}>
          <Ionicons name="mic-outline" size={16} color={colors.accent} />
          <Text style={styles.smallButtonText}>{t('search.reciteFromHere')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 8, marginBottom: 4, paddingHorizontal: 14, height: 52, borderRadius: 14, backgroundColor: colors.fill },
  input: { flex: 1, fontSize: 17, color: colors.ink, padding: 0 },
  list: { paddingHorizontal: 16, paddingBottom: 40 },
  note: { fontSize: 13, color: colors.textSecondary, paddingVertical: 8 },
  empty: { fontSize: 15, lineHeight: 22, color: colors.textSecondary, paddingVertical: 24 },
  examples: { gap: 10 },
  examplesTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: colors.fill },
  chipText: { fontSize: 15, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  badgeText: { fontSize: 13, fontWeight: '600', color: colors.ink },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: colors.ink },
  rowDetail: { fontSize: 13, fontWeight: '400', color: colors.textSecondary },
  ayahRow: { gap: 8, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  ayahHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ayahPlace: { flex: 1 },
  iconButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  start: { paddingVertical: 12, gap: 22 },
  section: { gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  sectionAction: { fontSize: 14, fontWeight: '600', color: colors.accent },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recentTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  recentText: { flex: 1, fontSize: 16, color: colors.ink },
  hizbGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hizb: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  hizbText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  ayahButtons: { flexDirection: 'row', gap: 8 },
  smallButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.fill },
  smallButtonText: { fontSize: 14, fontWeight: '600', color: colors.accent },
  pressed: { opacity: 0.7 },
  reciteToFind: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginHorizontal: 16, marginTop: 6, marginBottom: 2, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: colors.fill },
  reciteToFindText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  voice: { flex: 1 },
  voiceStatus: { fontSize: 16, color: colors.textSecondary, textAlign: 'center', marginTop: 20, marginHorizontal: 24 },
  voiceButtons: { alignItems: 'center', marginVertical: 12 },
  backToTyping: { alignSelf: 'center', marginTop: 20, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, backgroundColor: colors.fill },
}));
