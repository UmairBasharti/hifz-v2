// The controls at the foot of every Quran screen (owner, 2026-11-29: "the controls don't seem consistent, somewhere
// it's something and somewhere other"): the same three places everywhere. A labelled button on each side (an icon in a
// soft circle with its name under it) and one big round button in the middle: the mic on the reader and the
// recitation screen, Play / Pause in the player. With the phone on its side the Dock is one slim row (owner, 2026-11-29,
// as quran.com): each side button an icon and its name side by side, the middle button smaller
import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, useContext } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { makeStyles, useColors } from '../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const SIDE_WIDTH = 96;
const CIRCLE = 48;
export const ROUND_SIZE = 72;
const ROUND_SIZE_SLIM = 54;

// Whether the Dock around a button is the slim row
const SlimDock = createContext(false);

// The row: the left button, the big middle button, the right button (an empty place keeps the middle centred)
export function Dock({ left, middle, right, slim = false }: { left?: ReactNode; middle: ReactNode; right?: ReactNode; slim?: boolean }) {
  const styles = useStyles();
  return (
    <SlimDock.Provider value={slim}>
      <View style={[styles.row, slim && styles.rowSlim]}>
        {left ?? (slim ? null : <View style={styles.side} />)}
        {middle}
        {right ?? (slim ? null : <View style={styles.side} />)}
      </View>
    </SlimDock.Provider>
  );
}

type DockButtonProps = { icon: IconName; label: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string };

// A side button: an icon in a soft circle with its name under it, so nobody has to guess what it does
export function DockButton({ icon, label, onPress, disabled = false, accessibilityLabel }: DockButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const slim = useContext(SlimDock);
  if (slim) {
    return (
      <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={({ pressed }) => [styles.pill, pressed && styles.circlePressed, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}>
        <Ionicons name={icon} size={22} color={colors.accent} />
        <Text style={styles.label} numberOfLines={1}>{label}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} style={[styles.side, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}>
      {({ pressed }) => (
        <>
          <View style={[styles.circle, pressed && styles.circlePressed]}>
            <Ionicons name={icon} size={24} color={colors.accent} />
          </View>
          <Text style={styles.label} numberOfLines={1}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

type DockRoundProps = { icon: IconName; onPress: () => void; accessibilityLabel: string; busy?: boolean };

// The big round button in the middle: Play / Pause, or a mic that opens a recitation (the recitation screen's own mic,
// with its sound ring, is the same size)
export function DockRound({ icon, onPress, accessibilityLabel, busy = false }: DockRoundProps) {
  const styles = useStyles();
  const colors = useColors();
  const slim = useContext(SlimDock);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.round, slim && styles.roundSlim, pressed && styles.roundPressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      {busy ? <ActivityIndicator color={colors.onAccent} /> : <Ionicons name={icon} size={32} color={colors.onAccent} style={icon === 'play' && styles.playNudge} />}
    </Pressable>
  );
}

// The few words above the buttons: what the middle button does, or where the qari is
export function DockStatus({ text, strong = false }: { text: string; strong?: boolean }) {
  const styles = useStyles();
  return <Text style={[styles.status, strong && styles.statusStrong]} numberOfLines={1}>{text}</Text>;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 12 },
  rowSlim: { justifyContent: 'center', alignSelf: 'center', gap: 14, paddingHorizontal: 0 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 16, borderRadius: 23, backgroundColor: colors.fill },
  side: { width: SIDE_WIDTH, alignItems: 'center', gap: 6, paddingVertical: 4 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  circlePressed: { backgroundColor: colors.accentSoft },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  disabled: { opacity: 0.35 },
  round: { width: ROUND_SIZE, height: ROUND_SIZE, borderRadius: ROUND_SIZE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent, elevation: 3, shadowColor: '#000000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  roundSlim: { width: ROUND_SIZE_SLIM, height: ROUND_SIZE_SLIM, borderRadius: ROUND_SIZE_SLIM / 2 },
  roundPressed: { opacity: 0.85 },
  playNudge: { marginLeft: 4 },
  status: { alignSelf: 'center', fontSize: 15, color: colors.textSecondary, marginBottom: 2 },
  statusStrong: { fontWeight: '700', color: colors.accent },
}));
