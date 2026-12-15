import * as Notifications from "expo-notifications";
import { useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";
import type { Navigation, TimeFormat, TodayView } from "@feito/core/types";
import { dailySummary } from "@feito/core/domain/daily-summary";
import { api } from "@feito/ui/client/api";
import { addDays } from "@feito/ui/client/dates";
import { summaryNotification } from "@feito/ui/client/daily-summary";
import type { useT } from "../ui/i18n";
import { useDeviceSettings } from "./device-settings";

const ID = "feito-daily-summary";

// With the app open at the hour, the summary still shows as a banner, as on the web.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Asks once for permission to notify; false when the person said no. */
export async function allowNotifications() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } })).granted;
}

/**
 * The day's summary as on the web, but scheduled by the system: iOS stops the app in the background,
 * so the next summary is a local notification with what that day holds as of now. It is rebuilt whenever
 * the tasks change and when the app returns to the front, so the text follows the list.
 */
export function useDailySummary(nav: Navigation | undefined, t: ReturnType<typeof useT>, timeFormat: TimeFormat) {
  const { dailySummary: enabled, dailySummaryHour: hour } = useDeviceSettings();
  const schedule = useEffectEvent(async () => {
    await Notifications.cancelScheduledNotificationAsync(ID).catch(() => undefined);
    if (!enabled || !(await Notifications.getPermissionsAsync()).granted) return;
    const now = new Date();
    const at = new Date(now);
    at.setHours(hour, 0, 0, 0);
    const tomorrow = at <= now;
    if (tomorrow) at.setDate(at.getDate() + 1);
    const today = await api.views.today(false);
    let view: Pick<TodayView, "referenceDate" | "overdue" | "today"> = today;
    if (tomorrow) {
      // What is still open today becomes overdue tomorrow, beside what is planned for tomorrow.
      const date = addDays(today.referenceDate, 1);
      const upcoming = await api.views.upcoming(date);
      view = { referenceDate: date, overdue: [...today.overdue, ...today.today], today: upcoming.days.find((day) => day.date === date)?.tasks ?? [] };
    }
    const content = summaryNotification(dailySummary(view), t, timeFormat);
    if (!content) return;
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title: content.title, body: content.body, sound: "default" },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  });
  useEffect(() => {
    void schedule().catch(() => undefined);
  }, [enabled, hour, nav]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void schedule().catch(() => undefined);
    });
    return () => subscription.remove();
  }, []);
}
