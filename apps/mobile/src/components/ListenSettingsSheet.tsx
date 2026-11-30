// The player's settings (the ⚙ on the player bar, redesigned 2026-11-29 after quran.com's and Tarteel's players: the
// bar stays small and everything else lives here): the qari (tap to change), Repeat (Off, 2, 3, 5 or 10 times, all the
// ayahs together or each ayah in turn), Speed, and this surah's recitation by this qari on the phone (Download, its
// progress, or Delete)
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { PAUSES, REPEATS, SPEEDS } from '../recitation/listen';
import type { ListenController, ListenPause, ListenView } from '../recitation/listen';
import type { PlainKey } from '../i18n';
import { deleteSavedSurah, downloadSurah, useSavedSurah } from '../recitation/qari-audio';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { BottomSheet } from './BottomSheet';

type ListenSettingsProps = { listen: ListenController; view: ListenView; onChooseReciter: () => void; onClose: () => void };

// The sheet
export function ListenSettingsSheet({ listen, view, onChooseReciter, onClose }: ListenSettingsProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <BottomSheet label={t('listen.settingsLabel')} onClose={onClose}>
      <Text style={styles.title}>{t('listen.settingsTitle')}</Text>
      <Pressable onPress={onChooseReciter} style={({ pressed }) => [styles.qari, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('listen.qariLabel', { name: view.reciter.name })}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={20} color={colors.accent} />
        </View>
        <View style={styles.qariText}>
          <Text style={styles.qariName}>{view.reciter.name}</Text>
          <Text style={styles.qariDetail}>{t(view.reciter.detail)}</Text>
        </View>
        <Text style={styles.change}>{t('listen.change')}</Text>
      </Pressable>

      <Text style={styles.label}>{t('listen.repeat')}</Text>
      <View style={styles.chips}>
        {REPEATS.map((repeats) => (
          <Chip key={repeats} label={repeats === 1 ? t('listen.repeatOff') : t('listen.times', { count: repeats })} chosen={repeats === view.repeats} onPress={() => listen.chooseRepeats(repeats)} />
        ))}
      </View>
      {view.repeats > 1 && (
        <View style={styles.chips}>
          <Chip label={t('listen.repeatAll')} chosen={!view.repeatEach} onPress={() => listen.chooseRepeatEach(false)} />
          <Chip label={t('listen.repeatEach')} chosen={view.repeatEach} onPress={() => listen.chooseRepeatEach(true)} />
        </View>
      )}

      <Text style={styles.label}>{t('listen.pauseTitle')}</Text>
      <View style={styles.chips}>
        {PAUSES.map((pause) => (
          <Chip key={pause} label={t(PAUSE_LABELS[pause])} chosen={pause === view.pause} onPress={() => listen.choosePause(pause)} />
        ))}
      </View>

      <Text style={styles.label}>{t('listen.speed')}</Text>
      <View style={styles.chips}>
        {SPEEDS.map((speed) => (
          <Chip key={speed} label={t('listen.times', { count: speed })} chosen={speed === view.speed} onPress={() => listen.chooseSpeed(speed)} />
        ))}
      </View>

      <Text style={styles.label}>{t('listen.offline')}</Text>
      <OfflineRow reciterId={view.reciter.id} wholeSurah={view.reciter.wholeSurah === true} surah={listen.surah} />
    </BottomSheet>
  );
}

// The words on the pause choices
const PAUSE_LABELS: Record<ListenPause, PlainKey> = { off: 'listen.pauseOff', short: 'listen.pauseShort', repeat: 'listen.pauseRepeat' };

// This surah by this qari on the phone: Download (a download cut short carries on), how far it has got, or a tick with
// Delete
function OfflineRow({ reciterId, wholeSurah, surah }: { reciterId: number; wholeSurah: boolean; surah: number }) {
  const styles = useStyles();
  const colors = useColors();
  const saved = useSavedSurah(reciterId, surah);
  if (saved.state === 'saved') {
    return (
      <View style={styles.offline}>
        <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
        <Text style={[styles.offlineText, styles.rowText]}>{t('listen.downloaded')}</Text>
        <Pressable onPress={() => deleteSavedSurah(reciterId, surah)} style={({ pressed }) => [styles.delete, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('listen.deleteDownload')}>
          <Text style={styles.deleteText}>{t('common.delete')}</Text>
        </Pressable>
      </View>
    );
  }
  if (saved.state === 'downloading') {
    return (
      <View style={styles.offline}>
        <ActivityIndicator size="small" color={colors.accent} />
        <Text style={styles.offlineText}>{saved.total > 1 ? t('listen.downloading', { done: saved.done, total: saved.total }) : t('listen.downloadingOne')}</Text>
      </View>
    );
  }
  const failed = saved.state === 'failed';
  return (
    <Pressable onPress={() => void downloadSurah({ id: reciterId, wholeSurah }, surah)} style={({ pressed }) => [styles.offline, styles.offlineButton, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={failed ? 'refresh' : 'cloud-download-outline'} size={22} color={colors.accent} />
      <Text style={styles.offlineText}>{t(failed ? 'listen.downloadFailed' : 'listen.download')}</Text>
    </Pressable>
  );
}

// A choice pill
function Chip({ label, chosen, onPress }: { label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, chosen && styles.chipChosen]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <Text style={[styles.chipText, chosen && styles.chipTextChosen]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 10 },
  qari: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.fill },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentSoft },
  qariText: { flex: 1, gap: 2 },
  qariName: { fontSize: 16, fontWeight: '700', color: colors.ink },
  qariDetail: { fontSize: 13, color: colors.textSecondary },
  change: { fontSize: 15, fontWeight: '600', color: colors.accent },
  label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: 16, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  chip: { minWidth: 56, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.fill },
  chipChosen: { backgroundColor: colors.accent },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  chipTextChosen: { color: colors.onAccent },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  offlineButton: { justifyContent: 'center', borderRadius: 22, backgroundColor: colors.fill },
  offlineText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  rowText: { flex: 1 },
  delete: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.fill },
  deleteText: { fontSize: 14, fontWeight: '600', color: colors.jali },
  pressed: { opacity: 0.8 },
}));
