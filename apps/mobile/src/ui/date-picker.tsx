import { useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { datePickerDays, datePickerRange } from "@feito/ui/client/date-picker";
import { dayMonth, dayOfMonth, dueTone, longDate, monthHeading, monthStart, parseDueInput, weekdayShort, weekHead } from "@feito/ui/client/dates";
import { quickDates } from "@feito/ui/client/task-options";
import { IconDateShortcut, IconDay } from "./icons";
import { useT } from "./i18n";
import { Text, TextInput } from "./text";
import { fonts, useColors, useDueTone } from "./theme";
import { SymbolView } from "expo-symbols";

type DatePickerProps = {
  value: string | null;
  reference: string;
  label: string;
  clearLabel?: string;
  min?: string;
  /** In the quick-add modal the picker is presented above the card in the same native modal. */
  inline?: boolean;
  footer?: ReactNode;
  onPick: (date: string | null) => void;
  onClose: () => void;
};

export function DatePickerSheet({ value, reference, label, clearLabel, min, inline, footer, onPick, onClose }: DatePickerProps) {
  const t = useT();
  const colors = useColors();
  const tone = useDueTone();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState("");
  const [month, setMonth] = useState(() => monthStart(value ?? reference));
  const { first, last } = datePickerRange(value, reference, min);
  const parsed = input.trim() ? parseDueInput(input, reference) : null;
  const typed = parsed && (!min || parsed >= min) ? parsed : null;
  const options = quickDates(reference).filter(({ date }) => !min || date >= min);
  const shortcutTones = { today: "today", tomorrow: "tomorrow", weekend: "weekend", nextWeek: "later" } as const;
  const close = () => { Keyboard.dismiss(); onClose(); };
  const pick = (date: string | null) => { onPick(date); close(); };

  const content = (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.layer}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} onPress={close}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View accessibilityViewIsModal onAccessibilityEscape={close}
        style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine, marginTop: insets.top + 8 }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{label}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Fechar")} onPress={close} style={styles.control}>
            <SymbolView name="xmark" size={16} tintColor={colors.text2} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <TextInput value={input} onChangeText={setInput} accessibilityLabel={t("Digite um vencimento")}
            placeholder={t("Digite um vencimento: sexta, 25/12…")} placeholderTextColor={colors.text2}
            style={[styles.input, { color: colors.text, borderColor: colors.lineStrong }]} autoCorrect={false}
            autoCapitalize="none" returnKeyType="done" onSubmitEditing={() => { if (typed) pick(typed); }} />
          {!!input.trim() && (
            typed ? (
              <Pressable accessibilityRole="button" onPress={() => pick(typed)}
                style={[styles.typed, { backgroundColor: tone(dueTone(typed, reference)).soft }]}>
                <Text style={[styles.optionName, { color: colors.text }]}>{longDate(typed)} · {typed.slice(0, 4)}</Text>
              </Pressable>
            ) : (
              <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: colors.text2 }]}>{t("Não reconheci essa data")}</Text>
            )
          )}
          <View style={styles.options}>
            {options.map(({ key, label, date }) => {
              const selected = date === value;
              const color = tone(shortcutTones[key]).color;
              return (
                <View key={key} style={styles.optionCell}>
                  <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => pick(date)}
                    style={({ pressed }) => [styles.option, {
                      borderColor: selected ? colors.accent : colors.line,
                      backgroundColor: selected ? colors.accentSoft : pressed ? colors.hover : colors.overlay,
                    }]}>
                    {key === "today"
                      ? <IconDay day={dayOfMonth(reference)} size={22} color={color} />
                      : <IconDateShortcut kind={key} size={22} color={color} />}
                    <View style={styles.caption}>
                      <Text style={[styles.optionName, { color: colors.text }]}>{t(label)}</Text>
                      <Text style={[styles.hint, { color: colors.text2 }]}>{key === "nextWeek" ? dayMonth(date) : weekdayShort(date).toLowerCase()}</Text>
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </View>
          <View style={[styles.calendar, { borderColor: colors.line }]}>
            <View style={styles.monthBar}>
              <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.month, { color: colors.text }]}>{monthHeading(month)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t("Mês anterior")} accessibilityState={{ disabled: month <= first }}
                disabled={month <= first} onPress={() => setMonth(monthStart(month, -1))} style={styles.control}>
                <SymbolView name="chevron.left" size={15} tintColor={month <= first ? colors.text3 : colors.text2} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("Voltar para hoje")}
                onPress={() => setMonth(monthStart(min ?? reference))} style={styles.control}>
                <SymbolView name="circle" size={12} tintColor={colors.text2} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("Próximo mês")} accessibilityState={{ disabled: month >= last }}
                disabled={month >= last} onPress={() => setMonth(monthStart(month, 1))} style={styles.control}>
                <SymbolView name="chevron.right" size={15} tintColor={month >= last ? colors.text3 : colors.text2} />
              </Pressable>
            </View>
            <View style={styles.grid}>
              {weekHead().map((day, index) => (
                <Text key={index} accessible={false} importantForAccessibility="no" style={[styles.weekday, { color: colors.text2 }]}>{day}</Text>
              ))}
              {datePickerDays(month).map((date, index) => {
                if (!date) return <View key={index} style={styles.cell} />;
                const selected = date === value;
                const today = date === reference;
                const disabled = !!min && date < min;
                return (
                  <View key={date} style={styles.cell}>
                    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
                      accessibilityLabel={longDate(date)} accessibilityHint={today ? t("Hoje") : undefined} onPress={() => pick(date)}
                      style={({ pressed }) => [styles.day, { backgroundColor: selected ? colors.accent : pressed ? colors.hover : "transparent" }]}>
                      <Text style={[styles.dayText, {
                        color: selected ? colors.onAccent : disabled || date < reference ? colors.text3 : today ? colors.accentText : colors.text,
                        fontFamily: selected || today ? fonts.bold : fonts.text,
                      }]}>{dayOfMonth(date)}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
          {clearLabel && (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: !value }} onPress={() => pick(null)}
              style={({ pressed }) => [styles.clear, { backgroundColor: pressed ? colors.hover : colors.surfaceSunken }]}>
              <IconDateShortcut kind="clear" size={19} color={colors.text2} />
              <Text style={[styles.optionName, { color: colors.text }]}>{clearLabel}</Text>
            </Pressable>
          )}
          {footer && <View style={[styles.footer, { borderColor: colors.line }]}>{footer}</View>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
  return inline ? content : <Modal transparent animationType="fade" onRequestClose={close}>{content}</Modal>;
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    alignSelf: "center", width: "100%", maxWidth: 480, flexShrink: 1, overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 18, borderTopRightRadius: 18,
  },
  heading: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, paddingTop: 4 },
  title: { flex: 1, fontFamily: fonts.bold, fontSize: 17 },
  control: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontFamily: fonts.text, fontSize: 16 },
  typed: { minHeight: 42, paddingHorizontal: 12, justifyContent: "center", borderRadius: 10 },
  options: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, rowGap: 8 },
  optionCell: { width: "50%", paddingHorizontal: 4 },
  option: { flex: 1, minHeight: 56, flexDirection: "row", alignItems: "center", padding: 9, gap: 8, borderRadius: 10, borderWidth: 1 },
  caption: { flex: 1, gap: 2 },
  optionName: { fontFamily: fonts.semibold, fontSize: 14 },
  hint: { fontFamily: fonts.text, fontSize: 13 },
  calendar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 2 },
  monthBar: { flexDirection: "row", alignItems: "center", paddingLeft: 4 },
  month: { flex: 1, fontFamily: fonts.bold, fontSize: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "14.2857%", alignItems: "center" },
  weekday: { width: "14.2857%", textAlign: "center", paddingVertical: 5, fontFamily: fonts.semibold, fontSize: 12 },
  day: { minHeight: 44, width: "100%", maxWidth: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  dayText: { fontSize: 16, fontVariant: ["tabular-nums"] },
  clear: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 10 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
});
