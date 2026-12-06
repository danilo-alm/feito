"use client";
import { useEffect, useState } from "react";
import { greetingName, greetingPeriod, hourIn } from "../client/greeting";
import { useApp } from "./app";
import { IconCheckCircle } from "./icons";
import { useT } from "./language";

const PERIODS = {
  morning: ["Bom dia.", "Bom dia, {0}."],
  afternoon: ["Boa tarde.", "Boa tarde, {0}."],
  night: ["Boa noite.", "Boa noite, {0}."],
} as const;

/** Saudação do Hoje na cara aconchegante, pela hora no fuso da conta. */
export function TodayGreeting() {
  const t = useT();
  const app = useApp();
  const [hour, setHour] = useState(() => hourIn(app.timezone));
  useEffect(() => {
    const update = () => setHour(hourIn(app.timezone));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [app.timezone]);
  const name = greetingName(app.me.preferences);
  const [plain, named] = PERIODS[greetingPeriod(hour)];
  return <p className="greet">{name ? t(named, [name]) : t(plain)}</p>;
}

/** Quantas tarefas faltam hoje, no tom da saudação. */
export function TodayRemaining({ count }: { count: number }) {
  const t = useT();
  return (
    <span className="sub page-count">
      <IconCheckCircle />
      {count === 0 ? t("Tudo feito por hoje. Agora é descansar.") : count === 1 ? t("Falta uma tarefa pra hoje.") : t("Faltam {0} tarefas pra hoje.", [count])}
    </span>
  );
}
