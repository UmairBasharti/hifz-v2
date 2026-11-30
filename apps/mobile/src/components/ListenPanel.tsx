// The player under the Mushaf, redesigned again 2026-11-29 (owner: the first redesign was not good for children and
// older people, and its controls did not match the rest of the app). Three labelled chips on top: the qari (tap to
// change), Settings (repeat, pause, speed, download, in ListenSettingsSheet) and Close. Then a thick seek bar with the
// time on each side, where the qari is in a few words ("Ayah 13", "Your turn: say it"), and the Dock every Quran screen
// has: Previous ayah, a big Play / Pause, Next ayah, each side button with its name. The sheets are drawn by the
// screen, over the whole page
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { clockOf, RECITERS } from '../recitation/listen';
import type { ListenController, ListenView, Reciter } from '../recitation/listen';
import type { ReciterStyle } from '../recitation/listen-options';
import { useSavedSurah } from '../recitation/qari-audio';
import { useSettings } from '../recitation/settings';
import { ayahNumberLabel } from '../data/edition';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { BottomSheet } from './BottomSheet';
import { Dock, DockButton, DockRound, DockStatus } from './Dock';
import type { IconName } from './Dock';

const THUMB = 22;

// slim: the phone is on its side, so the chips and the three buttons share one row under the seek bar
// onClose: what Close does instead of only closing the player (Listen opened from the reader goes back to it)
type ListenPanelProps = { listen: ListenController; view: ListenView; onChooseReciter: () => void; onOpenSettings: () => void; onClose?: () => void; slim?: boolean };

// The player bar
export function ListenPanel({ listen, view, onChooseReciter, onOpenSettings, onClose, slim = false }: ListenPanelProps) {
  const styles = useStyles();
  const colors = useColors();
  const number = ayahNumberLabel(useSettings().mushafStyle, listen.surah, view.ayah);
  const ayahWords = number === null ? t('reader.bismillahLabel') : t('place.ayah', { ayah: number });
  const where = view.waiting ? t('listen.yourTurn') : view.repeats > 1 ? t('listen.passOf', { place: ayahWords, pass: view.pass, repeats: view.repeats }) : ayahWords;
  const qari = <Chip icon="person-circle-outline" label={view.reciter.name} accessibilityLabel={t('listen.qariLabel', { name: view.reciter.name })} onPress={onChooseReciter} grow={!slim} />;
  const settings = <Chip icon="options-outline" label={t('listen.settingsShort')} accessibilityLabel={t('listen.settingsTitle')} onPress={onOpenSettings} />;
  const close = <Chip icon="close" label={t('common.close')} accessibilityLabel={t('listen.closeLabel')} onPress={onClose ?? (() => listen.close())} />;
  const buttons = (
    <Dock
      slim={slim}
      left={<DockButton icon="play-skip-back" label={t('listen.previous')} accessibilityLabel={t('listen.previousAyah')} onPress={() => listen.previousAyah()} />}
      middle={<PlayButton playing={view.playing} loading={view.loading} onPress={() => (view.playing ? listen.pause() : listen.play())} />}
      right={<DockButton icon="play-skip-forward" label={t('listen.next')} accessibilityLabel={t('listen.nextAyah')} onPress={() => listen.nextAyah()} />}
    />
  );
  return (
    <View style={styles.panel}>
      {!slim && (
        <View style={styles.chips}>
          {qari}
          {settings}
          {close}
        </View>
      )}
      <SeekBar positionMs={view.positionMs} lengthMs={view.lengthMs} onSeek={(ms) => listen.seek(ms)} />
      <View style={styles.times}>
        <Text style={styles.time}>{clockOf(view.positionMs)}</Text>
        <DockStatus text={where} strong={view.waiting} />
        <Text style={styles.time}>{clockOf(view.lengthMs)}</Text>
      </View>
      {view.error !== null && (
        <View style={styles.errorRow}>
          <Ionicons name={view.error === t('listen.loadFailed') ? 'cloud-offline-outline' : 'alert-circle-outline'} size={20} color={colors.jali} />
          <Text style={styles.error}>{view.error}</Text>
        </View>
      )}
      {slim ? (
        <View style={styles.slimRow}>
          {qari}
          {buttons}
          <View style={styles.slimEnd}>
            {settings}
            {close}
          </View>
        </View>
      ) : (
        buttons
      )}
    </View>
  );
}

// The big round Play / Pause (also floats over the page while the controls are down)
export function PlayButton({ playing, loading, onPress }: { playing: boolean; loading: boolean; onPress: () => void }) {
  return <DockRound icon={playing ? 'pause' : 'play'} busy={loading && playing} onPress={onPress} accessibilityLabel={t(playing ? 'listen.pause' : 'listen.play')} />;
}

// One chip above the seek bar: an icon and its name (the qari's chip takes the room left, so his whole name fits)
function Chip({ icon, label, accessibilityLabel, onPress, grow = false }: { icon: IconName; label: string; accessibilityLabel: string; onPress: () => void; grow?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.chip, grow && styles.chipGrow, pressed && styles.chipPressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Ionicons name={icon} size={20} color={colors.accent} />
      <Text style={styles.chipText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// The qaris in groups by how they recite (steady, slow and melodic, made for learning), each with his description, a
// tick on the one chosen, and "On this phone" when his recitation of this surah is saved. The choice is remembered
const STYLE_ORDER: { style: ReciterStyle; title: PlainKey }[] = [
  { style: 'murattal', title: 'listen.styleMurattal' },
  { style: 'learning', title: 'listen.styleLearning' },
  { style: 'mujawwad', title: 'listen.styleMujawwad' },
];

export function ReciterSheet({ current, surah, onChoose, onClose }: { current: Reciter; surah: number; onChoose: (reciter: Reciter) => void; onClose: () => void }) {
  const styles = useStyles();
  return (
    <BottomSheet label={t('sheet.qaris')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('listen.chooseQari')}</Text>
      {STYLE_ORDER.map((group) => (
        <View key={group.style}>
          <Text style={styles.group}>{t(group.title)}</Text>
          {RECITERS.filter((reciter) => reciter.style === group.style).map((reciter) => (
            <ReciterRow key={reciter.id} reciter={reciter} chosen={reciter.id === current.id} surah={surah} onChoose={onChoose} />
          ))}
        </View>
      ))}
      <Text style={styles.sheetNote}>{t('listen.remembered')}</Text>
    </BottomSheet>
  );
}

// One qari in the list
function ReciterRow({ reciter, chosen, surah, onChoose }: { reciter: Reciter; chosen: boolean; surah: number; onChoose: (reciter: Reciter) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const saved = useSavedSurah(reciter.id, surah).state === 'saved';
  return (
    <Pressable onPress={() => onChoose(reciter)} style={({ pressed }) => [styles.sheetRow, chosen && { borderColor: colors.accent }, pressed && styles.pressed]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <View style={[styles.reciterIcon, { backgroundColor: colors.accentSoft }]}>
        <Ionicons name="person" size={16} color={colors.accent} />
      </View>
      <View style={styles.sheetNames}>
        <Text style={styles.sheetName}>{reciter.name}</Text>
        <Text style={styles.sheetDetail}>{t(reciter.detail)}</Text>
        {saved && <Text style={[styles.sheetSaved, { color: colors.accent }]}>{t('listen.downloaded')}</Text>}
      </View>
      <Ionicons name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={chosen ? colors.accent : colors.border} />
    </Pressable>
  );
}

// The seek bar: the part listened to filled in, a round thumb; tap or drag anywhere on it to move there
function SeekBar({ positionMs, lengthMs, onSeek }: { positionMs: number; lengthMs: number; onSeek: (ms: number) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [width, setWidth] = useState(1);
  const share = lengthMs > 0 ? Math.min(1, positionMs / lengthMs) : 0;
  const seekAt = (event: GestureResponderEvent) => onSeek((Math.max(0, Math.min(width, event.nativeEvent.locationX)) / width) * lengthMs);
  return (
    <View
      style={styles.seekArea}
      onLayout={(event: LayoutChangeEvent) => setWidth(Math.max(1, event.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={seekAt}
      onResponderMove={seekAt}
      accessibilityRole="adjustable"
      accessibilityLabel={t('listen.position')}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.border }]}>
        <View style={[styles.filled, { width: `${share * 100}%`, backgroundColor: colors.accent }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: share * width - THUMB / 2, backgroundColor: colors.accent }]} />
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  panel: { alignSelf: 'stretch', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 4 },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 40, paddingHorizontal: 11, borderRadius: 20, backgroundColor: colors.fill },
  chipGrow: { flex: 1 },
  slimRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  slimEnd: { flexDirection: 'row', gap: 8 },
  chipPressed: { backgroundColor: colors.accentSoft },
  chipText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.ink },
  seekArea: { height: 36, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  filled: { height: 8 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, top: 7, borderWidth: 3, borderColor: colors.surface, elevation: 2 },
  times: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: -2, marginBottom: 6 },
  time: { fontSize: 13, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 4, paddingHorizontal: 8 },
  error: { flexShrink: 1, fontSize: 14, color: colors.jali },
  reciterIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 4 },
  group: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: 12, marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 10, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border },
  // The names take the row's width, so every tick lines up on the right
  sheetNames: { flex: 1, gap: 1 },
  sheetName: { fontSize: 17, fontWeight: '600', color: colors.ink },
  sheetDetail: { fontSize: 13, color: colors.textSecondary },
  sheetSaved: { fontSize: 12, fontWeight: '600' },
  sheetNote: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  pressed: { opacity: 0.7 },
}));
