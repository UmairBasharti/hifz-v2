// Gentle vibration while reciting (UI_UX_SPEC §2.4), when the learner has it on: one soft buzz on a possible slip. There
// is no tick per word: the microphone heard the phone vibrate, in "Listen to yourself" and in what the model hears
// (owner, 2026-11-20). A phone without a vibration motor simply stays still
import * as Haptics from 'expo-haptics';
import { currentSettings } from './settings';

// A soft buzz: a possible slip was marked
// A different word: the strongest standard buzz (three firm pulses), the "buzzer" a teacher's tap would be. Never a
// sound: the microphone would hear it and take it for recitation
export function buzzForDifferentWord(): void {
  if (currentSettings().vibration) void vibrate(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}

export function buzzForSlip(): void {
  if (currentSettings().vibration) void vibrate(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}

// Runs one vibration; vibration is a nicety, so a failure never interrupts the recitation
async function vibrate(pattern: () => Promise<void>): Promise<void> {
  try {
    await pattern();
  } catch {
    // No motor, or vibration turned off in the phone's settings
  }
}
