import type { Preferences } from "@feito/core/types";

export type GreetingPeriod = "morning" | "afternoon" | "night";

/** Manhã das 5h às 11h, tarde das 12h às 17h, noite no resto. */
export function greetingPeriod(hour: number): GreetingPeriod {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "night";
}

/** Hora atual no fuso da conta. */
export function hourIn(timezone: string, now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", hourCycle: "h23" }).format(now)) % 24;
}

/** Como a saudação chama a pessoa: o apelido ou, sem ele, a primeira palavra do nome. */
export function greetingName(preferences: Pick<Preferences, "displayName" | "nickname">) {
  return preferences.nickname?.trim() || preferences.displayName?.trim().split(/\s+/)[0] || undefined;
}
