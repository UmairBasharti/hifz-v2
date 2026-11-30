// Reading settings (owner, 2026-11-29, after quran.com's settings sheet), opened at once by an ayah's ⋯ (owner: "it
// should open directly"), with that ayah's Repeat, Copy and Share under it; the header's ⚙ opens the app's Settings.
// Two tabs, each with a preview of the ayah that changes as the learner chooses. Arabic: the text size as − 3 + and the
// qari Listen uses. Translation: which translations show (tap to choose them, and the transliteration) and their text
// size. Everything is kept in Settings and shows at once
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { appSearchData } from '../data/search-data';
import { ayahIndex, isRightToLeft, LATIN_FAMILY, translationFamily, TRANSLITERATION_ID, useShownTexts, useTranslationTexts, useUrduFont } from '../data/translations';
import { TranslationBody } from './TranslationBody';
import { t, tn } from '../i18n';
import { RECITERS } from '../recitation/listen';
import { updateSettings, useSettings } from '../recitation/settings';
import { AYAH_TEXT_SIZES, TRANSLATION_TEXT_SIZES } from '../recitation/settings-schema';
import { makeStyles, useColors } from '../theme';
import { AyahScript } from './AyahScript';
import { BottomSheet } from './BottomSheet';
import { ReciterSheet } from './ListenPanel';
import { TranslationSheet } from './TranslationSheet';

type SettingsTab = 'arabic' | 'translation';

// The sheet for one ayah (its preview), under its title, with the ayah's actions after the settings; the qari and
// translation lists open over it
export function ReadingSettings({ surah, ayah, title, actions, onClose }: { surah: number; ayah: number; title: string; actions: ReactNode; onClose: () => void }) {
  const styles = useStyles();
  const settings = useSettings();
  const [tab, setTab] = useState<SettingsTab>('arabic');
  const [choosing, setChoosing] = useState<'qari' | 'translations' | null>(null);
  const reciter = RECITERS.find((entry) => entry.id === settings.reciter) ?? RECITERS[0];
  if (choosing === 'translations') return <TranslationSheet onClose={() => setChoosing(null)} />;
  if (choosing === 'qari' && reciter !== undefined) {
    return <ReciterSheet current={reciter} surah={surah} onChoose={(chosen) => { updateSettings({ reciter: chosen.id }); setChoosing(null); }} onClose={() => setChoosing(null)} />;
  }
  return (
    <BottomSheet label={t('reader.settings')} onClose={onClose}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.tabs}>
        <TabButton label={t('readSettings.arabic')} chosen={tab === 'arabic'} onPress={() => setTab('arabic')} />
        <TabButton label={t('readSettings.translation')} chosen={tab === 'translation'} onPress={() => setTab('translation')} />
      </View>
      <Preview surah={surah} ayah={ayah} withArabic={tab === 'arabic'} />
      {tab === 'arabic' ? (
        <>
          <SizeStepper index={settings.ayahTextSize} count={AYAH_TEXT_SIZES.length} onChange={(index) => updateSettings({ ayahTextSize: index })} />
          <LinkRow title={t('readSettings.qari')} value={reciter?.name ?? ''} onPress={() => setChoosing('qari')} />
        </>
      ) : (
        <>
          <LinkRow title={t('readSettings.translations')} value={translationsLine(settings.translations.map((entry) => entry.name))} onPress={() => setChoosing('translations')} />
          <View style={styles.row}>
            <Text style={[styles.rowTitle, styles.switchTitle]}>{t('readSettings.whenHidden')}</Text>
            <Switch value={settings.translationsWhenHidden} onValueChange={(on) => updateSettings({ translationsWhenHidden: on })} />
          </View>
          <SizeStepper index={settings.translationTextSize} count={TRANSLATION_TEXT_SIZES.length} onChange={(index) => updateSettings({ translationTextSize: index })} />
        </>
      )}
      <View style={styles.actions}>{actions}</View>
      <Pressable onPress={onClose} style={({ pressed }) => [styles.done, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.doneText}>{t('readSettings.done')}</Text>
      </Pressable>
    </BottomSheet>
  );
}

// "T. Usmani and 2 more", or a nudge to choose one
function translationsLine(names: string[]): string {
  const first = names[0];
  if (first === undefined) return t('readSettings.noTranslation');
  return names.length === 1 ? first : tn('readSettings.andMore', names.length - 1, { name: first });
}

// One of the two tabs, underlined when chosen
function TabButton({ label, chosen, onPress }: { label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={[styles.tab, { borderBottomColor: chosen ? colors.accent : colors.border }]} accessibilityRole="tab" accessibilityState={{ selected: chosen }}>
      <Text style={[styles.tabText, { color: chosen ? colors.accent : colors.textSecondary }]}>{label}</Text>
    </Pressable>
  );
}

// The ayah in view as the reader shows it: the Arabic at the chosen size (Arabic tab), and under it each chosen
// translation at its size
function Preview({ surah, ayah, withArabic }: { surah: number; ayah: number; withArabic: boolean }) {
  const styles = useStyles();
  const settings = useSettings();
  const row = useMemo(() => appSearchData(settings.mushafStyle).rows().find((entry) => entry[0] === surah && entry[1] === ayah), [settings.mushafStyle, surah, ayah]);
  const texts = useShownTexts(settings.translations.map((entry) => entry.id));
  const transliteration = useTranslationTexts(settings.transliteration ? TRANSLITERATION_ID : null);
  const urduFont = useUrduFont(settings.translations.some((entry) => entry.language === 'urdu'));
  const translationSize = TRANSLATION_TEXT_SIZES[settings.translationTextSize] ?? 14;
  const nothingToShow = !withArabic && settings.translations.length === 0 && transliteration === null;
  if (row === undefined) return null;
  return (
    <View style={styles.preview}>
      <Text style={styles.previewLabel}>{t('readSettings.preview')}</Text>
      {nothingToShow && <Text style={styles.previewEmpty}>{t('readSettings.previewEmpty')}</Text>}
      {withArabic && <AyahScript surah={surah} ayah={ayah} madaniPage={row[2]} uthmaniText={row[3]} size={AYAH_TEXT_SIZES[settings.ayahTextSize] ?? 28} />}
      {!withArabic && transliteration !== null && <Text style={[styles.previewTranslation, { fontFamily: LATIN_FAMILY, fontStyle: 'italic', fontSize: translationSize, lineHeight: translationSize * 1.5 }]}>{transliteration[ayahIndex(surah, ayah)] ?? ''}</Text>}
      {settings.translations.map((info) => {
        const text = texts.get(info.id)?.[ayahIndex(surah, ayah)];
        if (text === undefined) return null;
        const rtl = isRightToLeft(info.language);
        const nastaliq = info.language === 'urdu' && urduFont;
        return (
          <Text key={info.id} style={[styles.previewTranslation, { fontSize: translationSize, lineHeight: translationSize * (nastaliq ? 2.3 : 1.5) }, rtl && styles.rightToLeft, { fontFamily: translationFamily(info.language, urduFont) }]}><TranslationBody text={text} language={info.language} fontSize={translationSize} /></Text>
        );
      })}
    </View>
  );
}

// Text size: − the size's number +, with the ends greyed out
function SizeStepper({ index, count, onChange }: { index: number; count: number; onChange: (index: number) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const smaller = index > 0;
  const larger = index < count - 1;
  return (
    <View style={styles.row} accessible accessibilityLabel={t('readSettings.sizeLabel', { size: index + 1, count })}>
      <Text style={styles.rowTitle}>{t('readSettings.size')}</Text>
      <View style={styles.stepper}>
        <Pressable onPress={() => onChange(index - 1)} disabled={!smaller} hitSlop={6} style={({ pressed }) => [styles.stepButton, !smaller && styles.disabled, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('readSettings.smaller')}>
          <Ionicons name="remove" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.stepValue}>{index + 1}</Text>
        <Pressable onPress={() => onChange(index + 1)} disabled={!larger} hitSlop={6} style={({ pressed }) => [styles.stepButton, !larger && styles.disabled, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('readSettings.larger')}>
          <Ionicons name="add" size={24} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

// A row that opens a list: its name, what is chosen, and ›
function LinkRow({ title, value, onPress }: { title: string; value: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.link, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${title}: ${value}`}>
      <View style={styles.linkText}>
        <Text style={styles.linkTitle}>{title}</Text>
        <Text style={styles.linkValue} numberOfLines={2}>{value}</Text>
      </View>
      <Ionicons name="chevron-forward" size={22} color={colors.textSecondary} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 6 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 4, marginBottom: 6 },
  tabs: { flexDirection: 'row', marginBottom: 14 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 2 },
  tabText: { fontSize: 16, fontWeight: '700' },
  preview: { gap: 8, padding: 14, borderRadius: 14, backgroundColor: colors.fill, marginBottom: 14 },
  previewLabel: { fontSize: 13, color: colors.textSecondary },
  previewTranslation: { color: colors.ink },
  rightToLeft: { textAlign: 'right', writingDirection: 'rtl', paddingLeft: 6, paddingRight: 18, overflow: 'visible' },
  previewEmpty: { fontSize: 16, color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, marginBottom: 6 },
  rowTitle: { fontSize: 17, color: colors.ink },
  switchTitle: { flex: 1, paddingRight: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepButton: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  stepValue: { minWidth: 28, textAlign: 'center', fontSize: 20, fontWeight: '700', color: colors.ink },
  disabled: { opacity: 0.3 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: colors.fill, marginBottom: 12 },
  linkText: { flex: 1, gap: 2 },
  linkTitle: { fontSize: 13, color: colors.textSecondary },
  linkValue: { fontSize: 17, fontWeight: '700', color: colors.ink },
  done: { alignItems: 'center', paddingVertical: 14, borderRadius: 26, backgroundColor: colors.accent, marginTop: 4 },
  doneText: { fontSize: 17, fontWeight: '700', color: colors.onAccent },
  pressed: { opacity: 0.8 },
}));
