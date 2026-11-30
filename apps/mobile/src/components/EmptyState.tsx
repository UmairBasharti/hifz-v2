// What a screen or a list shows while it has nothing yet (G5, owner 2026-11-30: "empty states everywhere"): a small
// picture, one friendly line and at most one button, never a blank space. Large in a screen's own place (Progress
// before any recitation, Search before anything was searched), small inside a card or a list
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { makeStyles, useColors } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

type EmptyStateProps = {
  icon: IconName;
  text: string;
  button?: { label: string; icon?: IconName; onPress: () => void };
  small?: boolean;
};

// The picture, the line and the button
export function EmptyState({ icon, text, button, small = false }: EmptyStateProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.box, small && styles.boxSmall]}>
      <View style={[styles.picture, small && styles.pictureSmall]}>
        <Ionicons name={icon} size={small ? 22 : 34} color={colors.accent} />
      </View>
      <Text style={[styles.text, small && styles.textSmall]}>{text}</Text>
      {button !== undefined && (
        <Pressable onPress={button.onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
          {button.icon !== undefined && <Ionicons name={button.icon} size={20} color={colors.onAccent} />}
          <Text style={styles.buttonText} numberOfLines={1}>{button.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  box: { alignItems: 'center', gap: 12, paddingVertical: 24, paddingHorizontal: 16 },
  boxSmall: { flexDirection: 'row', gap: 12, paddingVertical: 10, paddingHorizontal: 4 },
  picture: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  pictureSmall: { width: 40, height: 40, borderRadius: 20 },
  text: { fontSize: 16, lineHeight: 23, color: colors.ink, textAlign: 'center' },
  textSmall: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'left' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', height: 50, borderRadius: 25, backgroundColor: colors.accent },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  pressed: { opacity: 0.85 },
}));
