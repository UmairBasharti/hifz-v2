// Choosing which ayahs of the surah to recite (UI_UX_SPEC §3, range picker), the From – To tab of the picker: two rows,
// "From" and "To", each with large − / + buttons around a number that can also be tapped and typed (owner, 2026-11-20:
// quicker in a long surah), and one Start button. Big targets, so a child or an older reader can set it
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { AyahRange } from '../recitation/controller';
import { t, tn } from '../i18n';
import { makeStyles, useColors } from '../theme';

type Props = {
  ayahCount: number;
  range: AyahRange;
  onStart: (range: AyahRange) => void;
};

// The two rows and Start
export function RangePicker({ ayahCount, range, onStart }: Props) {
  const styles = useStyles();
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const changeFrom = (value: number) => {
    setFrom(value);
    if (to < value) setTo(value);
  };
  const changeTo = (value: number) => {
    setTo(value);
    if (from > value) setFrom(value);
  };
  // A typed From after To (or To before From) is fine: the range is put in order when it starts
  const first = Math.min(from, to);
  const last = Math.max(from, to);
  const whole = first === 1 && last === ayahCount;
  return (
      <View style={styles.content}>
        <View>
          <Text style={styles.title}>{t('range.title')}</Text>
          <Text style={styles.help}>{t('range.help')}</Text>
        </View>
        <Stepper label={t('range.from')} value={from} min={1} max={ayahCount} onStep={changeFrom} onType={setFrom} />
        <Stepper label={t('range.to')} value={to} min={1} max={ayahCount} onStep={changeTo} onType={setTo} />
        {!whole && (
          <Pressable onPress={() => { setFrom(1); setTo(ayahCount); }} style={styles.wholeLink} hitSlop={8}>
            <Text style={styles.wholeText}>{t('range.whole', { ayahs: tn('place.ayahs', ayahCount) })}</Text>
          </Pressable>
        )}
        <View style={styles.buttons}>
          <Pressable onPress={() => onStart({ from: first, to: last })} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
            <Text style={styles.primaryText}>{first === last ? t('range.reciteOne', { ayah: first }) : t('range.reciteMany', { from: first, to: last })}</Text>
          </Pressable>
        </View>
      </View>
  );
}

type StepperProps = { label: string; value: number; min: number; max: number; onStep: (value: number) => void; onType: (value: number) => void };

// One row: its name, then − number + with buttons that stop at the ends; the number can be typed
function Stepper({ label, value, min, max, onStep, onType }: StepperProps) {
  const styles = useStyles();
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperControls}>
        <StepButton icon="remove" disabled={value <= min} onPress={() => onStep(value - 1)} label={t('range.fewer', { label })} />
        <NumberField label={label} value={value} min={min} max={max} onType={onType} />
        <StepButton icon="add" disabled={value >= max} onPress={() => onStep(value + 1)} label={t('range.more', { label })} />
      </View>
    </View>
  );
}

// The number itself: tap it and the keyboard opens with the number selected, so typing replaces it. A number inside
// the surah counts at once; when the keyboard closes, a number past the last ayah becomes the last ayah, and an empty
// box or 0 goes back to the last good number
function NumberField({ label, value, min, max, onType }: { label: string; value: number; min: number; max: number; onType: (value: number) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  const changeText = (typed: string) => {
    const digits = typed.replace(/[^0-9]/g, '');
    setText(digits);
    const number = Number(digits);
    if (digits !== '' && number >= min && number <= max) onType(number);
  };
  const finishTyping = () => {
    if (Number(text) > max) onType(max);
    setText(String(Number(text) > max ? max : value));
  };
  return (
    <TextInput
      value={text}
      onChangeText={changeText}
      onBlur={finishTyping}
      keyboardType="number-pad"
      returnKeyType="done"
      maxLength={String(max).length}
      selectTextOnFocus
      selectionColor={colors.accentSoft}
      cursorColor={colors.accent}
      allowFontScaling={false}
      accessibilityLabel={t('range.fieldLabel', { label, min, max })}
      style={styles.stepperValue}
    />
  );
}

// A round − or + button
function StepButton({ icon, disabled, onPress, label }: { icon: 'add' | 'remove'; disabled: boolean; onPress: () => void; label: string }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.stepButton, disabled && styles.disabled, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      <Ionicons name={icon} size={24} color={colors.ink} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  content: { gap: 16 },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink },
  help: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperLabel: { fontSize: 16, color: colors.ink },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepperValue: { width: 72, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, textAlign: 'center', fontSize: 20, fontWeight: '600', color: colors.ink, padding: 0 },
  stepButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
  wholeLink: { alignSelf: 'flex-start' },
  wholeText: { fontSize: 14, color: colors.accent, fontWeight: '600' },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primary: { flex: 1, alignItems: 'center', paddingVertical: 13, borderRadius: 24, backgroundColor: colors.accent },
  primaryText: { fontSize: 16, fontWeight: '600', color: colors.onAccent },
  pressed: { opacity: 0.85 },
}));
