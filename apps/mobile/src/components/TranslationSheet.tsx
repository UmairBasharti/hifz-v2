// Choosing the translations (C2) and the transliteration (C4) for the ayah view, from quran.com's full list (owner,
// 2026-11-29: "all the translations", several shown at once like quran.com): a search box, a switch for the
// transliteration, the ones shown (ticked), the others already on the phone, then every translation grouped by
// language, English and Urdu first. Tapping one ticks it or unticks it; one not yet on the phone downloads first (about
// 1 MB); one quran.com does not share says so
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { downloadTranslation, savedTranslations, TRANSLITERATION_ID, useTranslationList, useTranslationState } from '../data/translations';
import type { TranslationInfo } from '../data/translations';
import { t } from '../i18n';
import { updateSettings, useSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';
import { BottomSheet } from './BottomSheet';

const TRANSLITERATION: TranslationInfo = { id: TRANSLITERATION_ID, name: 'Transliteration', author: '', language: 'english' };

// The sheet
export function TranslationSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const settings = useSettings();
  const { list, failed } = useTranslationList();
  const saved = useSavedList();
  const [search, setSearch] = useState('');
  const shown = settings.translations;
  const isShown = (info: TranslationInfo) => shown.some((entry) => entry.id === info.id);
  const savedNotShown = saved.filter((info) => !isShown(info));
  const others = (list ?? []).filter((info) => !isShown(info) && !saved.some((entry) => entry.id === info.id));
  return (
    <BottomSheet label={t('translation.sheetLabel')} onClose={onClose}>
      <Text style={styles.title}>{t('translation.title')}</Text>
      <TextInput value={search} onChangeText={setSearch} placeholder={t('translation.search')} style={styles.search} autoCorrect={false} accessibilityLabel={t('translation.search')} />
      {search.trim() !== '' ? (
        <GroupedList list={matching(list ?? [], search)} />
      ) : (
        <>
          <TransliterationRow on={settings.transliteration} />
          {shown.length > 0 && <Text style={styles.group}>{t('translation.shown')}</Text>}
          {shown.map((info) => (
            <TranslationRow key={`shown-${info.id}`} info={info} />
          ))}
          {savedNotShown.length > 0 && <Text style={styles.group}>{t('translation.onPhone')}</Text>}
          {savedNotShown.map((info) => (
            <TranslationRow key={`saved-${info.id}`} info={info} />
          ))}
          <Text style={styles.group}>{t('translation.all')}</Text>
          {list === null && !failed && <ActivityIndicator style={styles.loading} />}
          {failed && <Text style={styles.note}>{t('translation.listFailed')}</Text>}
          <GroupedList list={others} />
        </>
      )}
      <Text style={styles.note}>{t('translation.note')}</Text>
    </BottomSheet>
  );
}

// The translations whose name, translator or language has every word searched for
function matching(list: TranslationInfo[], search: string): TranslationInfo[] {
  const words = search.toLowerCase().split(/\s+/).filter((word) => word !== '');
  return list.filter((info) => {
    const about = `${info.name} ${info.author} ${info.language}`.toLowerCase();
    return words.every((word) => about.includes(word));
  });
}

// The translations already on the phone (read again when one is added)
function useSavedList(): TranslationInfo[] {
  const [saved, setSaved] = useState<TranslationInfo[]>([]);
  const shownCount = useSettings().translations.length;
  useEffect(() => {
    let current = true;
    void readSavedInto((read) => {
      if (current) setSaved(read.filter((entry) => entry.id !== TRANSLITERATION_ID));
    });
    return () => {
      current = false;
    };
  }, [shownCount]);
  return saved;
}

// Reads the saved translations and hands them over
async function readSavedInto(onRead: (saved: TranslationInfo[]) => void): Promise<void> {
  onRead(await savedTranslations());
}

// Every translation under its language's name
function GroupedList({ list }: { list: TranslationInfo[] }) {
  const styles = useStyles();
  return (
    <>
      {list.map((info, index) => (
        <View key={info.id}>
          {list[index - 1]?.language !== info.language && <Text style={styles.language}>{languageName(info.language)}</Text>}
          <TranslationRow info={info} />
        </View>
      ))}
    </>
  );
}

// One translation: its name and translator, ticked when shown; a download icon, a spinner while it downloads, or a note
// when quran.com does not share it. Tapping it shows it under the ayahs (after the others) or stops showing it
function TranslationRow({ info }: { info: TranslationInfo }) {
  const styles = useStyles();
  const colors = useColors();
  const settings = useSettings();
  const state = useTranslationState(info.id);
  const chosen = settings.translations.some((entry) => entry.id === info.id);
  const choose = async () => {
    if (chosen) {
      updateSettings({ translations: settings.translations.filter((entry) => entry.id !== info.id) });
      return;
    }
    if (!(await downloadTranslation(info))) return;
    const { id, name, author, language } = info;
    updateSettings({ translations: [...settings.translations, { id, name, author, language }] });
  };
  const detail = state.state === 'failed' ? t(state.unavailable ? 'translation.unavailable' : 'translation.failed') : info.author === info.name ? '' : info.author;
  return (
    <Pressable onPress={() => void choose()} disabled={state.state === 'downloading'} style={({ pressed }) => [styles.row, chosen && { borderColor: colors.accent }, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: chosen }}>
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{info.name}</Text>
        {detail !== '' && <Text style={[styles.rowDetail, state.state === 'failed' && { color: colors.jali }]}>{detail}</Text>}
      </View>
      <RowState chosen={chosen} state={state.state} />
    </Pressable>
  );
}

// The end of a row: a tick when shown, a spinner while downloading, a cloud before the first download
function RowState({ chosen, state }: { chosen: boolean; state: string }) {
  const colors = useColors();
  if (state === 'downloading') return <ActivityIndicator size="small" color={colors.accent} />;
  if (chosen) return <Ionicons name="checkbox" size={24} color={colors.accent} />;
  if (state === 'saved') return <Ionicons name="square-outline" size={24} color={colors.border} />;
  return <Ionicons name="cloud-download-outline" size={22} color={colors.accent} />;
}

// The transliteration's switch: the first time it is turned on it downloads (about 1 MB)
function TransliterationRow({ on }: { on: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const state = useTranslationState(TRANSLITERATION_ID);
  const change = async (next: boolean) => {
    if (!next) {
      updateSettings({ transliteration: false });
      return;
    }
    if (await downloadTranslation(TRANSLITERATION)) updateSettings({ transliteration: true });
  };
  return (
    <View style={styles.switchRow}>
      <View style={styles.rowText}>
        <Text style={styles.rowName}>{t('translation.transliteration')}</Text>
        <Text style={styles.rowDetail}>{t('translation.transliterationHint')}</Text>
      </View>
      {state.state === 'downloading' ? <ActivityIndicator size="small" color={colors.accent} /> : <Switch value={on} onValueChange={(next) => void change(next)} trackColor={{ true: colors.accent, false: colors.border }} />}
    </View>
  );
}

// A language's name as the list shows it ("urdu" → "Urdu")
function languageName(language: string): string {
  return language.charAt(0).toUpperCase() + language.slice(1);
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 10 },
  search: { fontSize: 16, color: colors.ink, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 10, borderRadius: 14, backgroundColor: colors.fill },
  group: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: 14, marginBottom: 6 },
  language: { fontSize: 13, fontWeight: '700', color: colors.accent, marginTop: 10, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6, borderRadius: 14, backgroundColor: colors.fill },
  rowText: { flex: 1, gap: 2 },
  rowName: { fontSize: 16, fontWeight: '600', color: colors.ink },
  rowDetail: { fontSize: 13, color: colors.textSecondary },
  note: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, marginTop: 10 },
  loading: { marginVertical: 16 },
  pressed: { opacity: 0.8 },
}));
