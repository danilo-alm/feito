import { DatePicker, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { accessibilityLabel, datePickerStyle, disabled, frame, labelsHidden, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { dayMonth, durationLabel, formatTime, recurrenceLabel, timeEnd } from "@feito/ui/client/dates";
import { REPEAT_UNITS, repeatMenuHint, stepDuration, type RepeatRule, type RepeatUnit } from "@feito/ui/client/task-options";
import { useApp } from "../app-context";
import { civilTime, fromCivil } from "./civil-date";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { ContentSheet, SheetHeading } from "./sheet-chrome";
import { Text } from "./text";
import { fonts, useColors } from "./theme";

type Page = { inline?: boolean; back?: "xmark" | "chevron.left"; onBack: () => void };

/** The next whole hour on the device, for a task that has no time yet. */
function nextHour() {
  const now = new Date();
  now.setHours(now.getHours() + 1, 0, 0, 0);
  return civilTime(now);
}

/** A pill with − and +, as the system stepper, with the value between them. */
function Stepper({ label, value, onStep, min = false, max = false, compact = false }: {
  compact?: boolean; label: string; value: string; onStep: (direction: 1 | -1) => void; min?: boolean; max?: boolean;
}) {
  const colors = useColors();
  const t = useT();
  const step = (direction: 1 | -1, off: boolean) => (
    <Pressable onPress={() => onStep(direction)} disabled={off} hitSlop={4} importantForAccessibility="no" accessibilityElementsHidden
      style={({ pressed }) => [styles.step, compact && styles.stepCompact, { opacity: off ? 0.35 : pressed ? 0.55 : 1 }]}>
      <SymbolView name={direction > 0 ? "plus" : "minus"} size={17} weight="medium" tintColor={colors.text} />
    </Pressable>
  );
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: "increment", label: t("Mais") }, { name: "decrement", label: t("Menos") }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === "increment" && !max) onStep(1);
        if (nativeEvent.actionName === "decrement" && !min) onStep(-1);
      }}
      style={[styles.stepper, { backgroundColor: colors.surfaceSunken, borderColor: colors.line }]}>
      {step(-1, min)}
      <Text style={[styles.stepValue, compact && styles.stepValueCompact, { color: colors.text }]}>{value}</Text>
      {step(1, max)}
    </View>
  );
}

/** Time with the system wheel, and how long the task takes. Without a time the task has no duration either. */
export function TimeSheet({ time, durationMinutes, onSave, inline, back = "chevron.left", onBack }: Page & {
  time: string | null; durationMinutes: number | null; onSave: (time: string | null, durationMinutes: number | null) => void;
}) {
  const t = useT();
  const colors = useColors();
  const { reference, timeFormat } = useApp();
  const [value, setValue] = useState(() => time ?? nextHour());
  const [duration, setDuration] = useState(durationMinutes ?? 0);
  const end = duration ? timeEnd(value, duration) : null;
  const save = (next: string | null) => { onSave(next, next && duration ? duration : null); onBack(); };
  return (
    <ContentSheet inline={inline} onDismiss={onBack}>
      <SheetHeading title={t("Hora")} back={back} backLabel={t(back === "xmark" ? "Fechar" : "Voltar")} saveLabel={t("Salvar")}
        onBack={onBack} onSave={() => save(value)} />
      <NativeHost matchContents={{ vertical: true }} style={styles.wheel}>
        <DatePicker selection={fromCivil(reference, value)} displayedComponents={["hourAndMinute"]}
          modifiers={[datePickerStyle("wheel"), labelsHidden(), frame({ maxWidth: 10000 })]} onDateChange={(next) => setValue(civilTime(next))} />
      </NativeHost>
      <View style={[styles.rule, { backgroundColor: colors.line }]} />
      <View style={styles.row}>
        <Text style={[styles.label, { color: colors.text }]}>{t("Duração")}</Text>
        <Stepper label={t("Duração")} value={duration ? durationLabel(duration) : "—"} min={!duration} max={duration >= 24 * 60}
          onStep={(direction) => setDuration(stepDuration(duration, direction))} />
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.end, { color: colors.text2 }]}>
        {end ? t(end.nextDay ? "Termina amanhã às {0}" : "Termina às {0}", [formatTime(end.end, timeFormat)]) : t("Sem duração")}
      </Text>
      {time && (
        <Pressable onPress={() => save(null)} accessibilityRole="button" style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[styles.removeLabel, { color: colors.late }]}>{t("Remover horário")}</Text>
        </Pressable>
      )}
    </ContentSheet>
  );
}

const UNITS = Object.keys(REPEAT_UNITS) as RepeatUnit[];

/** The system segmented control; `off` turns it off whole, as SwiftUI ignores a single disabled segment. */
function Choice<T extends string>({ value, options, label, onChange, grow = false, off = false }: {
  value: T; grow?: boolean; off?: boolean; options: { value: T; label: string }[]; label: string; onChange: (value: T) => void;
}) {
  return (
    <NativeHost matchContents={{ vertical: true }} style={grow && styles.grow}>
      <Picker selection={value} onSelectionChange={(next: T) => onChange(next)} modifiers={[pickerStyle("segmented"), labelsHidden(), accessibilityLabel(label), disabled(off)]}>
        {options.map((option) => (
          <SwiftText key={option.value} modifiers={[tag(option.value)]}>{option.label}</SwiftText>
        ))}
      </Picker>
    </NativeHost>
  );
}

/** A repetition with an interval, counted from completion or ending on the deadline. */
export function RepeatSheet({ value, date, deadline, onSave, inline, back = "chevron.left", onBack }: Page & {
  value: RepeatRule | null; date: string; deadline: string | null; onSave: (rule: RepeatRule) => void;
}) {
  const t = useT();
  const colors = useColors();
  const [interval, setInterval] = useState(value?.frequency === "weekdays" ? 1 : value?.interval ?? 1);
  const [unit, setUnit] = useState<RepeatUnit>(value && value.frequency !== "weekdays" ? value.frequency : "weekly");
  const [basis, setBasis] = useState(value?.basis ?? "scheduled");
  const [ends, setEnds] = useState(value?.endsAtDeadline && deadline ? "deadline" : "never");
  const rule: RepeatRule = {
    frequency: unit, ...interval > 1 && { interval }, ...basis === "completion" && { basis },
    ...ends === "deadline" && deadline && { endsAtDeadline: true },
  };
  const detail = [
    repeatMenuHint(unit, date, t),
    basis === "scheduled" && t("a partir de {0}", [dayMonth(date)]),
    rule.endsAtDeadline && deadline && t("até {0}", [dayMonth(deadline)]),
  ].filter(Boolean).join(", ");
  return (
    <ContentSheet inline={inline} onDismiss={onBack}>
      <SheetHeading title={t("Personalizar")} back={back} backLabel={t(back === "xmark" ? "Fechar" : "Voltar")} saveLabel={t("Salvar")}
        onBack={onBack} onSave={() => { onSave(rule); onBack(); }} />
      <View style={styles.form}>
        <View accessible accessibilityLiveRegion="polite" style={[styles.summary, { backgroundColor: colors.accentSoft }]}>
          <Text style={[styles.summaryTitle, { color: colors.accentText }]}>{recurrenceLabel(rule)}</Text>
          {!!detail && <Text style={[styles.summaryDetail, { color: colors.text2 }]}>{detail}</Text>}
        </View>
        <Text style={[styles.legend, { color: colors.text2 }]}>{t("Cada")}</Text>
        <View style={styles.every}>
          <Stepper compact label={t("Cada")} value={String(interval)} min={interval <= 1} max={interval >= 999}
            onStep={(direction) => setInterval(Math.min(999, Math.max(1, interval + direction)))} />
          <Choice grow label={t("Unidade")} value={unit} onChange={setUnit}
            options={UNITS.map((option) => ({ value: option, label: t(REPEAT_UNITS[option][interval > 1 ? 1 : 0]) }))} />
        </View>
        <Text style={[styles.legend, { color: colors.text2 }]}>{t("Conta a partir da")}</Text>
        <Choice label={t("Conta a partir da")} value={basis} onChange={setBasis}
          options={[{ value: "scheduled", label: t("Data agendada") }, { value: "completion", label: t("Conclusão") }]} />
        <Text style={[styles.legend, { color: colors.text2 }]}>{t("Termina")}</Text>
        <Choice label={t("Termina")} value={deadline ? ends : "never"} onChange={setEnds} off={!deadline}
          options={[{ value: "never", label: t("Nunca") }, { value: "deadline", label: t("No prazo") }]} />
        {!deadline && <Text style={[styles.hint, { color: colors.text2 }]}>{t("Defina um prazo na tarefa para terminar nele.")}</Text>}
      </View>
    </ContentSheet>
  );
}

const styles = StyleSheet.create({
  wheel: { marginHorizontal: 16, marginTop: 8 },
  rule: { height: StyleSheet.hairlineWidth, marginHorizontal: 16, marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 14 },
  label: { fontFamily: fonts.semibold, fontSize: 16 },
  end: { alignSelf: "flex-end", paddingHorizontal: 20, paddingTop: 6, fontFamily: fonts.text, fontSize: 13 },
  remove: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 16, marginTop: 10 },
  removeLabel: { fontFamily: fonts.semibold, fontSize: 16 },
  stepper: { flexDirection: "row", alignItems: "center", height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  step: { width: 44, height: 40, alignItems: "center", justifyContent: "center" },
  stepCompact: { width: 34 },
  stepValueCompact: { minWidth: 30 },
  stepValue: { minWidth: 44, textAlign: "center", fontFamily: fonts.semibold, fontSize: 16, fontVariant: ["tabular-nums"] },
  form: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  summary: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 4, marginBottom: 8 },
  summaryTitle: { fontFamily: fonts.bold, fontSize: 19 },
  summaryDetail: { fontFamily: fonts.text, fontSize: 13 },
  legend: { fontFamily: fonts.semibold, fontSize: 13, paddingHorizontal: 4, marginTop: 4 },
  every: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  hint: { fontFamily: fonts.text, fontSize: 13, paddingHorizontal: 4 },
});
