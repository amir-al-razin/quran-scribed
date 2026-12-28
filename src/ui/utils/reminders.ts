import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { isNativeAndroid } from './platform';

// Keep ID and channel stable so existing scheduled reminders are updated, not duplicated.
const DAILY_REMINDER_ID = 1001;
const REMINDER_CHANNEL_ID = 'daily-revision';

type AndroidNotificationSchema = LocalNotificationSchema & {
  isExactNotification?: boolean;
  isExactMandatory?: boolean;
};

function parseTime(hhmm: string): { hour: number; minute: number } {
  const [hhRaw, mmRaw] = hhmm.split(':');
  const hour = Math.max(0, Math.min(23, Number(hhRaw) || 7));
  const minute = Math.max(0, Math.min(59, Number(mmRaw) || 0));
  return { hour, minute };
}

async function ensureChannel(): Promise<void> {
  try {
    await LocalNotifications.createChannel({
      id: REMINDER_CHANNEL_ID,
      name: 'Daily revision reminder',
      description: 'Calm daily reminder to practise Quran ayahs from memory',
      importance: 3,
    });
  } catch {
    // Channel creation can fail on older Android versions where channels do not exist.
  }
}

export async function enableDailyReminder(
  reminderTime: string,
  hasPlan = false
): Promise<'enabled' | 'denied' | 'error'> {
  if (!isNativeAndroid()) return 'error';
  try {
    const current = await LocalNotifications.checkPermissions();
    let display = current.display;
    if (display !== 'granted') {
      const requested = await LocalNotifications.requestPermissions();
      display = requested.display;
    }
    if (display !== 'granted') return 'denied';
    await scheduleDailyReminder(reminderTime, hasPlan);
    return 'enabled';
  } catch {
    return 'error';
  }
}

export async function scheduleDailyReminder(reminderTime: string, hasPlan = false): Promise<void> {
  if (!isNativeAndroid()) return;
  const { hour, minute } = parseTime(reminderTime);
  await ensureChannel();
  await LocalNotifications.cancel({ notifications: [{ id: DAILY_REMINDER_ID }] }).catch(() => {});
  const notification: AndroidNotificationSchema = {
    id: DAILY_REMINDER_ID,
    title: 'Quran Scribe',
    // Repeats every day with the same words, so it cannot name the ayahs.
    body: hasPlan ? "Today's ayahs and revision are ready." : 'Time for your daily Quran revision.',
    channelId: REMINDER_CHANNEL_ID,
    smallIcon: 'ic_stat_notification',
    // Use an inexact repeating alarm so Android never redirects the user to
    // the "Alarms & reminders" exact-alarm settings screen.
    isExactNotification: false,
    isExactMandatory: false,
    schedule: {
      on: { hour, minute },
      repeats: true,
      allowWhileIdle: false,
    },
  };
  await LocalNotifications.schedule({
    notifications: [notification],
  });
}

export async function cancelDailyReminder(): Promise<void> {
  if (!isNativeAndroid()) return;
  await LocalNotifications.cancel({ notifications: [{ id: DAILY_REMINDER_ID }] }).catch(() => {});
}

export async function syncDailyReminder(enabled: boolean, reminderTime: string, hasPlan = false): Promise<void> {
  if (!isNativeAndroid()) return;
  if (!enabled) {
    await cancelDailyReminder();
    return;
  }
  try {
    const perms = await LocalNotifications.checkPermissions();
    if (perms.display !== 'granted') return;
    await scheduleDailyReminder(reminderTime, hasPlan);
  } catch {
    // Best-effort sync on startup / time change.
  }
}
