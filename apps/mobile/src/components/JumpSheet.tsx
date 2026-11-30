// Going somewhere in the reader (owner, 2026-11-29, after quran.com's picker): four tabs. Surah: every surah, with a
// search box. Verse: the surahs on the left and the chosen surah's ayah numbers on the right, each with its own search,
// as quran.com has them. Juz and Page: their numbers. Tapping one goes there and closes the sheet; Back closes it too.
// The recitation screen opens it on Verse, with From – To (a range of the surah) in place of Juz and Page. With the
// phone on its side it is a panel on the left over the page, as quran.com's (tapping the page beside it closes it)
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { Animated, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useDragToClose } from './BottomSheet';
import { SafeAreaView } from 'react-native-safe-area-context';
import { allJuzs, allSurahs, surahInfo } from '../data/quran';
import type { SurahInfo } from '../data/quran';
import type { AyahRange } from '../recitation/controller';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { KeyboardSafe } from './KeyboardSafe';
import { RangePicker } from './RangeSheet';

type JumpTab = 'surah' | 'verse' | 'juz' | 'page' | 'range';

const LABELS: Record<JumpTab, PlainKey> = { surah: 'jump.surah', verse: 'jump.verse', juz: 'jump.juz', page: 'jump.page', range: 'jump.range' };
const READER_TABS: JumpTab[] = ['surah', 'verse', 'juz', 'page'];
const RECITE_TABS: JumpTab[] = ['surah', 'verse', 'range'];

const ROW_HEIGHT = 52;

// The reader passes its page and the Juz and Page choices; the recitation screen passes its range instead
type JumpSheetProps = {
  surah: number;
  onAyah: (surah: number, ayah: number) => void;
  onClose: () => void;
  pages?: { page: number; pageCount: number; onJuz: (juz: number) => void; onPage: (page: number) => void };
  range?: { ayahCount: number; current: AyahRange; onStart: (range: AyahRange) => void };
};

// The sheet: the tabs and ✕, then the chosen tab's list
export function JumpSheet({ surah, onAyah, onClose, pages, range }: JumpSheetProps) {
  const styles = useStyles();
  const colors = useColors();
  const tabs = range === undefined ? READER_TABS : RECITE_TABS;
  const [tab, setTab] = useState<JumpTab>(range === undefined ? 'surah' : 'verse');
  const { width, height } = useWindowDimensions();
  const sideways = width > height;
  // Dragging the tabs row down closes the picker, as a swipe down closes every sheet (owner, 2026-11-30)
  const drag = useDragToClose(onClose);
  return (
    <Modal visible transparent={sideways} animationType={sideways ? 'fade' : 'slide'} onRequestClose={onClose}>
      <View style={sideways ? styles.sideHost : styles.fill}>
      <Animated.View style={[sideways ? styles.sideColumn : styles.fill, { transform: [{ translateY: drag.offset }] }]}>
      <SafeAreaView style={[styles.screen, sideways && { width: Math.min(460, Math.round(width * 0.45)) }]} edges={sideways ? ['top', 'bottom', 'left'] : undefined}>
        <View style={styles.tabsRow} {...drag.handlers}>
          <View style={styles.tabs}>
            {tabs.map((entry) => (
              <Pressable key={entry} onPress={() => setTab(entry)} style={[styles.tab, tab === entry && styles.tabChosen]} accessibilityRole="tab" accessibilityState={{ selected: tab === entry }}>
                <Text style={[styles.tabText, tab === entry && styles.tabTextChosen]} numberOfLines={1}>{t(LABELS[entry])}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onClose} hitSlop={8} style={styles.close} accessibilityRole="button" accessibilityLabel={t('common.close')}>
            <Ionicons name="close" size={24} color={colors.ink} />
          </Pressable>
        </View>
        <KeyboardSafe>
        {tab === 'surah' && <SurahList current={surah} onChoose={(number) => onAyah(number, 1)} />}
        {tab === 'verse' && <VersePicker firstSurah={surah} onChoose={onAyah} />}
        {tab === 'juz' && pages !== undefined && <JuzList onChoose={pages.onJuz} />}
        {tab === 'page' && pages !== undefined && <PageList current={pages.page} count={pages.pageCount} onChoose={pages.onPage} />}
        {tab === 'range' && range !== undefined && (
          <View style={styles.column}>
            <RangePicker ayahCount={range.ayahCount} range={range.current} onStart={range.onStart} />
          </View>
        )}
        </KeyboardSafe>
      </SafeAreaView>
      </Animated.View>
      {sideways && <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />}
      </View>
    </Modal>
  );
}

// The surahs that match what was typed (its number, its name in English letters, or in Arabic), with a search box
function SurahList({ current, onChoose, compact = false }: { current: number; onChoose: (surah: number) => void; compact?: boolean }) {
  const styles = useStyles();
  const [search, setSearch] = useState('');
  const surahs = useMemo(() => allSurahs().filter((info) => surahMatches(info, search)), [search]);
  const startIndex = search === '' ? Math.max(0, current - 1) : 0;
  return (
    <View style={styles.column}>
      <TextInput value={search} onChangeText={setSearch} placeholder={t('jump.searchSurah')} style={styles.search} autoCorrect={false} accessibilityLabel={t('jump.searchSurah')} />
      <FlatList
        data={surahs}
        keyExtractor={(info) => String(info.number)}
        getItemLayout={(_data, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        initialScrollIndex={Math.min(startIndex, Math.max(0, surahs.length - 1))}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <SurahRow info={item} chosen={item.number === current} compact={compact} onPress={() => onChoose(item.number)} />}
      />
    </View>
  );
}

// True when a surah matches the search: its number, or its name with the hyphens and quote marks left out
function surahMatches(info: SurahInfo, search: string): boolean {
  const wanted = search.trim();
  if (wanted === '') return true;
  if (/^\d+$/.test(wanted)) return String(info.number).startsWith(wanted);
  return simplified(info.nameSimple).includes(simplified(wanted)) || info.nameArabic.includes(wanted);
}

// A name in plain lower-case letters ("Al-Ma'un" → "almaun")
function simplified(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// One surah: its number, its name, and (when there is room) its name in Arabic
function SurahRow({ info, chosen, compact, onPress }: { info: SurahInfo; chosen: boolean; compact: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, chosen && styles.rowChosen, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.rowNumber}>{info.number}</Text>
      <Text style={styles.rowName} numberOfLines={1}>{info.nameSimple}</Text>
      {!compact && <Text style={styles.rowArabic}>{info.nameArabic}</Text>}
    </Pressable>
  );
}

// Verse: the surahs on the left; the chosen surah's ayah numbers on the right, with a box to type the number
function VersePicker({ firstSurah, onChoose }: { firstSurah: number; onChoose: (surah: number, ayah: number) => void }) {
  const styles = useStyles();
  const [surah, setSurah] = useState(firstSurah);
  const [typed, setTyped] = useState('');
  const ayahCount = surahInfo(surah)?.ayahCount ?? 0;
  const ayahs = Array.from({ length: ayahCount }, (_unused, index) => index + 1).filter((ayah) => String(ayah).startsWith(typed.trim()));
  const chooseSurah = (number: number) => {
    setSurah(number);
    setTyped('');
  };
  return (
    <View style={styles.verseColumns}>
      <View style={styles.verseSurahs}>
        <SurahList current={surah} onChoose={chooseSurah} compact />
      </View>
      <View style={styles.verseAyahs}>
        <TextInput value={typed} onChangeText={setTyped} placeholder={t('jump.ayah')} keyboardType="number-pad" style={styles.search} accessibilityLabel={t('jump.ayah')} />
        <FlatList
          key={surah}
          data={ayahs}
          keyExtractor={(ayah) => String(ayah)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <NumberRow label={String(item)} onPress={() => onChoose(surah, item)} />}
        />
      </View>
    </View>
  );
}

// The 30 juz, each with its traditional name
function JuzList({ onChoose }: { onChoose: (juz: number) => void }) {
  const styles = useStyles();
  return (
    <FlatList
      style={styles.column}
      data={allJuzs()}
      keyExtractor={(info) => String(info.juz)}
      renderItem={({ item }) => (
        <Pressable onPress={() => onChoose(item.juz)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.rowName}>{t('place.juz', { juz: item.juz })}</Text>
          {item.name !== '' && <Text style={styles.rowArabic}>{item.name}</Text>}
        </Pressable>
      )}
    />
  );
}

// Every page, the page in view first in sight, with a box to type the number
function PageList({ current, count, onChoose }: { current: number; count: number; onChoose: (page: number) => void }) {
  const styles = useStyles();
  const [typed, setTyped] = useState('');
  const pages = Array.from({ length: count }, (_unused, index) => index + 1).filter((page) => String(page).startsWith(typed.trim()));
  return (
    <View style={styles.column}>
      <TextInput value={typed} onChangeText={setTyped} placeholder={t('jump.pageNumber')} keyboardType="number-pad" style={styles.search} accessibilityLabel={t('jump.pageNumber')} />
      <FlatList
        data={pages}
        keyExtractor={(page) => String(page)}
        getItemLayout={(_data, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        initialScrollIndex={typed === '' ? Math.max(0, current - 1) : 0}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <NumberRow label={t('place.page', { page: item })} chosen={item === current} onPress={() => onChoose(item)} />}
      />
    </View>
  );
}

// One number to tap (an ayah or a page)
function NumberRow({ label, chosen = false, onPress }: { label: string; chosen?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, chosen && styles.rowChosen, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.rowName}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  sideColumn: { flexGrow: 0 },
  sideHost: { flex: 1, flexDirection: 'row' },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  tabsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  tabs: { flex: 1, flexDirection: 'row', padding: 4, borderRadius: 22, backgroundColor: colors.fill },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 18 },
  tabChosen: { backgroundColor: colors.surface, elevation: 2 },
  tabText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  tabTextChosen: { color: colors.ink },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  column: { flex: 1, paddingHorizontal: 16 },
  search: { fontSize: 16, color: colors.ink, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, borderRadius: 14, backgroundColor: colors.fill },
  verseColumns: { flex: 1, flexDirection: 'row' },
  verseSurahs: { flex: 3 },
  verseAyahs: { flex: 2, paddingRight: 16 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 12 },
  rowChosen: { backgroundColor: colors.accentSoft },
  rowNumber: { width: 30, fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  rowName: { flex: 1, fontSize: 17, color: colors.ink },
  rowArabic: { fontSize: 18, color: colors.textSecondary },
  pressed: { opacity: 0.7 },
}));
