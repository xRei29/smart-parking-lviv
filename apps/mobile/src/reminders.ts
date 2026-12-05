import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { formatTime, type ParkingSession } from "@smart-parking/shared";
import i18n from "./i18n";
import { remindersFor } from "./lib/reminders";

const CHANNEL = "parking";
/** The category of the reminders: it gives the notification its two buttons. */
export const REMINDER_CATEGORY = "session";
/** The identifier of the "I have left" button of a reminder. */
export const ACTION_LEFT = "left";

// A reminder that arrives while the app is open is still shown as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let ready: Promise<boolean> | null = null;

/** Asks once for the permission and makes the Android channel; false = the user said no. */
function prepare(): Promise<boolean> {
  ready ??= (async () => {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: i18n.t("reminders.channel"),
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    // The buttons open the app (the server must be asked), so they need no background work.
    await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
      {
        identifier: ACTION_LEFT,
        buttonTitle: i18n.t("reminders.actionLeft"),
        options: { opensAppToForeground: true },
      },
      {
        identifier: "extend",
        buttonTitle: i18n.t("reminders.actionExtend"),
        options: { opensAppToForeground: true },
      },
    ]).catch(() => undefined);
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    return (await Notifications.requestPermissionsAsync()).granted;
  })().catch(() => false);
  return ready;
}

/**
 * Makes the phone's planned reminders match the active sessions: 10 minutes before the paid
 * time ends and at the end. Works without the server and without internet; after an extension
 * or a stop the old reminders are replaced or removed.
 */
export async function syncReminders(sessions: ParkingSession[]): Promise<void> {
  if (!(await prepare())) return;
  const planned = await Notifications.getAllScheduledNotificationsAsync();
  const wanted = sessions.flatMap((session) =>
    remindersFor(session, new Date()).map((reminder) => ({ reminder, session })),
  );
  const wantedIds = new Set(wanted.map((w) => `${w.reminder.id}@${w.reminder.at.getTime()}`));

  // remove what is no longer needed (a stopped session, or an old end time)
  for (const item of planned) {
    if (!wantedIds.has(item.identifier)) {
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  }
  const have = new Set(planned.map((item) => item.identifier));
  for (const { reminder, session } of wanted) {
    const identifier = `${reminder.id}@${reminder.at.getTime()}`;
    if (have.has(identifier)) continue;
    const site = session.site.address ?? session.site.name;
    const time = formatTime(session.paidUntil);
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: i18n.t(
          reminder.kind === "expiring" ? "reminders.expiringTitle" : "reminders.expiredTitle",
        ),
        body: i18n.t(
          reminder.kind === "expiring" ? "reminders.expiringBody" : "reminders.expiredBody",
          {
            site,
            time,
          },
        ),
        categoryIdentifier: REMINDER_CATEGORY,
        data: { url: "/(tabs)/session", sessionId: session.id },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: reminder.at,
        channelId: CHANNEL,
      },
    });
  }
}
