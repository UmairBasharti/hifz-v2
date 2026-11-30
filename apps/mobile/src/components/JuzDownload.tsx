// The download of the juz a surah or a page needs (MUSHAF_DATA §8.2), used by the recitation and the reader: the size
// first, one Download button, one progress bar that runs once from 0 to 100% however many juz it covers, and, when a
// download failed, what went wrong in plain words with Try again (#25)
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { bytesToDownload, downloadFailure, downloadJuzs, downloadProgress, isJuzOnPhone, megabytes, usePackStatuses } from '../data/packs';
import type { DownloadProblem } from '../data/packs';
import { spaceNeededFor } from '../data/pack-rules';
import type { SurahInfo } from '../data/quran';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { makeStyles, useColors } from '../theme';

type JuzDownloadProps = {
  // What needs the download, e.g. "Al-Baqarah needs a download" or "Page 50 is in juz 3"
  title: string;
  // The juz it needs; those already on the phone are left out
  juzs: number[];
  // Centred, as a page of the reader, or aligned to the start, as a screen of its own
  centred?: boolean;
};

// "Al-Baqarah needs a download (juz 1–3)": the card's title for a surah, on the recitation screen and the ayah view
export function surahDownloadTitle(info: SurahInfo): string {
  const first = info.juzs[0] ?? 0;
  const juzWords = info.juzs.length === 1 ? t('download.juzOne', { juz: first }) : t('download.juzSpan', { first, last: info.juzs[info.juzs.length - 1] ?? first });
  return t('download.surahNeeds', { surah: info.nameSimple, juz: juzWords });
}

// The card: title, size, Download or the progress, and the problem with Try again
export function JuzDownload({ title, juzs, centred = false }: JuzDownloadProps) {
  const styles = useStyles();
  const colors = useColors();
  usePackStatuses();
  const missing = juzs.filter((juz) => !isJuzOnPhone(juz));
  const progress = downloadProgress(missing);
  const failure = downloadFailure(missing);
  const bytes = bytesToDownload(missing);
  // While a download runs, its size is the whole download's: the juz still missing shrink as each one arrives, and the
  // size read 21.4, 14.5, then 7.1 MB on the owner's phone (2026-11-29)
  const sizeBytes = progress === null ? bytes : progress.totalBytes;
  const share = progress === null ? 0 : Math.min(1, progress.doneBytes / Math.max(1, progress.totalBytes));
  const align = centred ? styles.centred : null;
  return (
    <View style={[styles.card, centred && styles.cardCentred]}>
      {centred && <Ionicons name="cloud-download-outline" size={40} color={colors.accent} />}
      <Text style={[styles.title, align]}>{title}</Text>
      <Text style={[styles.body, align]}>{t('download.once', { size: megabytes(sizeBytes) })}</Text>
      {progress !== null ? (
        <View style={styles.progressBox}>
          <Text style={[styles.body, align]}>{t('download.progress', { percent: Math.round(share * 100) })}</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(share * 100)}%` }]} />
          </View>
        </View>
      ) : (
        <Pressable onPress={() => void downloadJuzs(missing)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.buttonText}>{failure === null ? t('download.button', { size: megabytes(bytes) }) : t('common.tryAgain')}</Text>
        </Pressable>
      )}
      {failure !== null && progress === null && <Text style={[styles.error, align]}>{downloadProblemText(failure.problem, failure.neededBytes)}</Text>}
    </View>
  );
}

// The message for each download problem but storage, which also says how much space to free
const PROBLEM_MESSAGES: Record<Exclude<DownloadProblem, 'storage'>, PlainKey> = {
  offline: 'download.offline',
  server: 'download.server',
  unsafe: 'download.unsafe',
  damaged: 'download.damaged',
  connection: 'download.connection',
};

// What went wrong with a juz download, and what to do, in one or two plain sentences
export function downloadProblemText(problem: DownloadProblem, neededBytes: number): string {
  if (problem === 'storage') return t('download.storage', { size: megabytes(spaceNeededFor(neededBytes)) });
  return t(PROBLEM_MESSAGES[problem]);
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  card: { flex: 1, justifyContent: 'center', padding: 28, gap: 12 },
  cardCentred: { alignItems: 'center' },
  centred: { textAlign: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, lineHeight: 23, color: colors.textSecondary },
  progressBox: { alignSelf: 'stretch', gap: 8, marginTop: 8 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: colors.accent },
  button: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 14, borderRadius: 26, backgroundColor: colors.accent, marginTop: 8 },
  buttonText: { color: colors.onAccent, fontSize: 16, fontWeight: '600' },
  error: { fontSize: 14, lineHeight: 20, color: colors.jali },
  pressed: { opacity: 0.85 },
}));
