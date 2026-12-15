import { SymbolView, type SFSymbol } from "expo-symbols";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { agendaDate } from "@feito/core/domain/product";
import type { ProjectPage, TaskItem } from "@feito/core/types";
import { addDays, agendaTime, longDate, monthHeading, weekday, weekHead } from "@feito/ui/client/dates";
import { useApp } from "../app-context";
import { useT } from "./i18n";
import { TaskGroup } from "./task-group";
import { Text } from "./text";
import { fonts, priorityColor, useColors } from "./theme";

/** Sunday of the week that holds the date, as `calendarWeekStart` on the web. */
const weekStart = (date: string) => addDays(date, -weekday(date));

/** Untimed first (by priority), then timed in order, as `calendarOrder` on the web. */
function calendarOrder(a: TaskItem, b: TaskItem) {
  const [left, right] = [agendaTime(a), agendaTime(b)];
  if (!left !== !right) return left ? 1 : -1;
  if (left && right && left !== right) return left < right ? -1 : 1;
  if (a.status !== b.status) return a.status === "active" ? -1 : 1;
  return a.priority - b.priority;
}

/**
 * A project in Calendário on a phone, as the web's `MobileCalendar`: the week, a dot for each task on
 * its day, and the chosen day's tasks below, untimed first. The overdue ones wait in a group of their own.
 */
export function ProjectCalendar({ page, archived, onOpen }: { page: ProjectPage; archived: boolean; onOpen: (task: TaskItem) => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const reference = page.referenceDate;
  const [start, setStart] = useState(() => weekStart(reference));
  const [picked, setPicked] = useState<string | null>(null);
  const dates = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(start, index)), [start]);
  const selected = picked && dates.includes(picked) ? picked : dates.includes(reference) ? reference : dates[0]!;
  const byDate = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const task of page.tasks) {
      const date = agendaDate(task);
      if (!date) continue;
      map.set(date, [...map.get(date) ?? [], task]);
    }
    for (const day of map.values()) day.sort(calendarOrder);
    return map;
  }, [page.tasks]);
  const overdue = archived ? [] : page.tasks.filter((task) => task.overdue && task.status === "active");
  const heads = weekHead();
  const move = (step: number) => { setStart(addDays(start, step * 7)); setPicked(null); };
  const add = archived ? undefined
    : () => app.openSheet({ mode: "create", defaults: { projectId: page.project.id, sectionId: null, dueDate: selected } });

  return (
    <View>
      <View style={styles.bar}>
        <Text style={[styles.month, { color: colors.text }]} accessibilityRole="header" accessibilityLiveRegion="polite">
          {monthHeading(start, false)} <Text style={{ color: colors.text2 }}>{start.slice(0, 4)}</Text>
        </Text>
        <View style={styles.nav}>
          <NavButton icon="chevron.left" label={t("Semana anterior")} onPress={() => move(-1)} />
          <Pressable onPress={() => { setStart(weekStart(reference)); setPicked(null); }} accessibilityRole="button" hitSlop={6}
            style={({ pressed }) => [styles.today, { borderColor: colors.line }, pressed && { backgroundColor: colors.hover }]}>
            <Text style={[styles.todayText, { color: colors.text }]}>{t("Hoje")}</Text>
          </Pressable>
          <NavButton icon="chevron.right" label={t("Próxima semana")} onPress={() => move(1)} />
        </View>
      </View>

      <View style={styles.week}>
        {dates.map((date) => {
          const tasks = byDate.get(date) ?? [];
          const dots = tasks.filter((task) => task.status === "active").slice(0, 3);
          const isSelected = date === selected;
          const isToday = date === reference;
          return (
            <Pressable key={date} onPress={() => setPicked(date)} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
              accessibilityLabel={t("{0}, {1} tarefas", [longDate(date), tasks.length])} style={styles.day}>
              <Text style={[styles.dow, { color: colors.text2 }]}>{heads[weekday(date)]}</Text>
              <View style={[styles.number, isSelected && { backgroundColor: isToday ? colors.accent : colors.text }]}>
                <Text style={[styles.numberText, { color: isSelected ? colors.bg : isToday ? colors.accentText : colors.text }]}>
                  {Number(date.slice(8))}
                </Text>
              </View>
              <View style={styles.dots}>
                {dots.map((task) => <View key={task.id} style={[styles.dot, { backgroundColor: priorityColor(colors, task.priority) }]} />)}
              </View>
            </Pressable>
          );
        })}
      </View>

      {overdue.length > 0 && (
        <TaskGroup title={t("Atrasadas")} tasks={overdue} reference={reference} onOpen={onOpen} />
      )}
      <TaskGroup key={selected} title={longDate(selected)} tasks={byDate.get(selected) ?? []} reference={reference} timeOnly
        addLabel={t("Adicionar tarefa em {0}", [longDate(selected)])} onAdd={add} onOpen={onOpen}
        empty={<Text style={[styles.empty, { color: colors.text2 }]}>{t("Nenhuma tarefa neste dia.")}</Text>} />
    </View>
  );
}

function NavButton({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
      style={({ pressed }) => [styles.navButton, pressed && { backgroundColor: colors.hover }]}>
      <SymbolView name={icon} size={16} weight="semibold" tintColor={colors.text2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8, paddingHorizontal: 4 },
  month: { fontFamily: fonts.semibold, fontSize: 18 },
  nav: { flexDirection: "row", alignItems: "center", gap: 4 },
  navButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  today: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  todayText: { fontFamily: fonts.semibold, fontSize: 14 },
  week: { flexDirection: "row", paddingTop: 12, paddingBottom: 4 },
  day: { flex: 1, alignItems: "center", gap: 4, paddingVertical: 4 },
  dow: { fontFamily: fonts.medium, fontSize: 11 },
  number: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  numberText: { fontFamily: fonts.semibold, fontSize: 16 },
  dots: { flexDirection: "row", gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  empty: { fontFamily: fonts.text, fontSize: 14, paddingHorizontal: 4, paddingVertical: 12 },
});
