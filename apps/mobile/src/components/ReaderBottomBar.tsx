// The reader's controls (owner, 2026-11-29: the controls must be the same everywhere): the Dock every Quran screen has.
// On a page with more than one surah (page 604: Al-Ikhlas, Al-Falaq, An-Nas), a chip for each first, so the learner
// picks which one; then where the mic starts, and the three buttons: Hide words, the mic (recite from there to the end
// of that surah) and Listen (the qari from there). In the ayah view Hide words covers the ayahs in place, and the mic
// then recites from memory; on the Mushaf page it opens the recitation with the words hidden. With the phone on its
// side it is one slim row: the chips, then the Dock's three buttons, without the line of words
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { surahInfo } from '../data/quran';
import type { PageLine } from '../data/quran';
import { t } from '../i18n';
import { makeStyles } from '../theme';
import { Dock, DockButton, DockRound, DockStatus } from './Dock';

// Where each surah on a page starts on it, in reading order
export type PageStart = { surah: number; ayah: number };

// The first ayah of each surah with words on the page, in reading order
export function pageStarts(lines: PageLine[]): PageStart[] {
  const starts: PageStart[] = [];
  for (const line of lines) {
    if (line.kind !== 'words') continue;
    for (const token of line.tokens) {
      if (token.kind !== 'word' || starts.some((start) => start.surah === token.surah)) continue;
      starts.push({ surah: token.surah, ayah: Number(token.key.split(':')[1] ?? 1) });
    }
  }
  return starts;
}

type ReaderBottomBarProps = {
  starts: PageStart[];
  // The ayah view's own Hide words (it covers the ayahs in place); without it Hide words opens a recitation
  wordsHidden?: boolean;
  onToggleWords?: () => void;
  slim?: boolean;
  // The surah opened (from Home or Search): its chip is the one chosen while its page is in view
  preferSurah?: number;
};

type OpenAs = 'recite' | 'hidden' | 'listen';

// The bar: the surah chips when there are several, then the Dock
export function ReaderBottomBar({ starts, wordsHidden = false, onToggleWords, slim = false, preferSurah }: ReaderBottomBarProps) {
  const styles = useStyles();
  const preferred = Math.max(0, starts.findIndex((start) => start.surah === preferSurah));
  const [chosen, setChosen] = useState(preferred);
  useEffect(() => setChosen(preferred), [starts.map((start) => start.surah).join(','), preferred]);
  const start = starts[chosen] ?? starts[0];
  const info = start === undefined ? undefined : surahInfo(start.surah);
  const open = (how: OpenAs) => {
    if (start === undefined || info === undefined) return;
    router.push(reciteLink(start, info.ayahCount, how, wordsHidden));
  };
  const status = start === undefined || info === undefined ? '' : micStatus(info.nameSimple, start.ayah, wordsHidden);
  return (
    <View style={[styles.bar, slim && styles.barSlim]}>
      {starts.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={slim && styles.chipsSlim} contentContainerStyle={styles.chips}>
          {starts.map((entry, index) => (
            <Pressable key={entry.surah} onPress={() => setChosen(index)} style={[styles.chip, index === chosen && styles.chipChosen]} accessibilityRole="radio" accessibilityState={{ selected: index === chosen }}>
              <Text style={styles.chipText}>{surahInfo(entry.surah)?.nameSimple ?? entry.surah}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={slim && styles.dockSlim}>
        {!slim && status !== '' && <DockStatus text={status} />}
        <Dock
          slim={slim}
          left={<DockButton icon={wordsHidden ? 'eye-outline' : 'eye-off-outline'} label={t(wordsHidden ? 'bar.showWords' : 'bar.hideWords')} onPress={onToggleWords ?? (() => open('hidden'))} disabled={start === undefined} />}
          middle={<DockRound icon="mic" onPress={() => open('recite')} accessibilityLabel={status === '' ? t('reader.reciteFromHere') : status} />}
          right={<DockButton icon="play-outline" label={t('bar.listen')} accessibilityLabel={info === undefined ? t('reader.listen') : t('reader.listenTo', { surah: info.nameSimple })} onPress={() => open('listen')} disabled={start === undefined} />}
        />
      </View>
    </View>
  );
}

// What the mic does: recite the surah (or from an ayah of it), from memory while the words are hidden
function micStatus(surah: string, ayah: number, wordsHidden: boolean): string {
  if (ayah === 1) return t(wordsHidden ? 'reader.micSurahMemory' : 'reader.micSurah', { surah });
  return t(wordsHidden ? 'reader.micFromMemory' : 'reader.micFrom', { surah, ayah });
}

// The recitation from a start to the end of its surah: read along, from memory (the words hidden), or listening. The
// mic starts the microphone at once (one tap); Hide words on the Mushaf page only opens the recitation with the words hidden
function reciteLink(start: PageStart, ayahCount: number, how: OpenAs, wordsHidden: boolean): string {
  const query: string[] = [];
  if (start.ayah !== 1) query.push(`from=${start.ayah}`, `to=${ayahCount}`);
  if (how === 'listen') query.push('listen=1');
  if (how === 'hidden' || (how === 'recite' && wordsHidden)) query.push('hidden=1');
  if (how === 'recite') query.push('start=1');
  return query.length === 0 ? `/recite/${start.surah}` : `/recite/${start.surah}?${query.join('&')}`;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  bar: { gap: 6 },
  barSlim: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  chipsSlim: { flexGrow: 0, flexShrink: 1 },
  dockSlim: { flex: 1 },
  chips: { gap: 8, paddingHorizontal: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.fill },
  chipChosen: { backgroundColor: colors.accentSoft },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.ink },
}));
