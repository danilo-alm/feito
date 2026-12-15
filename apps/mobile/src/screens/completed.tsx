import { Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useLayoutEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../ui/text";
import type { CompletedEntry, CompletedPage } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { addDays, dateLabel, daysInMonth, monthStart, monthTitle, rangeLabel, recurrenceLabel, weekday } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../routes";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { fonts, useColors } from "../ui/theme";

type Mode = "week" | "month";

function periodOf(mode: Mode, date: string) {
  if (mode === "week") {
    const from = addDays(date, -((weekday(date) + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  const from = monthStart(date);
  return { from, to: addDays(from, daysInMonth(from) - 1) };
}

/** Tasks completed in a week or a month, most recent first, grouped by day. */
export function CompletedScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const open = useOpenTask();
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(app.reference);
  const { from, to } = periodOf(mode, anchor);
  const query = useQuery<CompletedPage>(`history:completed:${from}:${to}`, () => api.views.completed(from, to));
  const data = query.data?.from === from && query.data.to === to ? query.data : undefined;
  const current = to >= app.reference;
  const step = (direction: 1 | -1) => setAnchor(mode === "week" ? addDays(from, direction * 7) : monthStart(from, direction));

  useLayoutEffect(() => {
    stack.setOptions({
      unstable_headerRightItems: () => [
        { type: "button", label: t("Anterior"), icon: { type: "sfSymbol", name: "chevron.left" }, onPress: () => step(-1) },
        { type: "button", label: t("Próximo"), icon: { type: "sfSymbol", name: "chevron.right" }, disabled: current, onPress: () => step(1) },
      ],
    });
  });

  const days = new Map<string, CompletedEntry[]>();
  for (const entry of data?.entries ?? []) days.set(entry.date, [...days.get(entry.date) ?? [], entry]);
  const project = (id: string) => id === app.me.inboxProjectId ? t("Entrada") : app.nav?.projects.find((item) => item.id === id)?.name;

  return (
    <Page refreshing={query.loading && !!data} onRefresh={() => void query.reload()}>
      {Platform.OS === "ios" && (
        <NativeHost matchContents={{ vertical: true }} style={styles.segments}>
          <Picker selection={mode} onSelectionChange={(value: Mode) => { setMode(value); setAnchor(app.reference); }}
            modifiers={[pickerStyle("segmented")]}>
            <SwiftText modifiers={[tag("week")]}>{t("Semana")}</SwiftText>
            <SwiftText modifiers={[tag("month")]}>{t("Mês")}</SwiftText>
          </Picker>
        </NativeHost>
      )}
      <Text style={[styles.period, { color: colors.text2 }]}>{mode === "week" ? rangeLabel(from, to) : monthTitle(from)}</Text>
      {!data ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : data.entries.length === 0 ? <EmptyState image="completed" title={t("Nada concluído neste período")} />
          : [...days].map(([date, entries]) => (
            <View key={date}>
              <Text style={[styles.day, { color: colors.text }]} accessibilityRole="header">
                {dateLabel(date, app.reference)} · {entries.length}
              </Text>
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                {entries.map((entry, index) => (
                  <Pressable key={`${entry.taskId}:${entry.occurrenceId ?? ""}:${entry.completedAt}`} onPress={() => open({ id: entry.taskId, title: entry.title })}
                    style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                      pressed && { backgroundColor: colors.hover }]} accessibilityRole="button">
                    <SymbolView name="checkmark.circle.fill" size={20} tintColor={colors.accent} />
                    <View style={styles.body}>
                      <Text style={[styles.title, { color: colors.text }]}>{entry.title}</Text>
                      <Text style={[styles.meta, { color: colors.text2 }]} numberOfLines={1}>
                        {[project(entry.projectId), entry.recurrence && recurrenceLabel(entry.recurrence)].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  segments: { marginTop: 8 },
  period: { fontFamily: fonts.semibold, fontSize: 14, paddingHorizontal: 4, paddingTop: 14 },
  day: { fontFamily: fonts.bold, fontSize: 14, paddingTop: 22, paddingBottom: 8, paddingHorizontal: 4 },
  card: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  body: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  meta: { fontFamily: fonts.text, fontSize: 12 },
});
