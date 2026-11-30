// Gentle daily reminders (O10, MASTER_PLAN 4.9): encouraging, never guilt-tripping. Turned on from Progress, which is
// when the phone asks for permission to show notifications (never at launch). The next three days' reminders are set
// at the chosen hour, today's only when it is still to come and today was not practised yet; they are set again at
// every start and after every session, so a day already practised is skipped. Nothing leaves the phone. Redone
// 2026-11-30 (owner, seeing one: "can we improve it?"): the title says what is waiting instead of the app's name again,
// the words are plain (no "Sabaq"), and a tap opens that part ready to recite (app/_layout.tsx)
import * as Notifications from 'expo-notifications';
import { localDay } from '../progress/progress-model';
import { currentProgress } from '../progress/store';
import { partLink, partPlace, planFor, planParts } from '../progress/today-plan';
import { nextPart } from '../progress/tutor';
import { t, tn } from '../i18n';
import type { PlainKey } from '../i18n';
import { currentSettings, updateSettings } from './settings';

const CHANNEL = 'reminders';
const DAYS_AHEAD = 3;
// A few kind sentences, one per day in turn, when today's plan has nothing waiting
const MESSAGES: PlainKey[] = ['reminder.second', 'reminder.third', 'reminder.fourth'];

// Turns reminders on (asking for permission the first time) or off; false when the phone refused
export async function setReminders(on: boolean): Promise<boolean> {
  if (!on) {
    updateSettings({ reminders: false });
    await Notifications.cancelAllScheduledNotificationsAsync();
    return true;
  }
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return false;
  updateSettings({ reminders: true });
  await scheduleReminders();
  return true;
}

// Sets the next days' reminders again from the settings and today's practice; a phone that refuses only means no
// reminder
export async function scheduleReminders(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    const settings = currentSettings();
    if (!settings.reminders) return;
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('reminder.channel'), importance: Notifications.AndroidImportance.DEFAULT });
    for (const at of reminderTimes(settings.reminderHour, settings.reminderMinute, Date.now(), currentProgress().days.includes(localDay(Date.now())))) {
      await Notifications.scheduleNotificationAsync({
        content: reminderContent(at.getDate()),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
  } catch (error) {
    console.warn(`Setting the reminders failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// What a reminder says, and the part its tap opens: today's next part in plain words ("Your new lesson is ready",
// "An-Nas 1–3, then 1 more part. Tap to start."), or a kind sentence when nothing is waiting
function reminderContent(dayOfMonth: number): Notifications.NotificationContentInput {
  const plan = planFor(currentProgress(), currentSettings());
  const next = nextPart(plan);
  if (next === null) return { title: t('reminder.kindTitle'), body: t(MESSAGES[dayOfMonth % MESSAGES.length] ?? 'reminder.second') };
  const others = planParts(plan).filter((part) => !part.done && part !== next).length;
  const place = partPlace(next);
  return {
    title: t(next.kind === 'sabaq' ? 'reminder.lessonTitle' : 'reminder.revisionTitle'),
    body: others === 0 ? t('reminder.partOnly', { place }) : tn('reminder.partAndMore', others, { place }),
    data: { url: partLink(next, { startNow: false }) },
  };
}

// When the next reminders go off: at the time on each of the next days, today too when the hour is still to come and
// today was not practised
function reminderTimes(hour: number, minute: number, now: number, practisedToday: boolean): Date[] {
  const times: Date[] = [];
  for (let dayOffset = 0; dayOffset <= DAYS_AHEAD; dayOffset++) {
    const at = new Date(now);
    at.setDate(at.getDate() + dayOffset);
    at.setHours(hour, minute, 0, 0);
    const today = dayOffset === 0;
    if (today && (practisedToday || at.getTime() <= now)) continue;
    if (times.length < DAYS_AHEAD) times.push(at);
  }
  return times;
}
