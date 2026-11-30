// Settings (UI_UX_SPEC §6), redesigned 2026-11-21 (owner: "things look too overwhelming") and again 2026-11-29 (owner:
// "the main setting feels too much cluttered"; the daily goal and reminder hard to find): short grouped lists, each row
// showing its icon, its name and the current choice; tapping a row opens a sheet with the choices, each explained there.
// In view: Daily practice (goal, reminder), Quran (Mushaf, translation, how strict, appearance), Downloads, Help. The
// rest waits behind More settings; the qari, his speed and repeats are set where he plays (Listen's own settings).
// Opened from Home, the reader or the recitation screen (not while reciting); changes apply to the next recitation
import type { Strictness, Tempo } from '@hifzai/engine';
import type { ThemeChoice } from '../theme';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Children, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { TajweedSdk } from 'tajweed-sdk';
import { BottomSheet } from '../components/BottomSheet';
import { GoalSheet, goalText, ReminderSheet, reminderText } from '../components/PracticeSheets';
import { TranslationSheet } from '../components/TranslationSheet';
import { megabytes, usePackStatuses } from '../data/packs';
import { allJuzs } from '../data/quran';
import { loadIndoPakFont } from '../data/indopak';
import { savedTranslationBytes } from '../data/translations';
import { savedAudioBytes } from '../recitation/qari-audio';
import { updateSettings, useSettings } from '../recitation/settings';
import type { IndoPakEdition, MushafStyle } from '../recitation/settings';
import { t, tn } from '../i18n';
import { makeStyles, useColors } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// One option of a choice: its name, a short meaning shown beside it, and a sentence explaining it in the sheet
type Choice<Value extends string> = { value: Value; label: string; meaning: string; explanation: string };

// The sheet open over the screen: its title, its options and what choosing one does
type OpenChoice = { title: string; options: Choice<string>[]; value: string; onChange: (value: string) => void };

// How strict the marks are
function strictnessChoices(): Choice<Strictness>[] {
  return [
    { value: 'lenient', label: t('settings.lenient'), meaning: t('settings.lenientMeaning'), explanation: t('settings.lenientExplanation') },
    { value: 'standard', label: t('settings.standard'), meaning: t('settings.standardMeaning'), explanation: t('settings.standardExplanation') },
    { value: 'strict', label: t('settings.strict'), meaning: t('settings.strictMeaning'), explanation: t('settings.strictExplanation') },
  ];
}

// The learner's speed
function tempoChoices(): Choice<Tempo>[] {
  return [
    { value: 'auto', label: t('settings.auto'), meaning: t('settings.autoMeaning'), explanation: t('settings.autoExplanation') },
    { value: 'hadr', label: t('settings.hadr'), meaning: t('settings.hadrMeaning'), explanation: t('settings.hadrExplanation') },
    { value: 'tadwir', label: t('settings.tadwir'), meaning: t('settings.tadwirMeaning'), explanation: t('settings.tadwirExplanation') },
    { value: 'tahqiq', label: t('settings.tahqiq'), meaning: t('settings.tahqiqMeaning'), explanation: t('settings.tahqiqExplanation') },
  ];
}

// The Mushafs: the Madani print and the three Indo-Pak editions (O9), as one choice
type MushafChoice = 'madani' | 'indopak-15' | 'indopak-13-qudratullah' | 'indopak-13-taj';

function mushafChoices(): Choice<MushafChoice>[] {
  return [
    { value: 'madani', label: t('settings.madani'), meaning: t('settings.madaniMeaning'), explanation: t('settings.madaniExplanation') },
    { value: 'indopak-15', label: t('settings.indopak'), meaning: t('settings.indopakMeaning'), explanation: t('settings.indopakExplanation') },
    { value: 'indopak-13-qudratullah', label: t('settings.indopak13Qudratullah'), meaning: t('settings.indopak13QudratullahMeaning'), explanation: t('settings.indopak13Explanation') },
    { value: 'indopak-13-taj', label: t('settings.indopak13Taj'), meaning: t('settings.indopak13TajMeaning'), explanation: t('settings.indopak13Explanation') },
  ];
}

// The choice that matches the Mushaf and edition in the settings
function currentMushafChoice(mushafStyle: MushafStyle, edition: IndoPakEdition): MushafChoice {
  return mushafStyle === 'madani' ? 'madani' : `indopak-${edition}`;
}

// Upright only, or turning with the phone
function rotationChoices(): Choice<'upright' | 'auto'>[] {
  return [
    { value: 'upright', label: t('settings.rotationUpright'), meaning: '', explanation: t('settings.rotationUprightExplanation') },
    { value: 'auto', label: t('settings.rotationAuto'), meaning: '', explanation: t('settings.rotationAutoExplanation') },
  ];
}

// Light, dark or like the phone
function themeChoices(): Choice<ThemeChoice>[] {
  return [
    { value: 'system', label: t('settings.themeSystem'), meaning: t('settings.themeSystemMeaning'), explanation: t('settings.themeSystemExplanation') },
    { value: 'light', label: t('settings.themeLight'), meaning: t('settings.themeAlways'), explanation: t('settings.themeLightExplanation') },
    { value: 'dark', label: t('settings.themeDark'), meaning: t('settings.themeAlways'), explanation: t('settings.themeDarkExplanation') },
  ];
}

// The settings screen: the groups, and the sheet of choices when a row is tapped
export default function SettingsScreen() {
  const styles = useStyles();
  const settings = useSettings();
  const [open, setOpen] = useState<OpenChoice | null>(null);
  const [choosingTranslation, setChoosingTranslation] = useState(false);
  const [practiceSheet, setPracticeSheet] = useState<'goal' | 'reminder' | null>(null);
  const [showMore, setShowMore] = useState(false);
  const mushafChoice = currentMushafChoice(settings.mushafStyle, settings.indoPakEdition);
  // Opens the sheet for one setting
  function choose<Value extends string>(title: string, options: Choice<Value>[], value: Value, onChange: (value: Value) => void): void {
    setOpen({ title, options, value, onChange: (chosen) => onChange(chosen as Value) });
  }
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Group title={t('settings.groupPractice')}>
          <LinkRow icon="time-outline" label={t('progress.dailyGoal')} value={goalText(settings.dailyGoalMinutes)} onPress={() => setPracticeSheet('goal')} />
          <LinkRow icon="notifications-outline" label={t('progress.reminder')} value={reminderText(settings.reminders, settings.reminderHour, settings.reminderMinute)} onPress={() => setPracticeSheet('reminder')} />
        </Group>

        <Group title={t('settings.groupQuran')}>
          <ChoiceRow icon="book-outline" label={t('settings.mushaf')} options={mushafChoices()} value={mushafChoice} onPress={() => choose(t('settings.mushaf'), mushafChoices(), mushafChoice, (chosen) => void chooseMushaf(chosen))} />
          <LinkRow icon="language-outline" label={t('translation.title')} value={settings.translations.length === 0 ? t('translation.none') : settings.translations.length === 1 ? settings.translations[0]?.name : tn('translation.count', settings.translations.length)} onPress={() => setChoosingTranslation(true)} />
          <ChoiceRow icon="options-outline" label={t('settings.strictness')} options={strictnessChoices()} value={settings.strictness} onPress={() => choose(t('settings.strictness'), strictnessChoices(), settings.strictness, (strictness) => updateSettings({ strictness }))} />
          <ChoiceRow icon="contrast-outline" label={t('settings.appearance')} options={themeChoices()} value={settings.theme} onPress={() => choose(t('settings.appearance'), themeChoices(), settings.theme, (theme) => updateSettings({ theme }))} />
        </Group>

        <DownloadsLink />

        <Group>
          <MoreRow open={showMore} onPress={() => setShowMore((shown) => !shown)} />
          {showMore && <ChoiceRow icon="speedometer-outline" label={t('settings.speed')} options={tempoChoices()} value={settings.tempo} onPress={() => choose(t('settings.speed'), tempoChoices(), settings.tempo, (tempo) => updateSettings({ tempo }))} />}
          {showMore && <SwitchRow icon="pulse-outline" label={t('settings.vibration')} hint={t('settings.vibrationHint')} value={settings.vibration} onChange={(vibration) => updateSettings({ vibration })} />}
          {showMore && <SwitchRow icon="play-circle-outline" label={t('settings.keepTake')} hint={t('settings.keepTakeHint')} value={settings.keepReplay} onChange={changeKeepReplay} />}
          {showMore && <SwitchRow icon="eye-off-outline" label={t('settings.hideNumbers')} hint={t('settings.hideNumbersHint')} value={settings.hideAyahNumbers} onChange={(hideAyahNumbers) => updateSettings({ hideAyahNumbers })} />}
          {showMore && <ChoiceRow icon="phone-portrait-outline" label={t('settings.rotation')} options={rotationChoices()} value={settings.rotation} onPress={() => choose(t('settings.rotation'), rotationChoices(), settings.rotation, (rotation) => updateSettings({ rotation }))} />}
          {showMore && <SwitchRow icon="flash-off-outline" label={t('settings.reduceMotion')} hint={t('settings.reduceMotionHint')} value={settings.reduceMotion} onChange={(reduceMotion) => updateSettings({ reduceMotion })} />}
          {showMore && <LinkRow icon="color-palette-outline" label={t('settings.colours')} onPress={() => router.push('/colours')} />}
        </Group>

        <Group title={t('settings.groupHelp')}>
          <LinkRow icon="help-circle-outline" label={t('title.help')} onPress={() => router.push('/help')} />
          <LinkRow icon="shield-checkmark-outline" label={t('title.privacy')} onPress={() => router.push('/privacy')} />
          <LinkRow icon="information-circle-outline" label={t('settings.about')} onPress={() => router.push('/about')} />
        </Group>

        <Text style={styles.note}>{t('settings.nextRecitation')}</Text>
      </ScrollView>
      {open !== null && <ChoiceSheet choice={open} onClose={() => setOpen(null)} />}
      {choosingTranslation && <TranslationSheet onClose={() => setChoosingTranslation(false)} />}
      {practiceSheet === 'goal' && <GoalSheet onClose={() => setPracticeSheet(null)} />}
      {practiceSheet === 'reminder' && <ReminderSheet onClose={() => setPracticeSheet(null)} />}
    </View>
  );
}

// Switches the Mushaf (and, for Indo-Pak, its edition), loading the Indo-Pak font first so its pages and para names draw
// at once
async function chooseMushaf(chosen: MushafChoice): Promise<void> {
  if (chosen === 'madani') {
    updateSettings({ mushafStyle: 'madani' });
    return;
  }
  await loadIndoPakFont();
  updateSettings({ mushafStyle: 'indopak', indoPakEdition: indoPakEditionOf(chosen) });
}

// The Indo-Pak edition an Indo-Pak choice names
function indoPakEditionOf(chosen: Exclude<MushafChoice, 'madani'>): IndoPakEdition {
  if (chosen === 'indopak-13-qudratullah') return '13-qudratullah';
  if (chosen === 'indopak-13-taj') return '13-taj';
  return '15';
}

// A group of rows on one rounded card, the rows divided by thin lines, under its title when it has one
function Group({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useStyles();
  const rows = Children.toArray(children);
  return (
    <View style={styles.group}>
      {title !== undefined && <Text style={styles.groupTitle}>{title}</Text>}
      <View style={styles.card}>
        {rows.map((row, index) => (
          <View key={index} style={index > 0 && styles.divided}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

// A row's icon in a soft round badge
function RowIcon({ icon }: { icon: IconName }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.icon}>
      <Ionicons name={icon} size={18} color={colors.accent} />
    </View>
  );
}

// A setting with a few choices: its name, the current choice, and an arrow; tapping opens the choices
function ChoiceRow<Value extends string>({ icon, label, options, value, onPress }: { icon: IconName; label: string; options: Choice<Value>[]; value: Value; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const current = options.find((option) => option.value === value)?.label ?? '';
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityLabel={t('settings.rowLabel', { label, current })}>
      <RowIcon icon={icon} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>{current}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

// An on / off setting with a short line under its name
function SwitchRow({ icon, label, hint, value, onChange }: { icon: IconName; label: string; hint: string; value: boolean; onChange: (value: boolean) => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.row}>
      <RowIcon icon={icon} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowHint}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} thumbColor={value ? colors.accent : undefined} trackColor={{ true: colors.accentSoft, false: colors.border }} accessibilityLabel={label} />
    </View>
  );
}

// The row that shows or folds away the settings changed less often
function MoreRow({ open, onPress }: { open: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <RowIcon icon="ellipsis-horizontal" />
      <Text style={styles.rowLabel}>{t(open ? 'settings.fewerSettings' : 'settings.moreSettings')}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

// A row that opens another screen
function LinkRow({ icon, label, value, onPress }: { icon: IconName; label: string; value?: string; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button">
      <RowIcon icon={icon} />
      <Text style={styles.rowLabel}>{label}</Text>
      {value !== undefined && <Text style={styles.rowValue} numberOfLines={1}>{value}</Text>}
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

// The choices of one setting, each with its meaning and explanation; choosing one closes the sheet
function ChoiceSheet({ choice, onClose }: { choice: OpenChoice; onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [value, setValue] = useState(choice.value);
  const pick = (chosen: string) => {
    setValue(chosen);
    choice.onChange(chosen);
    onClose();
  };
  return (
    <BottomSheet label={t('sheet.choices', { title: choice.title })} onClose={onClose}>
      <Text style={styles.sheetTitle}>{choice.title}</Text>
      {choice.options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable key={option.value} onPress={() => pick(option.value)} style={({ pressed }) => [styles.option, chosen && { borderColor: colors.accent }, pressed && styles.rowPressed]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
            <View style={styles.rowText}>
              <View style={styles.optionNames}>
                <Text style={styles.optionLabel}>{option.label}</Text>
                {option.meaning !== '' && <Text style={styles.optionMeaning}>{option.meaning}</Text>}
              </View>
              {option.explanation !== '' && <Text style={styles.rowHint}>{option.explanation}</Text>}
            </View>
            <Ionicons name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={chosen ? colors.accent : colors.border} />
          </Pressable>
        );
      })}
    </BottomSheet>
  );
}

// Downloads on this phone (owner, 2026-11-29: "whole control on what user wants to keep in offline"): one row with the
// total, opening the Downloads screen, where each juz, each qari's surah and each translation can be deleted
function DownloadsLink() {
  const styles = useStyles();
  const statuses = usePackStatuses();
  const juzBytes = allJuzs().filter((juz) => statuses[juz.juz]?.state === 'installed').reduce((total, juz) => total + juz.bytes, 0);
  const total = juzBytes + savedAudioBytes() + savedTranslationBytes() + useModelBytes();
  return (
    <Group title={t('settings.downloads')}>
      <Pressable onPress={() => router.push('/downloads')} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button">
        <RowIcon icon="cloud-download-outline" />
        <Text style={[styles.rowLabel, styles.rowText]}>{t('title.downloads')}</Text>
        <Text style={styles.rowValue}>{megabytes(total)}</Text>
        <Ionicons name="chevron-forward" size={18} color={styles.rowValue.color} />
      </Pressable>
    </Group>
  );
}

// The size of the speech model on the phone, from the SDK (0 until it answers)
function useModelBytes(): number {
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
  return bytes;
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

// "Keep my last take": off forgets the audio already held at once, not only from the next session (rule 9, #20)
function changeKeepReplay(keepReplay: boolean): void {
  updateSettings({ keepReplay });
  TajweedSdk.setKeepReplay(keepReplay);
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 22 },
  group: { gap: 8 },
  groupTitle: { fontSize: 14, fontWeight: '600', color: colors.textSecondary, marginLeft: 4 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  rowPressed: { backgroundColor: colors.fill },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { flex: 1, fontSize: 16, color: colors.ink },
  rowValue: { fontSize: 15, color: colors.textSecondary, maxWidth: 150 },
  rowHint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  note: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 12 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 10, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border },
  optionNames: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  optionLabel: { fontSize: 17, fontWeight: '600', color: colors.ink },
  optionMeaning: { fontSize: 13, color: colors.textSecondary },
}));
