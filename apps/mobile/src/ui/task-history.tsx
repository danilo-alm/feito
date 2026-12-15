import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import type { Frequency, HistorySlot, TaskHistory as History } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { addDays, monthShort, monthStart, shortDate, weekday } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { byDay, detail, headline, isDone, LEVEL, MONTHS, stateText, type HistoryLevel } from "@feito/ui/client/task-history";
import { useT } from "./i18n";
import { Text } from "./text";
import { fonts, useColors, withAlpha, type Colors } from "./theme";

const CELL = 14;
const GAP = 3;
/** Weeks shown in the daily map: about four months fit beside the card's margins. */
const WEEKS = 17;

function levelColor(colors: Colors, level: HistoryLevel) {
  return level >= 4 ? colors.accent : level >= 2 ? withAlpha(colors.accent, 50) : colors.surfaceSunken;
}

/** The history of a recurring task in its detail, as the web's `TaskHistory`: how often it was done, and a map of each time. */
export function TaskHistory({ taskId, frequency }: { taskId: string; frequency: Frequency }) {
  const t = useT();
  const colors = useColors();
  const { data, error, loading, reload } = useQuery<History>(`history:task:${taskId}`, () => api.tasks.history(taskId));
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">{t("Histórico")}</Text>
      <View style={[styles.card, { backgroundColor: colors.surfaceRaised }]}>
        {data ? <Content history={data} /> : error && !loading ? (
          <Pressable onPress={() => void reload()} accessibilityRole="button" style={styles.status}>
            <Text style={[styles.link, { color: colors.accentText }]}>{t("Tentar de novo")}</Text>
          </Pressable>
        ) : <View style={styles.status}><ActivityIndicator color={colors.text2} /></View>}
      </View>
    </View>
  );
}

function Content({ history }: { history: History }) {
  const t = useT();
  const colors = useColors();
  const { frequency, slots } = history;
  // The open occurrence can still be done, so it does not count.
  const closed = slots.filter(({ state }) => state !== "pending");
  if (!frequency || !closed.length) {
    return <Text style={[styles.hint, { color: colors.text2 }]}>{t("O histórico começa na primeira conclusão.")}</Text>;
  }
  const more = detail(closed, frequency, t);
  return (
    <>
      <View style={styles.summary}>
        <Text style={[styles.headline, { color: colors.text }]}>{headline(closed, frequency, t)}</Text>
        {more && <Text style={[styles.hint, { color: colors.text2 }]}>{more}</Text>}
      </View>
      {byDay(frequency) ? <DailyMap history={history} /> : <OccurrenceMap history={history} frequency={frequency} />}
    </>
  );
}

/** A square of the map. Days with nothing to do (before the first time, or off a work-day rule) stay faint. */
function Cell({ slot, level, open, label, selected, onPress }: {
  slot?: HistorySlot; level: HistoryLevel; open?: boolean; label: string; selected: boolean; onPress?: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
      accessibilityElementsHidden={!onPress} importantForAccessibility={onPress ? "auto" : "no-hide-descendants"}
      style={[styles.cell, { backgroundColor: levelColor(colors, level) }, !slot && { opacity: 0.4 },
        open && { backgroundColor: "transparent", borderWidth: 1.5, borderColor: colors.accent },
        selected && { borderWidth: 2, borderColor: colors.text }]} />
  );
}

function Foot({ text, legend }: { text: string; legend: { level: HistoryLevel; label: string }[] }) {
  const colors = useColors();
  return (
    <View style={styles.foot}>
      <Text style={[styles.hint, { color: colors.text2 }]} accessibilityLiveRegion="polite">{text}</Text>
      <View style={styles.legend}>
        {legend.map(({ level, label }) => (
          <View key={label} style={styles.legendItem}>
            <View style={[styles.legendCell, { backgroundColor: levelColor(colors, level) }]} />
            <Text style={[styles.legendText, { color: colors.text2 }]}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Daily and work-day tasks: columns of weeks, one square a day, the latest weeks on the right. */
function DailyMap({ history }: { history: History }) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const byDate = new Map(history.slots.map((slot) => [slot.date, slot]));
  const first = history.slots[0]!.date;
  const end = history.referenceDate;
  const open = history.slots.find(({ state }) => state === "pending")?.date;
  const lastWeek = addDays(end, -((weekday(end) + 6) % 7));
  const firstWeek = addDays(first, -((weekday(first) + 6) % 7));
  const weeks: string[] = [];
  for (let week = lastWeek; weeks.length < WEEKS && week >= firstWeek; week = addDays(week, -7)) weeks.unshift(week);
  const text = (date: string) => `${shortDate(date)} · ${stateText(byDate.get(date), "daily", t)}`;
  return (
    <>
      <View style={styles.weeks} accessibilityLabel={t("Histórico por dia")}>
        {weeks.map((week) => (
          <View key={week} style={styles.column}>
            {Array.from({ length: 7 }, (_, day) => addDays(week, day)).map((date) => {
              if (date > end) return <View key={date} style={styles.cell} />;
              const slot = byDate.get(date);
              const before = date < first;
              return (
                <Cell key={date} slot={slot} level={slot && isDone(slot) ? 4 : 0} open={date === open} selected={picked === date}
                  label={text(date)} onPress={before ? undefined : () => setPicked(date)} />
              );
            })}
          </View>
        ))}
      </View>
      <Foot text={picked ? text(picked) : t("Cada quadrado é um dia.")}
        legend={[{ level: LEVEL.done, label: t("Feita") }, { level: LEVEL.missed, label: t("Não feita") }]} />
    </>
  );
}

/** Weekly, monthly and yearly tasks: a column a month, with a square for each occurrence. */
function OccurrenceMap({ history, frequency }: { history: History; frequency: Frequency }) {
  const t = useT();
  const colors = useColors();
  const [picked, setPicked] = useState<string | null>(null);
  // An occurrence done ahead of time can fall in the next month.
  const latest = history.slots.at(-1)!.date;
  const last = monthStart(latest > history.referenceDate ? latest : history.referenceDate);
  const months = Array.from({ length: MONTHS }, (_, index) => monthStart(last, index + 1 - MONTHS))
    .map((month) => ({ month, slots: history.slots.filter(({ date }) => monthStart(date) === month) }));
  const shown = months.slice(months.findIndex(({ slots }) => slots.length));
  const text = (slot: HistorySlot) => `${shortDate(slot.date)} · ${stateText(slot, frequency, t)}`;
  const current = history.slots.find(({ date }) => date === picked);
  return (
    <>
      <View style={styles.months} accessibilityLabel={t("Histórico por mês")}>
        {shown.map(({ month, slots }) => (
          <View key={month} style={styles.month}>
            <Text style={[styles.monthLabel, { color: colors.text2 }]}>{monthShort(month, false).replace(".", "")}</Text>
            {slots.map((slot) => (
              <Cell key={slot.date} slot={slot} level={LEVEL[slot.state]} open={slot.state === "pending"} selected={picked === slot.date}
                label={text(slot)} onPress={() => setPicked(slot.date)} />
            ))}
          </View>
        ))}
      </View>
      <Foot text={current ? text(current) : frequency === "weekly" ? t("Cada quadrado é uma semana.")
        : frequency === "yearly" ? t("Cada quadrado é um ano.") : t("Cada quadrado é um mês.")}
        legend={[{ level: LEVEL.done, label: t("No prazo") }, { level: LEVEL.late, label: t("Com atraso") }, { level: LEVEL.missed, label: t("Não feita") }]} />
    </>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  title: { fontFamily: fonts.bold, fontSize: 17, paddingHorizontal: 6 },
  card: { borderRadius: 28, padding: 18, gap: 14 },
  status: { height: 64, alignItems: "center", justifyContent: "center" },
  link: { fontFamily: fonts.semibold, fontSize: 15 },
  summary: { gap: 2 },
  headline: { fontFamily: fonts.semibold, fontSize: 16 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  weeks: { flexDirection: "row", gap: GAP, alignSelf: "flex-start" },
  column: { gap: GAP },
  months: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  month: { alignItems: "center", gap: GAP, minWidth: 24 },
  monthLabel: { fontFamily: fonts.medium, fontSize: 11, marginBottom: 2 },
  cell: { width: CELL, height: CELL, borderRadius: 3 },
  foot: { gap: 8 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendCell: { width: 10, height: 10, borderRadius: 2 },
  legendText: { fontFamily: fonts.text, fontSize: 12 },
});
