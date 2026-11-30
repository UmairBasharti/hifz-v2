// The round Recite button (UI_UX_SPEC §5.1): a microphone to start, a stop square while listening. While listening, a
// soft ring behind it grows with the voice, so the learner sees the phone hears them; it turns red if the input clips.
// In the slim Dock (the phone on its side) it is smaller, and its ring grows past its place
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native';
import { useLevel } from '../recitation/level';
import type { LevelStore } from '../recitation/level';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';

const BUTTON_SIZE = 72;
const SLIM_SIZE = 54;
// The voice range the ring follows, in dBFS: a quiet room up to loud recitation
const QUIET_DB = -55;
const LOUD_DB = -15;
const RING_GROWTH = 0.5;

type Props = {
  listening: boolean;
  busy: boolean;
  // The microphone level; this button alone follows it, so nothing else re-renders ten times a second
  levels: LevelStore;
  onPress: () => void;
  slim?: boolean;
};

// The button and its level ring
export function MicButton({ listening, busy, levels, onPress, slim = false }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const level = useLevel(levels);
  const ring = useRef(new Animated.Value(0)).current;
  const loudness = listening && level !== null ? loudnessOf(level.rmsDb) : 0;
  useEffect(() => {
    Animated.timing(ring, { toValue: loudness, duration: 120, useNativeDriver: true }).start();
  }, [ring, loudness]);
  // White on the red Stop button in both themes; the accent's own text colour on the mic
  const iconColor = listening ? '#FFFFFF' : colors.onAccent;
  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + RING_GROWTH] });
  const ringColor = level?.clipping ? colors.jali : colors.accentSoft;
  return (
    <View style={slim ? styles.holderSlim : styles.holder}>
      {listening && <Animated.View style={[styles.ring, slim && styles.slim, { backgroundColor: ringColor, transform: [{ scale: ringScale }] }]} />}
      <Pressable
        onPress={onPress}
        disabled={busy}
        style={({ pressed }) => [styles.button, slim && styles.slim, listening && styles.buttonListening, pressed && styles.buttonPressed]}
        accessibilityRole="button"
        accessibilityLabel={t(listening ? 'mic.stop' : 'mic.start')}
      >
        {busy ? <ActivityIndicator color={iconColor} /> : <Ionicons name={listening ? 'stop' : 'mic'} size={listening ? 28 : 34} color={iconColor} />}
      </Pressable>
    </View>
  );
}

// 0 for silence up to 1 for loud recitation
function loudnessOf(rmsDb: number): number {
  const share = (rmsDb - QUIET_DB) / (LOUD_DB - QUIET_DB);
  return Math.min(1, Math.max(0, share));
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  holder: { width: BUTTON_SIZE * (1 + RING_GROWTH), height: BUTTON_SIZE * (1 + RING_GROWTH), alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: BUTTON_SIZE, height: BUTTON_SIZE, borderRadius: BUTTON_SIZE / 2, opacity: 0.55 },
  button: { width: BUTTON_SIZE, height: BUTTON_SIZE, borderRadius: BUTTON_SIZE / 2, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', elevation: 3, shadowColor: '#000000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  holderSlim: { width: SLIM_SIZE, height: SLIM_SIZE, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  slim: { width: SLIM_SIZE, height: SLIM_SIZE, borderRadius: SLIM_SIZE / 2 },
  buttonListening: { backgroundColor: colors.jali },
  buttonPressed: { opacity: 0.9, transform: [{ scale: 0.95 }] },
}));
