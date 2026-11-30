// The Strict ending (O5, ALIGNMENT_ENGINE §11.4): in Strict, a wrong try right after a luqma ends the session gently.
// Never "failed": a calm picture, one short sentence, and three big buttons, Listen to the part, Read it, Try again
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';

type NeedsPracticeProps = { onListen: () => void; onRead: () => void; onTryAgain: () => void };

// The screen's content, in place of the summary
export function NeedsPractice({ onListen, onRead, onTryAgain }: NeedsPracticeProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.box}>
      <View style={styles.picture}>
        <Ionicons name="leaf-outline" size={44} color={colors.accent} />
      </View>
      <Text style={styles.title} accessibilityRole="header">{t('practice.title')}</Text>
      <Text style={styles.body}>{t('practice.body')}</Text>
      <View style={styles.buttons}>
        <BigButton icon="play-outline" label={t('practice.listen')} onPress={onListen} />
        <BigButton icon="book-outline" label={t('practice.read')} onPress={onRead} />
        <BigButton icon="refresh" label={t('practice.tryAgain')} onPress={onTryAgain} primary />
      </View>
    </View>
  );
}

// One wide button with its icon
function BigButton({ icon, label, onPress, primary = false }: { icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; primary?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={primary ? colors.onAccent : colors.accent} />
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  box: { alignSelf: 'stretch', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 12 },
  picture: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  body: { fontSize: 16, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: 10, marginTop: 6 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 15, borderRadius: 28, backgroundColor: colors.fill },
  primary: { backgroundColor: colors.accent },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.accent },
  primaryText: { color: colors.onAccent },
  pressed: { opacity: 0.85 },
}));
