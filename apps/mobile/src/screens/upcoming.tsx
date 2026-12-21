import { SymbolView } from "expo-symbols";
import { Button, Text as NativeText } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, disabled, font, tint } from "@expo/ui/swift-ui/modifiers";
import { useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../ui/text";
import type { UpcomingView } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { addDays, dayOfMonth, rangeLabel, shortDate, weekday, weekHead } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { upcomingDayLabel, upcomingDayTitle, upcomingScrollTarget } from "@feito/ui/client/upcoming";
import { useApp } from "../app-context";
import { useOpenTask } from "../routes";
import { DatePickerSheet } from "../ui/date-picker";
import { GlassCapsule, GlassIconButton } from "../ui/glass";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { Page, usePageScroll } from "../ui/page";
import { TaskGroup } from "../ui/task-group";
import { fonts, useColors } from "../ui/theme";

type Block = ComponentRef<typeof View>;

export function UpcomingScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const open = useOpenTask();
  const tomorrow = addDays(app.reference, 1);
  const [start, setStart] = useState<string | null>(null);
  const first = start && start >= tomorrow ? start : tomorrow;
  const query = useQuery<UpcomingView>(`upcoming:${first}`, () => api.views.upcoming(first));
  const data = query.data?.start === first ? query.data : undefined;
  const dates = Array.from({ length: 7 }, (_, index) => addDays(first, index));
  const dayTitle = (date: string) => upcomingDayTitle(date, app.reference, t);
  const create = (date: string) => app.openSheet({ mode: "create", defaults: { dueDate: date } });
  const goTo = (date: string | null) => { setStart(date); setPicked(null); };
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && dates.includes(picked) ? picked : first;
  // Each day's block, to scroll to it from the week, as the web's `#day-…` anchors.
  const blocks = useRef(new Map<string, Block>());
  const scroll = useScrollToBlock();

  return (
    <Page spaced onRefresh={query.reload}>
      <View style={styles.range}>
        <View style={styles.nav}>
          <GlassIconButton icon="chevron.left" label={t("Semana anterior")} disabled={first <= tomorrow} onPress={() => goTo(addDays(first, -7))} />
          <RangePill label={rangeLabel(first, dates[6]!)} selection={first} from={tomorrow} onPick={goTo} />
          <GlassIconButton icon="chevron.right" label={t("Próxima semana")} onPress={() => goTo(addDays(first, 7))} />
        </View>
        <TodayPill disabled={first === tomorrow} onPress={() => goTo(null)} />
      </View>
      <WeekStrip dates={dates} selected={selected}
        label={(date) => upcomingDayLabel(date, data?.days.find((day) => day.date === date)?.tasks.length ?? 0, t)}
        onPick={(date) => { setPicked(date); if (data) scroll(blocks.current.get(upcomingScrollTarget(data.days, date) ?? date)); }} />
      {!data ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : data.days.every((day) => !day.tasks.length)
          ? <FreeWeek inbox={app.nav?.inbox.activeCount} onAdd={() => create(selected)} onInbox={() => app.openTab("inbox")} />
          : data.days.filter((day) => day.tasks.length).map((day) => (
              <View key={day.date} ref={(node) => { node ? blocks.current.set(day.date, node) : blocks.current.delete(day.date); }}>
                <TaskGroup title={dayTitle(day.date)} tasks={day.tasks} reference={data.referenceDate} showOrigin timeOnly
                  addLabel={t("Adicionar tarefa em {0}", [shortDate(day.date)])} onAdd={() => create(day.date)} onOpen={open} />
              </View>
          ))}
    </Page>
  );
}

/** Scrolls the page so a block starts just under the navigation bar, once its large title has folded. */
function useScrollToBlock() {
  const page = usePageScroll();
  const insets = useSafeAreaInsets();
  return (node: Block | undefined) => {
    if (!page || !node) return;
    node.measureInWindow((_x, y) => page.scrollTo(Math.max(0, page.offset() + y - (insets.top + NAV_BAR + 8))));
  };
}

/** The standard navigation bar under the status bar, with the large title folded. */
const NAV_BAR = 44;

/** The seven days, as the web's `WeekStrip` on a phone: a card each, with the weekday and the date; the chosen one in the accent. */
function WeekStrip({ dates, selected, label, onPick }: {
  dates: string[]; selected: string; label: (date: string) => string; onPick: (date: string) => void;
}) {
  const t = useT();
  const colors = useColors();
  const heads = weekHead();
  return (
    <View style={styles.week} accessibilityLabel={t("Dias da semana")}>
      {dates.map((date) => {
        const on = date === selected;
        return (
          <Pressable key={date} onPress={() => onPick(date)} accessibilityRole="button" accessibilityLabel={label(date)} accessibilityState={{ selected: on }}
            style={({ pressed }) => [styles.day, { backgroundColor: on ? colors.accent : pressed ? colors.hover : colors.surface, borderColor: on ? colors.accent : colors.line }]}>
            <Text style={[styles.weekday, { color: on ? colors.onAccent : colors.text2 }]}>{heads[weekday(date)]}</Text>
            <Text style={[styles.dayNumber, { color: on ? colors.onAccent : colors.text }]}>{dayOfMonth(date)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What the page shows above the free week, under the status bar: the large title, the range and the seven days. */
const ABOVE_FREE_WEEK = 180;

/** The whole week with nothing planned, as the web's `FreeWeek`; the new task goes to the day chosen in the week above. */
function FreeWeek({ inbox, onAdd, onInbox }: { inbox?: number; onAdd: () => void; onInbox: () => void }) {
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // As much room below as above puts the message in the middle of the screen from the first frame, with nothing to measure.
  const { height } = useWindowDimensions();
  return (
    <View style={[styles.freeWeek, { minHeight: height - 2 * (insets.top + ABOVE_FREE_WEEK) }]}>
      <View style={[styles.freeWeekIcon, { backgroundColor: colors.accentSoft }]}>
        <SymbolView name="calendar" size={26} tintColor={colors.accentText} />
      </View>
      <Text style={[styles.freeWeekTitle, { color: colors.text }]} accessibilityRole="header">{t("Semana livre por enquanto")}</Text>
      <Text style={[styles.freeWeekText, { color: colors.text2 }]}>{t("Nada planejado para estes sete dias. Planeje algo ou aproveite o respiro.")}</Text>
      <View style={styles.freeWeekActions}>
        <Pressable onPress={onAdd} accessibilityRole="button"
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
    <>
      <NativeHost matchContents>
        <Button onPress={() => setPicking(true)} modifiers={[buttonStyle("glass"), buttonBorderShape("capsule"), tint(colors.text),
          accessibilityLabel(`${label}, ${t("Escolher data")}`)]}>
          <NativeText modifiers={[font({ family: "Inter", weight: "semibold", size: 15 })]}>{label}</NativeText>
        </Button>
      </NativeHost>
      {picking && (
        <DatePickerSheet label={t("Escolher data")} value={selection} reference={addDays(from, -1)} min={from}
          onPick={(date) => { if (date) onPick(date); }} onClose={() => setPicking(false)} />
      )}
    </>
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
  range: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 },
  nav: { flexDirection: "row", alignItems: "center", gap: 6 },
  pill: { paddingHorizontal: 14 },
  pillText: { fontFamily: fonts.semibold, fontSize: 15 },
  week: { flexDirection: "row", gap: 8, paddingVertical: 10 },
  day: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 14, borderWidth: 1, gap: 2 },
  weekday: { fontFamily: fonts.medium, fontSize: 11, textTransform: "uppercase" },
  dayNumber: { fontFamily: fonts.semibold, fontSize: 17 },
  freeWeek: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 24, paddingHorizontal: 8 },
  freeWeekIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  freeWeekTitle: { fontFamily: fonts.semibold, fontSize: 18, textAlign: "center" },
  freeWeekText: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, textAlign: "center" },
  freeWeekActions: { alignSelf: "stretch", gap: 8, paddingVertical: 8 },
  bigButton: { height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  bigButtonText: { fontFamily: fonts.semibold, fontSize: 16 },
});
