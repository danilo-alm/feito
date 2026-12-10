"use client";

export type SystemNotification = {
  title: string;
  body: string;
  /** Replaces an earlier notification with the same tag instead of piling up. */
  tag: string;
  /** Runs when the person clicks the notification, where the platform reports it. */
  onClick?: () => void;
};

type NotificationConfig = {
  /** Shows a system notification. Returns false when the system does not allow one. */
  notify: (notification: SystemNotification) => Promise<boolean>;
  /** Whether the system currently allows notifications from Feito. */
  allowed: () => Promise<boolean>;
  /** Asks to show notifications, on a click of the person. */
  requestPermission: () => Promise<void>;
};

const webNotifications: NotificationConfig = {
  notify: async ({ title, body, tag, onClick }) => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    const notification = new Notification(title, { body, tag });
    if (onClick) notification.onclick = () => {
      window.focus();
      notification.close();
      onClick();
    };
    return true;
  },
  allowed: async () => typeof Notification !== "undefined" && Notification.permission === "granted",
  requestPermission: async () => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
  },
};

let config: NotificationConfig = webNotifications;

/** The desktop app sends notifications through the system instead of the web API. */
export function configureNotifications(next: NotificationConfig) {
  config = next;
}

export const notifySystem = (notification: SystemNotification) => config.notify(notification).catch(() => false);
export const notificationsAllowed = () => config.allowed().catch(() => false);
export const requestNotifications = () => config.requestPermission().catch(() => undefined);
