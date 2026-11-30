import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { useProgress } from '../progress/store';
import { PART_WORDS, partLink, partPlace, planFor, planParts } from '../progress/today-plan';
import { nextPart } from '../progress/tutor';
import type { PlanPart } from '../progress/tutor';
import { useSettings } from '../recitation/settings';
import { makeStyles, useColors } from '../theme';

// Today's plan as hifz is taught (the Tutor), in full on Progress: each part with its kind, where it is and a mic (a tick
// once done), and one button to start or carry on. Home shows only the next part (HomeTodayCard), whose title opens this
export function TodayPlanCard() {
  const styles = useStyles();
  const colors = useColors();
  const progress = useProgress();
  const settings = useSettings();
  const plan = useMemo(() => planFor(progress, settings), [progress, settings]);
  const parts = planParts(plan);
  const done = parts.filter((part) => part.done).length;
  const next = nextPart(plan);
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Ionicons name="mic-outline" size={20} color={colors.accent} />
        <Text style={styles.cardTitle} accessibilityRole="header">{t('tutor.today')}</Text>
        {parts.length > 0 && <Text style={styles.cardRight}>{t('tutor.doneCount', { done, count: parts.length })}</Text>}
      </View>
      {parts.length === 0 && <Text style={styles.detail}>{t('tutor.goalDone')}</Text>}
      {parts.map((part) => (
        <PlanRow key={`${part.kind}:${part.surah}:${part.fromAyah}`} part={part} />
      ))}
      {next !== null ? (
        <Pressable onPress={() => router.push(partLink(next))} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.primaryText}>{done === 0 ? t('tutor.start') : t('tutor.carryOn')}</Text>
        </Pressable>
      ) : (
        parts.length > 0 && <Text style={[styles.allDone, { color: colors.accent }]}>{t('tutor.allDone')}</Text>
      )}
    </View>
  );
}

// One part of the plan: its kind in plain words (and the hifz word), where it is, what it is, and a mic, or a tick once
// done
function PlanRow({ part }: { part: PlanPart }) {
  const styles = useStyles();
  const colors = useColors();
  const kind = PART_WORDS[part.kind];
  return (
    <Pressable onPress={() => router.push(partLink(part))} style={({ pressed }) => [styles.planRow, part.done && styles.planRowDone, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('progress.reciteLabel', { kind: t(kind.plain), surah: partPlace(part), ayahs: '' })}>
      <View style={styles.planText}>
        <Text style={styles.kind}>{t(kind.plain)} <Text style={styles.kindTerm}>· {t(kind.term)}</Text></Text>
        <Text style={styles.planName}>{partPlace(part)}</Text>
        <Text style={styles.detail}>{t(kind.note)}</Text>
        {part.kind === 'sabaq' && !part.done && <Text style={styles.detail}>{t('tutor.passHint')}</Text>}
      </View>
      <View style={[styles.planMic, part.done && { backgroundColor: colors.accentSoft }]}>
        <Ionicons name={part.done ? 'checkmark' : 'mic'} size={24} color={part.done ? colors.accent : colors.onAccent} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.ink },
  cardRight: { fontSize: 14, color: colors.textSecondary },
  detail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  allDone: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  primary: { alignItems: 'center', paddingVertical: 14, borderRadius: 26, backgroundColor: colors.accent },
  primaryText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  pressed: { opacity: 0.8 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.fill },
  planRowDone: { opacity: 0.75 },
  planText: { flex: 1, gap: 2 },
  kind: { fontSize: 14, fontWeight: '700', color: colors.accent },
  kindTerm: { fontWeight: '400', color: colors.textSecondary },
  planName: { fontSize: 18, fontWeight: '700', color: colors.ink },
  planMic: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
}));
