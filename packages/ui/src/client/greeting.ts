import { useEffect, useState } from "react";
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

const GREETINGS: Record<GreetingPeriod, readonly [plain: string, named: string]> = {
  morning: ["Bom dia.", "Bom dia, {0}."],
  afternoon: ["Boa tarde.", "Boa tarde, {0}."],
  night: ["Boa noite.", "Boa noite, {0}."],
};

type Translate = (message: string, values?: readonly (string | number | null | undefined)[]) => string;

/** A saudação do período, com o nome quando houver. */
export function greetingText(period: GreetingPeriod, name: string | undefined, t: Translate) {
  const [plain, named] = GREETINGS[period];
  return name ? t(named, [name]) : t(plain);
}

/** A saudação do Hoje, refeita a cada minuto para acompanhar a hora no fuso da conta. */
export function useGreeting(timezone: string, preferences: Pick<Preferences, "displayName" | "nickname">, t: Translate) {
  const [hour, setHour] = useState(() => hourIn(timezone));
  useEffect(() => {
    const update = () => setHour(hourIn(timezone));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [timezone]);
  return greetingText(greetingPeriod(hour), greetingName(preferences), t);
}
