import { Temporal } from "@js-temporal/polyfill";
import type { Locale } from "../types";

export const defaultLocale = "en" as const;

export const defaultPreferences = { timezone: "America/Maceio", theme: "system", locale: defaultLocale } as const;

/** Preferences chosen when the workspace is created. */
export type InitialPreferences = { locale: Locale; timezone: string };
export const initialPreferences: InitialPreferences = { locale: defaultLocale, timezone: defaultPreferences.timezone };

export function referenceDate(timezone: string, now = Temporal.Now.instant()): string {
  return now.toZonedDateTimeISO(timezone).toPlainDate().toString();
}
