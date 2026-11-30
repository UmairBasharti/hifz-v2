// The daily goal and the daily reminder (O10, owner 2026-11-29: "somewhere more easily to be found"): the same two
// sheets open from the top of Settings and from Progress's ring of today's minutes, with the words both show for them
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { t } from '../i18n';
import { scheduleReminders, setReminders } from '../recitation/reminders';
import { updateSettings, useSettings } from '../recitation/settings';
import { GOAL_MINUTES } from '../recitation/settings-schema';
import { makeStyles, useColors } from '../theme';
import { BottomSheet } from './BottomSheet';
import { TimePicker } from './TimePicker';

// The goal in words: "10 min", or "Off"
export function goalText(minutes: number): string {
  return minutes > 0 ? t('progress.goalMinutes', { count: minutes }) : t('progress.goalOff');
}

// The reminder in words: its time ("7:30 PM"), or "Off"
export function reminderText(on: boolean, hour: number, minute: number): string {
  return on ? new Date(2000, 0, 1, hour, minute).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : t('progress.goalOff');
}

// The daily goal: Off, or 5 to 30 minutes
export function GoalSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const goal = useSettings().dailyGoalMinutes;
  return (
    <BottomSheet label={t('progress.dailyGoal')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('progress.dailyGoal')}</Text>
      <View style={styles.chips}>
        {GOAL_MINUTES.map((choice) => (
          <Chip key={choice} label={goalText(choice)} chosen={choice === goal} onPress={() => updateSettings({ dailyGoalMinutes: choice })} />
        ))}
      </View>
      <DoneButton onPress={onClose} />
    </BottomSheet>
  );
}

// The daily reminder: on or off (the phone asks for permission the first time), and its time, typed or stepped; the
// sheet rises above the keyboard while a number is typed
export function ReminderSheet({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const settings = useSettings();
  const [refused, setRefused] = useState(false);
  const change = async (on: boolean) => setRefused(!(await setReminders(on)));
  const chooseTime = (hour: number, minute: number) => {
    updateSettings({ reminderHour: hour, reminderMinute: minute });
    void scheduleReminders();
  };
  return (
    <BottomSheet label={t('progress.reminder')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('progress.reminder')}</Text>
      <View style={styles.switchRow}>
        <Text style={styles.switchText}>{t('progress.reminderOn')}</Text>
        <Switch value={settings.reminders} onValueChange={(on) => void change(on)} trackColor={{ true: colors.accent, false: colors.border }} />
      </View>
      {refused && <Text style={styles.detail}>{t('progress.reminderRefused')}</Text>}
      {settings.reminders && <TimePicker hour={settings.reminderHour} minute={settings.reminderMinute} onChange={chooseTime} />}
      <Text style={styles.detail}>{t('progress.reminderNote')}</Text>
      <DoneButton onPress={onClose} />
    </BottomSheet>
  );
}

// The big Done at the foot of a sheet
function DoneButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.done, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.doneText}>{t('readSettings.done')}</Text>
    </Pressable>
  );
}

// A small choice pill
function Chip({ label, chosen, onPress }: { label: string; chosen: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, chosen && styles.chipChosen]} accessibilityRole="radio" accessibilityState={{ selected: chosen }}>
      <Text style={[styles.chipText, chosen && styles.chipTextChosen]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 12 },
  detail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.fill },
  chipChosen: { backgroundColor: colors.accent },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  chipTextChosen: { color: colors.onAccent },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  switchText: { fontSize: 17, color: colors.ink },
  done: { alignItems: 'center', paddingVertical: 14, borderRadius: 26, backgroundColor: colors.accent, marginTop: 14 },
  doneText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  pressed: { opacity: 0.8 },
}));
