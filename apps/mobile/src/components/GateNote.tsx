// After a wrong try with the words hidden (O3, ALIGNMENT_ENGINE §11.2): the word stays hidden and this note says to try
// it again, with one dot per try (red for a try used, empty for a try left) so a child sees at a glance how many are
// left. In Easy and Normal it offers "I said it right" (O6), which counts the word as passed and is logged so we learn
// where the app errs
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';
import { FadeIn } from './Motion';

type GateNoteProps = { triesUsed: number; triesAllowed: number; canOverride: boolean; onOverride: () => void; count: number };

// The note, fading in afresh at each wrong try
export function GateNote({ triesUsed, triesAllowed, canOverride, onOverride, count }: GateNoteProps) {
  const styles = useStyles();
  const colors = useColors();
  const dots = Array.from({ length: triesAllowed }, (_unused, index) => index < triesUsed);
  return (
    <FadeIn key={count} rise={6} style={styles.note}>
      <View style={styles.row} accessible accessibilityLabel={t('gate.triesLeftLabel', { left: Math.max(0, triesAllowed - triesUsed) })}>
        <Text style={styles.text}>{t('gate.tryAgain')}</Text>
        <View style={styles.dots}>
          {dots.map((used, index) => (
            <View key={index} style={[styles.dot, used ? { backgroundColor: colors.jali, borderColor: colors.jali } : { borderColor: colors.border }]} />
          ))}
        </View>
      </View>
      {canOverride && (
        <Pressable onPress={onOverride} style={({ pressed }) => [styles.override, pressed && styles.pressed]} accessibilityRole="button" accessibilityHint={t('gate.saidItRightHint')}>
          <Text style={styles.overrideText}>{t('gate.saidItRight')}</Text>
        </Pressable>
      )}
    </FadeIn>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  note: { alignSelf: 'stretch', marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: colors.fill, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  override: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: colors.accent },
  overrideText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  pressed: { opacity: 0.7 },
}));
