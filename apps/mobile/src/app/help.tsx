// Help (MASTER_PLAN 4.11): the questions learners ask, each a tap to open its short answer, then Send feedback: a short
// report of the app and the phone (the speech model's own diagnosis included, never any audio or text), shared through
// the phone's share sheet to whoever the learner chooses, or copied
import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { TajweedSdk } from 'tajweed-sdk';
import { t } from '../i18n';
import type { PlainKey } from '../i18n';
import { currentSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';

// The questions, in the order a new learner meets them
const QUESTIONS: { question: PlainKey; answer: PlainKey }[] = [
  { question: 'help.qStart', answer: 'help.aStart' },
  { question: 'help.qHidden', answer: 'help.aHidden' },
  { question: 'help.qColours', answer: 'help.aColours' },
  { question: 'help.qWrongMark', answer: 'help.aWrongMark' },
  { question: 'help.qFollow', answer: 'help.aFollow' },
  { question: 'help.qRevision', answer: 'help.aRevision' },
  { question: 'help.qOffline', answer: 'help.aOffline' },
  { question: 'help.qFree', answer: 'help.aFree' },
];

// The screen
export default function Help() {
  const styles = useStyles();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {QUESTIONS.map((entry) => (
        <Question key={entry.question} question={t(entry.question)} answer={t(entry.answer)} />
      ))}
      <Feedback />
      <Pressable onPress={() => router.push('/privacy')} style={({ pressed }) => [styles.link, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.linkText}>{t('help.privacyLink')}</Text>
      </Pressable>
    </ScrollView>
  );
}

// One question: tap to open or close its answer
function Question({ question, answer }: { question: string; answer: string }) {
  const styles = useStyles();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [styles.question, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <View style={styles.questionRow}>
        <Text style={styles.questionText}>{question}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />
      </View>
      {open && <Text style={styles.answer}>{answer}</Text>}
    </Pressable>
  );
}

// Send feedback: share the report (the learner picks the app and the person), or copy it
function Feedback() {
  const styles = useStyles();
  const colors = useColors();
  const [copied, setCopied] = useState(false);
  const share = async () => {
    await Share.share({ message: await feedbackReport() });
  };
  const copy = async () => {
    await Clipboard.setStringAsync(await feedbackReport());
    setCopied(true);
  };
  return (
    <View style={styles.feedback}>
      <Text style={styles.feedbackTitle}>{t('help.feedbackTitle')}</Text>
      <Text style={styles.answer}>{t('help.feedbackBody')}</Text>
      <Pressable onPress={() => void share()} style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name="share-social-outline" size={20} color={colors.onAccent} />
        <Text style={[styles.buttonText, styles.primaryText]}>{t('help.feedbackShare')}</Text>
      </Pressable>
      <Pressable onPress={() => void copy()} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={20} color={colors.accent} />
        <Text style={styles.buttonText}>{t(copied ? 'help.feedbackCopied' : 'help.feedbackCopy')}</Text>
      </Pressable>
    </View>
  );
}

// The report: the app's version and the main settings, the phone, and the speech model's diagnosis. Never audio,
// recitation text or anything about the learner
async function feedbackReport(): Promise<string> {
  const settings = currentSettings();
  const lines = [
    t('help.reportIntro'),
    '',
    `HifzAI ${Constants.expoConfig?.version ?? '?'}`,
    `Android ${String(Platform.Version)}, ${String((Platform.constants as { Model?: string }).Model ?? '?')}`,
    `Mushaf: ${settings.mushafStyle}${settings.mushafStyle === 'indopak' ? ` ${settings.indoPakEdition}` : ''}; level: ${settings.strictness}; speed: ${settings.tempo}`,
  ];
  try {
    lines.push('', await TajweedSdk.diagnose());
  } catch (error) {
    lines.push('', `Speech model diagnosis failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return lines.join('\n');
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  question: { borderRadius: 14, backgroundColor: colors.fill, padding: 14, gap: 8 },
  questionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  questionText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  answer: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  feedback: { marginTop: 14, gap: 10 },
  feedbackTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 26, backgroundColor: colors.fill },
  primary: { backgroundColor: colors.accent },
  buttonText: { fontSize: 16, fontWeight: '600', color: colors.accent },
  primaryText: { color: colors.onAccent },
  link: { alignSelf: 'center', paddingVertical: 12 },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  pressed: { opacity: 0.8 },
}));
