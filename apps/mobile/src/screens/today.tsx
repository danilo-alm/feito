import { useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { TodayView } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { agendaTime, shortDate } from "@feito/ui/client/dates";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useDeviceSettings } from "../data/device-settings";
import { useOpenTask, useStack } from "../navigation";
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
  const showGreeting = useDeviceSettings().greeting;
  const stack = useStack();
  const [showDone, setShowDone] = useState(false);
  const query = useQuery<TodayView>(`today:${showDone}`, () => api.views.today(showDone));
  // Keeps the open tasks on screen while the read with the completed ones arrives.
  const activeQuery = useQuery<TodayView>(showDone && !query.data ? "today:false" : null, () => api.views.today(false));
  const view = query.data ?? activeQuery.data;
  const done = showDone ? view?.completedToday ?? [] : [];

  // As in the web's mobile header: the button that shows today's completed tasks.
  useLayoutEffect(() => {
    stack.setOptions({
      unstable_headerRightItems: () => [{
        type: "button", label: t("Mostrar concluídas de hoje"), icon: { type: "sfSymbol", name: showDone ? "checkmark.circle.fill" : "checkmark.circle" },
        tintColor: showDone ? colors.accentText : colors.text, selected: showDone, onPress: () => setShowDone((value) => !value),
      }],
    });
  }, [stack, showDone, colors, t]);
  const timed = (view?.today ?? []).filter((task) => agendaTime(task))
    .sort((a, b) => agendaTime(a)!.localeCompare(agendaTime(b)!));
  const untimed = (view?.today ?? []).filter((task) => !agendaTime(task));
  const open = useOpenTask();
  const add = () => app.openSheet({ mode: "create", defaults: { dueDate: view!.referenceDate } });

  return (
    <Page eyebrow={showGreeting ? greeting : undefined} refreshing={query.loading && !!view} onRefresh={() => void query.reload()}>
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
          {done.length > 0 && (
            <TaskGroup title={t("Concluídas hoje")} tasks={done} reference={view.referenceDate} showOrigin onOpen={open} />
          )}
          {!view.overdue.length && !view.today.length && !done.length && (
            <EmptyState title={t("Tudo em dia")}>{t("Nada planejado para hoje.")}</EmptyState>
          )}
        </View>
      )}
    </Page>
  );
}
