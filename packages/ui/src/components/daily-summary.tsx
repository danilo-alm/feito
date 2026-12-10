"use client";
import { useEffect, useEffectEvent, useRef } from "react";
import { dailySummary } from "@feito/core/domain/daily-summary";
import { api } from "../client/api";
import { deviceDay, markSent, readSentDay, summaryDue, summaryNotification } from "../client/daily-summary";
import { useDailySummaryEnabled, useDailySummaryHour } from "../client/device-preferences";
import { notificationsAllowed, notifySystem } from "../client/notifications";
import { useRouter } from "../navigation";
import { useApp } from "./app";
import { useT } from "./language";

const CHECK_INTERVAL = 60_000;

/**
 * Sends the day's summary once a day while the app is open: deadlines that passed or end today,
 * overdue tasks and the ones planned for today. A day missed with the app closed goes out at the next
 * opening. The check repeats every minute and on waking, since timers stall while the computer sleeps.
 */
export function DailySummaryNotifier() {
  const t = useT();
  const app = useApp();
  const router = useRouter();
  const enabled = useDailySummaryEnabled();
  const hour = useDailySummaryHour();
  const running = useRef(false);
  const check = useEffectEvent(async () => {
    const now = new Date();
    if (running.current || !summaryDue(now, hour, readSentDay())) return;
    running.current = true;
    try {
      if (!await notificationsAllowed()) return;
      const notification = summaryNotification(dailySummary(await api.views.today(false)), t, app.timeFormat);
      if (notification && !await notifySystem({ ...notification, tag: "feito-daily-summary", onClick: () => router.push("/today") })) return;
      markSent(deviceDay(now));
    } catch {
      // Sem a agenda agora (offline, servidor fora): tenta de novo na próxima verificação.
    } finally {
      running.current = false;
    }
  });
  useEffect(() => {
    if (!enabled) return;
    const run = () => { void check(); };
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    run();
    const timer = window.setInterval(run, CHECK_INTERVAL);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", run);
    window.addEventListener("online", run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", run);
      window.removeEventListener("online", run);
    };
  }, [enabled, hour]);
  return null;
}
