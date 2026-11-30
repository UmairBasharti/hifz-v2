// Everything downloaded to the phone, each with its size and its own Delete, so the learner keeps exactly what they want
// offline and the app stays light (owner, 2026-11-29: "whole control on what user wants to keep in offline"): the
// Mushaf's juz, every saved recitation grouped by qari (one surah, or all of one qari), every translation by its
// translator and language, and the speech model (shown; the app needs it to listen). A delete asks first and says it
// can be downloaded again
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { TajweedSdk } from 'tajweed-sdk';
import { deleteJuz, megabytes, usePackStatuses } from '../data/packs';
import { EmptyState } from './EmptyState';
import { allJuzs, surahInfo } from '../data/quran';
import { deleteTranslation, savedTranslations, TRANSLITERATION_ID, translationBytes } from '../data/translations';
import type { TranslationInfo } from '../data/translations';
import { t } from '../i18n';
import { RECITERS } from '../recitation/listen-options';
import { deleteSavedSurah, savedRecitations, useSavedAudioRevision } from '../recitation/qari-audio';
import type { SavedRecitation } from '../recitation/qari-audio';
import { makeStyles, useColors } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// The whole list
export function DownloadsList() {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      <MushafSection />
      <RecitationsSection />
      <TranslationsSection />
      <ModelSection />
      <Text style={styles.note}>{t('downloads.note')}</Text>
    </View>
  );
}

// Asks before deleting, saying it can be downloaded again
function confirmDelete(title: string, onDelete: () => void): void {
  Alert.alert(title, t('settings.downloadAgain'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.delete'), style: 'destructive', onPress: onDelete },
  ]);
}

// A titled group with the total size of what is in it
function Section({ icon, title, bytes, children }: { icon: IconName; title: string; bytes: number; children: React.ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={20} color={colors.accent} />
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.sectionSize}>{megabytes(bytes)}</Text>
      </View>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

// One thing on the phone: its name, a detail, its size, and Delete
function ItemRow({ name, detail, bytes, onDelete }: { name: string; detail: string; bytes: number; onDelete: (() => void) | null }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{name}</Text>
        {detail !== '' && <Text style={styles.rowDetail}>{detail}</Text>}
      </View>
      <Text style={styles.rowSize}>{megabytes(bytes)}</Text>
      {onDelete !== null && (
        <Pressable onPress={onDelete} hitSlop={6} style={({ pressed }) => [styles.delete, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('settings.deleteLabel', { what: name })}>
          <Ionicons name="trash-outline" size={18} color={styles.deleteIcon.color} />
        </Pressable>
      )}
    </View>
  );
}

// A section's line when it holds nothing
function Empty({ icon, text }: { icon: 'book-outline' | 'musical-notes-outline' | 'language-outline'; text: string }) {
  return <EmptyState small icon={icon} text={text} />;
}

// The Mushaf's downloaded juz (Juz ʿAmma is part of the app)
function MushafSection() {
  const statuses = usePackStatuses();
  const installed = allJuzs().filter((juz) => statuses[juz.juz]?.state === 'installed');
  return (
    <Section icon="book-outline" title={t('downloads.mushaf')} bytes={installed.reduce((total, juz) => total + juz.bytes, 0)}>
      {installed.length === 0 && <Empty icon="book-outline" text={t('settings.downloadsNone')} />}
      {installed.map((juz) => (
        <ItemRow key={juz.juz} name={t('place.juz', { juz: juz.juz })} detail="" bytes={juz.bytes} onDelete={() => confirmDelete(t('settings.deleteJuz', { juz: juz.juz }), () => deleteJuz(juz.juz))} />
      ))}
    </Section>
  );
}

// The saved recitations, grouped by qari: each surah with its own Delete, and Delete all for the qari
function RecitationsSection() {
  const styles = useStyles();
  useSavedAudioRevision();
  const saved = savedRecitations();
  const reciterIds = [...new Set(saved.map((entry) => entry.reciterId))];
  return (
    <Section icon="headset-outline" title={t('downloads.recitations')} bytes={saved.reduce((total, entry) => total + entry.bytes, 0)}>
      {saved.length === 0 && <Empty icon="musical-notes-outline" text={t('downloads.recitationsNone')} />}
      {reciterIds.map((reciterId) => {
        const entries = saved.filter((entry) => entry.reciterId === reciterId);
        const name = RECITERS.find((reciter) => reciter.id === reciterId)?.name ?? String(reciterId);
        return (
          <View key={reciterId} style={styles.group}>
            <View style={styles.groupHead}>
              <Text style={styles.groupName}>{name}</Text>
              <Pressable onPress={() => confirmDelete(t('downloads.deleteQariTitle', { name }), () => deleteAllOf(entries))} hitSlop={6} accessibilityRole="button">
                <Text style={styles.deleteAll}>{t('downloads.deleteAll')}</Text>
              </Pressable>
            </View>
            {entries.map((entry) => (
              <ItemRow key={entry.surah} name={surahInfo(entry.surah)?.nameSimple ?? String(entry.surah)} detail="" bytes={entry.bytes} onDelete={() => deleteSavedSurah(entry.reciterId, entry.surah)} />
            ))}
          </View>
        );
      })}
    </Section>
  );
}

// Deletes every saved surah of one qari
function deleteAllOf(entries: SavedRecitation[]): void {
  for (const entry of entries) deleteSavedSurah(entry.reciterId, entry.surah);
}

// The translations on the phone, each by its translator and language, and the transliteration
function TranslationsSection() {
  const saved = useSavedTranslations();
  const total = saved.list.reduce((sum, info) => sum + translationBytes(info.id), 0);
  const remove = (info: TranslationInfo) => confirmDelete(t('downloads.deleteTranslationTitle', { name: info.name }), () => void saved.remove(info.id));
  return (
    <Section icon="language-outline" title={t('downloads.translations')} bytes={total}>
      {saved.list.length === 0 && <Empty icon="language-outline" text={t('downloads.translationsNone')} />}
      {saved.list.map((info) => (
        <ItemRow key={info.id} name={info.id === TRANSLITERATION_ID ? t('translation.transliteration') : info.name} detail={info.id === TRANSLITERATION_ID ? '' : languageName(info.language)} bytes={translationBytes(info.id)} onDelete={() => remove(info)} />
      ))}
    </Section>
  );
}

// The saved translations, read again after one is deleted
function useSavedTranslations(): { list: TranslationInfo[]; remove: (id: number) => Promise<void> } {
  const [list, setList] = useState<TranslationInfo[]>([]);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    void readSavedInto((read) => {
      if (current) setList(read);
    });
    return () => {
      current = false;
    };
  }, [revision]);
  const remove = async (id: number) => {
    await deleteTranslation(id);
    setRevision((count) => count + 1);
  };
  return { list, remove };
}

// Reads the saved translations and hands them over
async function readSavedInto(onRead: (list: TranslationInfo[]) => void): Promise<void> {
  onRead(await savedTranslations());
}

// The speech model's size (kept: the app needs it to follow a recitation)
function ModelSection() {
  const [bytes, setBytes] = useState(0);
  useEffect(() => {
    let current = true;
    void readModelBytesInto((read) => {
      if (current) setBytes(read);
    });
    return () => {
      current = false;
    };
  }, []);
  const styles = useStyles();
  return (
    <Section icon="hardware-chip-outline" title={t('settings.storageModel')} bytes={bytes}>
      <Text style={[styles.rowDetail, styles.modelNote]}>{t('settings.storageNote')}</Text>
    </Section>
  );
}

// Asks the SDK what its models take and hands the total over
async function readModelBytesInto(onRead: (bytes: number) => void): Promise<void> {
  try {
    const storage = await TajweedSdk.getStorage();
    onRead((storage?.models ?? []).reduce((total, model) => total + model.bytes, 0));
  } catch (error) {
    console.warn(`Reading the speech model's size failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// A language's name as the list shows it ("urdu" → "Urdu")
function languageName(language: string): string {
  return language.charAt(0).toUpperCase() + language.slice(1);
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  modelNote: { padding: 14 },
  list: { gap: 18 },
  section: { gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  sectionTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink },
  sectionSize: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  card: { borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' },
  group: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 12 },
  groupName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  deleteAll: { fontSize: 14, fontWeight: '600', color: colors.jali },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  rowName: { fontSize: 15, color: colors.ink },
  rowDetail: { fontSize: 13, color: colors.textSecondary },
  rowSize: { fontSize: 14, color: colors.textSecondary },
  delete: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  deleteIcon: { color: colors.jali },
  note: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, paddingHorizontal: 4 },
  pressed: { opacity: 0.7 },
}));
