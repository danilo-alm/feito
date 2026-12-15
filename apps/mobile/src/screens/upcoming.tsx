import { SymbolView } from "expo-symbols";
import { Button, DatePicker, Popover, Text as NativeText } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, datePickerStyle, disabled, font, frame, padding, tint } from "@expo/ui/swift-ui/modifiers";
import { useLayoutEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../ui/text";
import type { UpcomingView } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { addDays, dateLabel, dayParts, rangeLabel, shortDate } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { useWeekLoad, weekLoadText, type DayLoad } from "@feito/ui/client/week-load";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../routes";
import { civilDate, fromCivil } from "../ui/civil-date";
import { GlassCapsule } from "../ui/glass";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { Page } from "../ui/page";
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

  const { load } = useWeekLoad(data?.days);
  const loadOf = (date: string) => load?.days.find((day) => day.date === date);
  const create = (date: string) => app.openSheet({ mode: "create", defaults: { dueDate: date } });
  const summary = load && weekLoadText(load, t);

  return (
    <Page spaced refreshing={query.loading && !!data} onRefresh={() => void query.reload()}>
      <View style={styles.range}>
        <RangePill label={rangeLabel(first, dates[6]!)} selection={first} from={tomorrow} onPick={setStart} />
        <TodayPill disabled={first === tomorrow} onPress={() => setStart(null)} />
      </View>
      {summary && (
        <View style={styles.summary}>
          {summary.map((line) => <Text key={line} style={[styles.summaryText, { color: colors.text2 }]}>{line}</Text>)}
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.week}>
        {dates.map((date) => {
          const { weekday, day } = dayParts(date);
          const planned = loadOf(date);
          const count = planned?.count ?? data?.days.find((item) => item.date === date)?.tasks.length ?? 0;
          const label = `${shortDate(date)}, ${count} ${count === 1 ? t("tarefa") : t("tarefas")}`;
          return (
            <View key={date} style={[styles.day, { backgroundColor: colors.surface, borderColor: colors.line }]}
              accessible accessibilityLabel={planned ? `${label}, ${t("ritmo de {0}", [planned.usual])}` : label}>
              {load && planned && <DayLoadBar day={planned} scale={load.scale} />}
              <Text style={[styles.weekday, { color: colors.text2 }]}>{weekday}</Text>
              <Text style={[styles.dayNumber, { color: colors.text }]}>{day}</Text>
              {!load && <View style={[styles.dot, { backgroundColor: count ? colors.accent : "transparent" }]} />}
            </View>
          );
        })}
      </ScrollView>
      {load && <WeekLoadLegend />}
      {!data ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : data.days.every((day) => !day.tasks.length)
          ? <FreeWeek dates={data.days.map((day) => day.date)} inbox={app.nav?.inbox.activeCount} onAdd={create} onInbox={() => app.openTab("inbox")} />
          : dayBlocks(data.days).map((block) => {
            if (block.free) {
              const free = block.free;
              return <FreeDays key={free[0]} title={free.length === 1 ? dayTitle(free[0]!) : rangeLabel(free[0]!, free[free.length - 1]!)}
                dates={free} onAdd={create} />;
            }
            const day = block.day;
            const over = loadOf(day.date)?.over;
            return (
              <TaskGroup key={day.date} title={dayTitle(day.date)} tasks={day.tasks} reference={data.referenceDate} showOrigin timeOnly
                aside={over ? <Text style={[styles.over, { color: colors.warn }]}>{t("{0} acima do seu ritmo", [over])}</Text> : undefined}
                addLabel={t("Adicionar tarefa em {0}", [shortDate(day.date)])} onAdd={() => create(day.date)} onOpen={open} />
            );
          })}
    </Page>
  );
}

const BAR_HEIGHT = 28;

/** The day's planned tasks against the usual pace on that weekday, as the web's `DayLoadBar`. */
function DayLoadBar({ day, scale }: { day: DayLoad; scale: number }) {
  const colors = useColors();
  const height = (count: number) => Math.round((count / scale) * BAR_HEIGHT);
  const fill = day.over ? colors.warn : colors.accent;
  return (
    <View style={styles.load} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[styles.loadCount, { color: day.over ? colors.warn : colors.text2 }]}>{day.count}</Text>
      <View style={[styles.track, { backgroundColor: colors.surfaceSunken }]}>
        <View style={[styles.fill, { height: height(day.count), backgroundColor: fill }]} />
        <View style={[styles.pace, { bottom: height(day.usual), backgroundColor: colors.text }]} />
      </View>
    </View>
  );
}

function WeekLoadLegend() {
  const t = useT();
  const colors = useColors();
  return (
    <View style={styles.legend}>
      <View style={styles.legendItem}>
        <View style={[styles.legendPace, { backgroundColor: colors.text }]} />
        <Text style={[styles.legendText, { color: colors.text2 }]}>{t("Seu ritmo nesse dia da semana, pelas últimas 8 semanas")}</Text>
      </View>
      <View style={styles.legendItem}>
        <View style={[styles.legendOver, { backgroundColor: colors.warn }]} />
        <Text style={[styles.legendText, { color: colors.text2 }]}>{t("Acima do ritmo")}</Text>
      </View>
    </View>
  );
}

/** A button for each free day, which opens the new task on that date, as the web's `FreeDayButtons`. */
function FreeDayButtons({ dates, onAdd }: { dates: string[]; onAdd: (date: string) => void }) {
  const t = useT();
  const colors = useColors();
  return (
    <View style={styles.freeGrid}>
      {dates.map((date) => {
        const { weekday, day } = dayParts(date);
        return (
          <Pressable key={date} onPress={() => onAdd(date)} accessibilityRole="button" accessibilityLabel={t("Adicionar tarefa em {0}", [shortDate(date)])}
            style={({ pressed }) => [styles.freeDay, { borderColor: colors.line, backgroundColor: pressed ? colors.hover : colors.surface }]}>
            <SymbolView name="plus" size={11} weight="bold" tintColor={colors.accentText} />
            <Text style={[styles.freeWeekday, { color: colors.text2 }]}>{weekday}</Text>
            <Text style={[styles.freeNumber, { color: colors.text }]}>{day}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Consecutive days with nothing planned, in one block rather than a heading and a notice a day. */
function FreeDays({ title, dates, onAdd }: { title: string; dates: string[]; onAdd: (date: string) => void }) {
  const t = useT();
  const colors = useColors();
  return (
    <View style={styles.free} accessibilityLabel={t("Dias livres")}>
      <View style={styles.freeHead}>
        <Text style={[styles.freeTitle, { color: colors.text }]} accessibilityRole="header">{title}</Text>
        <Text style={[styles.freeText, { color: colors.text2 }]}>{dates.length === 1 ? t("Dia livre.") : t("{0} dias livres.", [dates.length])}</Text>
      </View>
      <FreeDayButtons dates={dates} onAdd={onAdd} />
    </View>
  );
}

/** The whole week with nothing planned, as the web's `FreeWeek`. */
function FreeWeek({ dates, inbox, onAdd, onInbox }: { dates: string[]; inbox?: number; onAdd: (date: string) => void; onInbox: () => void }) {
  const t = useT();
  const colors = useColors();
  return (
    <View style={styles.freeWeek}>
      <View style={[styles.freeWeekIcon, { backgroundColor: colors.accentSoft }]}>
        <SymbolView name="calendar" size={26} tintColor={colors.accentText} />
      </View>
      <Text style={[styles.freeWeekTitle, { color: colors.text }]} accessibilityRole="header">{t("Semana livre por enquanto")}</Text>
      <Text style={[styles.freeWeekText, { color: colors.text2 }]}>{t("Nada planejado para estes sete dias. Planeje algo ou aproveite o respiro.")}</Text>
      <View style={styles.freeWeekActions}>
        <Pressable onPress={() => onAdd(dates[0]!)} accessibilityRole="button"
          style={({ pressed }) => [styles.bigButton, { backgroundColor: colors.accent, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[styles.bigButtonText, { color: colors.onAccent }]}>{t("Planejar uma tarefa")}</Text>
        </Pressable>
        {!!inbox && (
          <Pressable onPress={onInbox} accessibilityRole="button"
            style={({ pressed }) => [styles.bigButton, { borderWidth: 1, borderColor: colors.line, backgroundColor: pressed ? colors.hover : colors.surface }]}>
            <Text style={[styles.bigButtonText, { color: colors.text }]}>{t("Ver a Entrada · {0}", [inbox])}</Text>
          </Pressable>
        )}
      </View>
      <FreeDayButtons dates={dates} onAdd={onAdd} />
    </View>
  );
}

/**
 * The week on show, in a glass pill like the groups' headings. On iOS it opens a calendar to jump to
 * another week, as the compact date picker did before.
 */
function RangePill({ label, selection, from, onPick }: { label: string; selection: string; from: string; onPick: (date: string) => void }) {
  const colors = useColors();
  const t = useT();
  const [picking, setPicking] = useState(false);
  if (Platform.OS !== "ios") {
    return <GlassCapsule style={styles.pill}><Text style={[styles.pillText, { color: colors.text }]}>{label}</Text></GlassCapsule>;
  }
  return (
    <NativeHost matchContents>
      <Popover isPresented={picking} onIsPresentedChange={setPicking} arrowEdge="top">
        <Popover.Trigger>
          <Button onPress={() => setPicking(true)} modifiers={[buttonStyle("glass"), buttonBorderShape("capsule"), tint(colors.text),
            accessibilityLabel(`${label}, ${t("Escolher data")}`)]}>
            <NativeText modifiers={[font({ family: "Inter", weight: "semibold", size: 15 })]}>{label}</NativeText>
          </Button>
        </Popover.Trigger>
        <Popover.Content>
          <DatePicker selection={fromCivil(selection)} range={{ start: fromCivil(from) }} title={t("Escolher data")}
            onDateChange={(date) => { onPick(civilDate(date)); setPicking(false); }}
            modifiers={[datePickerStyle("graphical"), frame({ width: 320 }), padding({ all: 12 })]} />
        </Popover.Content>
      </Popover>
    </NativeHost>
  );
}

/** Back to the week that starts tomorrow, beside the range; dimmed while that week is on show. */
function TodayPill({ disabled: off, onPress }: { disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  const t = useT();
  if (Platform.OS !== "ios") {
    return (
      <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off }}
        style={({ pressed }) => [off && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
        <GlassCapsule style={styles.pill}><Text style={[styles.pillText, { color: colors.text }]}>{t("Hoje")}</Text></GlassCapsule>
      </Pressable>
    );
  }
  return (
    <NativeHost matchContents>
      <Button onPress={onPress} modifiers={[buttonStyle("glass"), buttonBorderShape("capsule"), tint(colors.text), disabled(off),
        accessibilityLabel(t("Voltar para hoje"))]}>
        <NativeText modifiers={[font({ family: "Inter", weight: "semibold", size: 15 })]}>{t("Hoje")}</NativeText>
      </Button>
    </NativeHost>
  );
}

const styles = StyleSheet.create({
  range: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  pill: { paddingHorizontal: 14 },
  pillText: { fontFamily: fonts.semibold, fontSize: 15 },
  week: { gap: 8, paddingVertical: 10, paddingHorizontal: 2 },
  day: { width: 46, alignItems: "center", paddingVertical: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
  weekday: { fontFamily: fonts.medium, fontSize: 11, textTransform: "uppercase" },
  dayNumber: { fontFamily: fonts.semibold, fontSize: 17 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  summary: { gap: 2, paddingHorizontal: 4, paddingTop: 10 },
  summaryText: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  load: { alignItems: "center", gap: 2, marginBottom: 4 },
  loadCount: { fontFamily: fonts.semibold, fontSize: 10 },
  track: { width: 8, height: BAR_HEIGHT, borderRadius: 4, overflow: "hidden", justifyContent: "flex-end" },
  fill: { width: "100%", borderRadius: 4 },
  pace: { position: "absolute", left: -2, right: -2, height: 2, borderRadius: 1 },
  legend: { gap: 4, paddingHorizontal: 4, paddingBottom: 4 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendPace: { width: 12, height: 2, borderRadius: 1 },
  legendOver: { width: 8, height: 8, borderRadius: 2 },
  legendText: { fontFamily: fonts.text, fontSize: 12, flexShrink: 1 },
  over: { fontFamily: fonts.medium, fontSize: 12, marginRight: 4 },
  free: { paddingTop: 22, gap: 10 },
  freeHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 4 },
  freeTitle: { fontFamily: fonts.bold, fontSize: 14 },
  freeText: { fontFamily: fonts.text, fontSize: 13 },
  freeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  freeDay: { flexDirection: "row", alignItems: "center", gap: 5, height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1 },
  freeWeekday: { fontFamily: fonts.medium, fontSize: 12, textTransform: "uppercase" },
  freeNumber: { fontFamily: fonts.semibold, fontSize: 15 },
  freeWeek: { alignItems: "center", gap: 10, paddingTop: 36, paddingHorizontal: 8 },
  freeWeekIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  freeWeekTitle: { fontFamily: fonts.semibold, fontSize: 18, textAlign: "center" },
  freeWeekText: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, textAlign: "center" },
  freeWeekActions: { alignSelf: "stretch", gap: 8, paddingVertical: 8 },
  bigButton: { height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  bigButtonText: { fontFamily: fonts.semibold, fontSize: 16 },
});
