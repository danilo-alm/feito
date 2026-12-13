import { DatePicker } from "@expo/ui/swift-ui";
import { datePickerStyle, labelsHidden } from "@expo/ui/swift-ui/modifiers";
import { useLayoutEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { UpcomingView } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { addDays, dateLabel, dayParts, rangeLabel, shortDate } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../navigation";
import { civilDate, fromCivil } from "../ui/civil-date";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { TaskGroup } from "../ui/task-group";
import { fonts, useColors } from "../ui/theme";

type Day = UpcomingView["days"][number];

/** Days with tasks, and runs of consecutive free days joined in one line, as on the web. */
function dayBlocks(days: Day[]) {
  const blocks: ({ day: Day; free?: undefined } | { free: string[] })[] = [];
  for (const day of days) {
    const last = blocks[blocks.length - 1];
    if (day.tasks.length) blocks.push({ day });
    else if (last?.free) last.free.push(day.date);
    else blocks.push({ free: [day.date] });
  }
  return blocks;
}

export function UpcomingScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const open = useOpenTask();
  const tomorrow = addDays(app.reference, 1);
  const [start, setStart] = useState<string | null>(null);
  const first = start && start >= tomorrow ? start : tomorrow;
  const query = useQuery<UpcomingView>(`upcoming:${first}`, () => api.views.upcoming(first));
  const data = query.data?.start === first ? query.data : undefined;
  const dates = Array.from({ length: 7 }, (_, index) => addDays(first, index));
  const dayTitle = (date: string) =>
    dateLabel(date, app.reference) === t("Amanhã") ? t("Amanhã · {0}", [shortDate(date)]) : shortDate(date);

  useLayoutEffect(() => {
    stack.setOptions({
      unstable_headerRightItems: () => [
        { type: "button", label: t("Semana anterior"), icon: { type: "sfSymbol", name: "chevron.left" }, disabled: first <= tomorrow,
          onPress: () => setStart(addDays(first, -7)) },
        { type: "button", label: t("Próxima semana"), icon: { type: "sfSymbol", name: "chevron.right" }, onPress: () => setStart(addDays(first, 7)) },
      ],
    });
  }, [stack, first, tomorrow, t]);

  return (
    <Page refreshing={query.loading && !!data} onRefresh={() => void query.reload()}>
      <View style={styles.range}>
        <Text style={[styles.rangeText, { color: colors.text2 }]}>{rangeLabel(first, dates[6]!)}</Text>
        {Platform.OS === "ios" && (
          <NativeHost matchContents>
            <DatePicker selection={fromCivil(first)} range={{ start: fromCivil(tomorrow) }} title={t("Ir para")}
              onDateChange={(date) => setStart(civilDate(date))} modifiers={[datePickerStyle("compact"), labelsHidden()]} />
          </NativeHost>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.week}>
        {dates.map((date) => {
          const { weekday, day } = dayParts(date);
          const count = data?.days.find((item) => item.date === date)?.tasks.length ?? 0;
          return (
            <View key={date} style={[styles.day, { backgroundColor: colors.surface, borderColor: colors.line }]}
              accessibilityLabel={`${shortDate(date)}, ${count} ${count === 1 ? t("tarefa") : t("tarefas")}`}>
              <Text style={[styles.weekday, { color: colors.text2 }]}>{weekday}</Text>
              <Text style={[styles.dayNumber, { color: colors.text }]}>{day}</Text>
              <View style={[styles.dot, { backgroundColor: count ? colors.accent : "transparent" }]} />
            </View>
          );
        })}
      </ScrollView>
      {!data ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : data.days.every((day) => !day.tasks.length)
          ? <EmptyState title={t("Semana livre")}>{t("Nada planejado para estes dias.")}</EmptyState>
          : dayBlocks(data.days).map((block) => {
            if (block.free) {
              const free = block.free;
              return (
                <Pressable key={free[0]} style={styles.free} accessibilityRole="button"
                  onPress={() => app.openSheet({ mode: "create", defaults: { dueDate: free[0] } })}>
                  <Text style={[styles.freeTitle, { color: colors.text2 }]}>
                    {free.length === 1 ? dayTitle(free[0]!) : rangeLabel(free[0]!, free[free.length - 1]!)}
                  </Text>
                  <Text style={[styles.freeText, { color: colors.text3 }]}>{t("Livre")}</Text>
                </Pressable>
              );
            }
            const day = block.day;
            return (
              <TaskGroup key={day.date} title={dayTitle(day.date)} tasks={day.tasks} reference={data.referenceDate} showOrigin timeOnly
                onAdd={() => app.openSheet({ mode: "create", defaults: { dueDate: day.date } })} onOpen={open} />
            );
          })}
    </Page>
  );
}

const styles = StyleSheet.create({
  range: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, marginTop: 4 },
  rangeText: { fontFamily: fonts.semibold, fontSize: 14 },
  week: { gap: 8, paddingVertical: 10, paddingHorizontal: 2 },
  day: { width: 46, alignItems: "center", paddingVertical: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
  weekday: { fontFamily: fonts.medium, fontSize: 11, textTransform: "uppercase" },
  dayNumber: { fontFamily: fonts.semibold, fontSize: 17 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  free: { flexDirection: "row", justifyContent: "space-between", paddingTop: 22, paddingBottom: 6, paddingHorizontal: 4 },
  freeTitle: { fontFamily: fonts.bold, fontSize: 14 },
  freeText: { fontFamily: fonts.text, fontSize: 13 },
});
