import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { TodayView } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { agendaTime, shortDate } from "@feito/ui/client/dates";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask } from "../navigation";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { TaskGroup } from "../ui/task-group";
import { useColors } from "../ui/theme";

const PERIODS = {
  morning: ["Bom dia.", "Bom dia, {0}."],
  afternoon: ["Boa tarde.", "Boa tarde, {0}."],
  night: ["Boa noite.", "Boa noite, {0}."],
} as const;

function useGreeting() {
  const app = useApp();
  const t = useT();
  const timezone = app.me.preferences.timezone;
  const [hour, setHour] = useState(() => hourIn(timezone));
  useEffect(() => {
    const update = () => setHour(hourIn(timezone));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [timezone]);
  const name = greetingName(app.me.preferences);
  const [plain, named] = PERIODS[greetingPeriod(hour)];
  return name ? t(named, [name]) : t(plain);
}

export function TodayScreen() {
  const app = useApp();
  const colors = useColors();
  const t = useT();
  const greeting = useGreeting();
  const query = useQuery<TodayView>("today:false", () => api.views.today(false));
  const view = query.data;
  const timed = (view?.today ?? []).filter((task) => agendaTime(task))
    .sort((a, b) => agendaTime(a)!.localeCompare(agendaTime(b)!));
  const untimed = (view?.today ?? []).filter((task) => !agendaTime(task));
  const open = useOpenTask();
  const add = () => app.openSheet({ mode: "create", defaults: { dueDate: view!.referenceDate } });

  return (
    <Page eyebrow={greeting} refreshing={query.loading && !!view} onRefresh={() => void query.reload()}>
      {!view ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} /> : (
        <View>
          {view.overdue.length > 0 && (
            <TaskGroup title={t("Atrasadas")} tasks={view.overdue} reference={view.referenceDate} showOrigin onOpen={open} />
          )}
          {timed.length > 0 && (
            <TaskGroup title={t("Com horário")} tasks={timed} reference={view.referenceDate} showOrigin onOpen={open} />
          )}
          <TaskGroup title={view.overdue.length || timed.length ? t("Sem horário") : t("Hoje · {0}", [shortDate(view.referenceDate)])}
            tasks={untimed} reference={view.referenceDate} showOrigin addLabel={t("Adicionar tarefa para hoje")} onAdd={add} onOpen={open} />
          {!view.overdue.length && !view.today.length && (
            <EmptyState title={t("Tudo em dia")}>{t("Nada planejado para hoje.")}</EmptyState>
          )}
        </View>
      )}
    </Page>
  );
}
