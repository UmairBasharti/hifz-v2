// A time of day (owner, 2026-11-29: the reminder needs any time, and typed, not only tapped). The time shown large, its
// hour and minutes each a box to tap and type into (the keyboard opens with the number selected), AM / PM beside it;
// under it big − / + buttons for the hour and the minutes (5 minutes a step). No native picker, so no library added
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { t } from '../i18n';
import { makeStyles, useColors } from '../theme';

const MINUTE_STEP = 5;

type TimePickerProps = { hour: number; minute: number; onChange: (hour: number, minute: number) => void };

// The picker: the time to type, AM / PM, and a stepper each for the hour and the minutes
export function TimePicker({ hour, minute, onChange }: TimePickerProps) {
  const styles = useStyles();
  const pm = hour >= 12;
  return (
    <View style={styles.box}>
      <View style={styles.timeRow}>
        <TypedNumber value={hour % 12 === 0 ? 12 : hour % 12} min={1} max={12} label={t('time.hourField')} onType={(typed) => onChange((typed % 12) + (pm ? 12 : 0), minute)} />
        <Text style={styles.colon}>:</Text>
        <TypedNumber value={minute} min={0} max={59} twoDigits label={t('time.minuteField')} onType={(typed) => onChange(hour, typed)} />
        <View style={styles.halves}>
          <HalfButton label={t('time.am')} chosen={!pm} onPress={() => onChange(hour % 12, minute)} />
          <HalfButton label={t('time.pm')} chosen={pm} onPress={() => onChange((hour % 12) + 12, minute)} />
        </View>
      </View>
      <Text style={styles.hint}>{t('time.typeHint')}</Text>
      <View style={styles.steppers}>
        <Stepper label={t('time.hour')} onLess={() => onChange((hour + 23) % 24, minute)} onMore={() => onChange((hour + 1) % 24, minute)} />
        <Stepper label={t('time.minutes')} onLess={() => onChange(hour, (minute + 60 - MINUTE_STEP) % 60)} onMore={() => onChange(hour, (minute + MINUTE_STEP) % 60)} />
      </View>
    </View>
  );
}

// One number of the time: tap it and type. A number in range counts at once; when the keyboard closes, the box shows the
// time's number again (an empty box or one out of range changes nothing)
function TypedNumber({ value, min, max, twoDigits = false, label, onType }: { value: number; min: number; max: number; twoDigits?: boolean; label: string; onType: (typed: number) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const shown = twoDigits ? String(value).padStart(2, '0') : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const changeText = (typed: string) => {
    const digits = typed.replace(/[^0-9]/g, '');
    setText(digits);
    const number = Number(digits);
    if (digits !== '' && number >= min && number <= max) onType(number);
  };
  return (
    <TextInput
      value={text}
      onChangeText={changeText}
      onBlur={() => setText(shown)}
      keyboardType="number-pad"
      returnKeyType="done"
      maxLength={2}
      selectTextOnFocus
      selectionColor={colors.accentSoft}
      cursorColor={colors.accent}
      allowFontScaling={false}
      accessibilityLabel={label}
      style={styles.number}
    />
  );
}

// AM or PM, the one in use filled
function HalfButton({ label, chosen, onPress }: { label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.half, chosen && styles.halfChosen]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <Text style={[styles.halfText, chosen && styles.halfTextChosen]}>{label}</Text>
    </Pressable>
  );
}

// − label +
function Stepper({ label, onLess, onMore }: { label: string; onLess: () => void; onMore: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.stepper}>
      <Pressable onPress={onLess} style={({ pressed }) => [styles.step, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('time.less', { what: label })}>
        <Ionicons name="remove" size={24} color={colors.accent} />
      </Pressable>
      <Text style={styles.stepLabel}>{label}</Text>
      <Pressable onPress={onMore} style={({ pressed }) => [styles.step, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('time.more', { what: label })}>
        <Ionicons name="add" size={24} color={colors.accent} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  box: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { width: 72, height: 60, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, textAlign: 'center', fontSize: 30, fontWeight: '700', color: colors.ink, padding: 0 },
  colon: { fontSize: 30, fontWeight: '700', color: colors.ink },
  halves: { gap: 4, marginLeft: 8 },
  half: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: colors.fill },
  halfChosen: { backgroundColor: colors.accent },
  halfText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  halfTextChosen: { color: colors.onAccent },
  hint: { fontSize: 13, color: colors.textSecondary },
  steppers: { flexDirection: 'row', gap: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, borderRadius: 28, backgroundColor: colors.fill },
  step: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  stepLabel: { fontSize: 15, fontWeight: '600', color: colors.ink, minWidth: 58, textAlign: 'center' },
  pressed: { opacity: 0.7 },
}));
