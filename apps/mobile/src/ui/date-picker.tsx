import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { DATE_SHEET_HEIGHT, datePickerDays, datePickerMonths, useDatePickerDraft } from "@feito/ui/client/date-picker";
import { dayOfMonth, longDate, monthHeading, weekdayShort, weekHead } from "@feito/ui/client/dates";
import { quickDates } from "@feito/ui/client/task-options";
import { ScheduleFooter, type DateSchedule } from "./schedule-controls";
import { RepeatSheet, TimeSheet } from "./schedule-sheets";
import { SheetHeading, slideTiming } from "./sheet-chrome";
import { IconDateShortcut, IconDay } from "./icons";
import { useT } from "./i18n";
import { Text, TextInput } from "./text";
import { fonts, useColors, useDueTone } from "./theme";

type DatePickerProps = {
  value: string | null;
  reference: string;
  label: string;
  clearLabel?: string;
  min?: string;
  /** The quick-add card and its date sheet share one native modal. */
  inline?: boolean;
  schedule?: DateSchedule;
  onPick: (date: string | null) => void;
  onClose: () => void;
};

const leaveTiming = { duration: 220, easing: Easing.bezier(0.4, 0, 0.7, 1) };
/** The detail sheet's spring: a drag lands where the finger threw it, with a little give. */
const spring = { damping: 32, stiffness: 320, mass: 1 };

const DAY_HEIGHT = 42;
const MONTH_HEADING = 34;
const shortcutTones = { today: "today", tomorrow: "tomorrow", weekend: "weekend", nextWeek: "later" } as const;

export function DatePickerSheet({ value, reference, label, clearLabel, min, inline, schedule, onPick, onClose }: DatePickerProps) {
  const t = useT();
  const colors = useColors();
  const tone = useDueTone();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [available, setAvailable] = useState(windowHeight - insets.top - 8);
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState<"time" | "repeat" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const draft = useDatePickerDraft(value, reference, min);
  const rest = Math.min(available, windowHeight * DATE_SHEET_HEIGHT);
  const full = Math.max(rest, available);
  const height = expanded ? full : rest;
  // The sheet's height moves between rest and full screen; `drop` slides it down, to come in and to leave.
  const size = useSharedValue(height);
  const drop = useSharedValue(windowHeight);
  const bounds = useSharedValue({ rest, full });
  const target = useSharedValue(height);
  const start = useSharedValue(0);
  const closing = useRef(false);
  useEffect(() => { drop.value = withTiming(0, slideTiming); }, [drop]);
  useEffect(() => {
    bounds.value = { rest, full };
    // A drag that already landed here keeps its own spring.
    if (target.value !== height) size.value = withSpring(height, spring);
    target.value = height;
  }, [bounds, size, target, height, rest, full]);
  const options = quickDates(reference).filter(({ date }) => !min || date >= min);

  /** Slides the sheet down under the scrim and only then lets it go, from a tap outside, a button or a throw. */
  const close = (velocity?: number) => {
    if (closing.current) return;
    closing.current = true;
    Keyboard.dismiss();
    setLeaving(true);
    const gone = (finished?: boolean) => { "worklet"; if (finished !== false) scheduleOnRN(onClose); };
    const distance = size.value + 24;
    drop.value = velocity === undefined ? withTiming(distance, leaveTiming, gone)
      : withSpring(distance, { ...spring, velocity, overshootClamping: true }, gone);
  };
  const canSave = draft.canSave && (draft.date !== null || !!clearLabel);
  const save = () => { if (canSave) { onPick(draft.date); close(); } };
  const toggle = () => setExpanded(!expanded);
  const landed = (open: boolean) => {
    if (open !== expanded) void Haptics.selectionAsync();
    setExpanded(open);
  };
  const thrown = (velocity: number) => close(velocity);

  const grab = usePanGesture({
    enabled: !leaving,
    activeOffsetY: [-6, 6],
    failOffsetX: [-14, 14],
    onActivate: () => {
      cancelAnimation(size);
      cancelAnimation(drop);
      start.value = size.value - drop.value;
    },
    onUpdate: ({ translationY }) => {
      const { rest: low, full: high } = bounds.value;
      const shown = start.value - translationY;
      // Past full screen it resists, as system sheets do; below rest the whole sheet follows the finger down.
      if (shown > high) { size.value = high + (shown - high) / 4; drop.value = 0; }
      else if (shown >= low) { size.value = shown; drop.value = 0; }
      else { size.value = low; drop.value = low - shown; }
    },
    onDeactivate: ({ velocityY }) => {
      const { rest: low, full: high } = bounds.value;
      const projected = size.value - drop.value - velocityY * 0.18;
      const stops = [high, low, 0];
      let best = stops[0]!;
      for (const stop of stops) if (Math.abs(stop - projected) < Math.abs(best - projected)) best = stop;
      if (best === 0) { scheduleOnRN(thrown, velocityY); return; }
      target.value = best;
      size.value = withSpring(best, { ...spring, velocity: -velocityY });
      drop.value = withSpring(0, { ...spring, velocity: velocityY, overshootClamping: true });
      scheduleOnRN(landed, best === high && high > low);
    },
  });
  const sheetSize = useAnimatedStyle(() => ({ height: size.value, transform: [{ translateY: drop.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(drop.value, [0, Math.max(1, bounds.value.rest)], [1, 0], Extrapolation.CLAMP),
  }));
  const scheduleDate = draft.date ?? value ?? reference;

  // Hora and Personalizar are sheets of their own, as tall as what they hold; going back returns to the dates.
  if (schedule && page) {
    const pageSheet = page === "time"
      ? <TimeSheet inline time={schedule.time} durationMinutes={schedule.durationMinutes} onSave={schedule.onTime} onBack={() => setPage(null)} />
      : <RepeatSheet inline value={schedule.repeat} date={scheduleDate} deadline={schedule.deadline} onSave={schedule.onRepeat}
          onBack={() => setPage(null)} />;
    return inline ? pageSheet : <Modal transparent animationType="none" onRequestClose={() => setPage(null)}>{pageSheet}</Modal>;
  }

  const content = (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={StyleSheet.absoluteFill}>
        <View style={[styles.layer, { paddingTop: insets.top + 8 }]} pointerEvents={leaving ? "none" : "auto"} onLayout={({ nativeEvent }) =>
          setAvailable(Math.max(0, nativeEvent.layout.height - insets.top - 8))}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          </Animated.View>
          <Animated.View accessibilityViewIsModal onAccessibilityEscape={() => close()}
            style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine }, sheetSize]}>
            <GestureDetector gesture={grab}>
              <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded }}
                accessibilityLabel={t(expanded ? "Reduzir painel" : "Expandir painel")} style={styles.grab}>
                <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
              </Pressable>
            </GestureDetector>
            <SheetHeading title={label} back="xmark" backLabel={t("Fechar")} saveLabel={t("Salvar")} onBack={() => close()} onSave={save}
              unavailable={!canSave} />
            <View style={styles.contents}>
              <Calendar value={value} selected={draft.date} reference={reference} min={min} onPick={draft.choose}
                shortcuts={(
                  <>
                    <View style={styles.field}>
                      <TextInput value={draft.text} onChangeText={draft.setInput} accessibilityLabel={t("Digite uma data")}
                        placeholder={t("Digite uma data: sexta, 25/12…")} placeholderTextColor={colors.text2}
                        style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceSunken, borderColor: colors.line }]}
                        autoCorrect={false} autoCapitalize="none" returnKeyType="done" onFocus={() => setExpanded(true)} onSubmitEditing={save} />
                      {draft.editing && !!draft.text.trim() && !draft.typed && (
                        <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: colors.text2 }]}>{t("Não reconheci essa data")}</Text>
                      )}
                    </View>
                    <View style={[styles.options, { borderColor: colors.line }]}>
                      {options.map(({ key, label, date }) => {
                        const color = tone(shortcutTones[key]).color;
                        return (
                          <Option key={key} label={t(key === "weekend" ? "Este fim de semana" : label)} selected={date === draft.date}
                            onPress={() => draft.choose(date)} compact={!expanded && windowHeight < 760} end={weekdayShort(date).toLowerCase()}
                            icon={key === "today" ? <IconDay day={dayOfMonth(reference)} size={22} color={color} />
                              : <IconDateShortcut kind={key} size={22} color={color} />} />
                        );
                      })}
                      {clearLabel && (
                        <Option label={clearLabel} selected={!draft.editing && !draft.date} compact={!expanded && windowHeight < 760}
                          onPress={() => draft.choose(null)} icon={<IconDateShortcut kind="clear" size={22} color={colors.text2} />} />
                      )}
                    </View>
                    <View style={[styles.divider, { backgroundColor: colors.line }]} />
                  </>
                )} />
            </View>
            <View style={{ paddingBottom: Math.max(insets.bottom, 8) }}>
              {schedule && (
                <View style={[styles.footer, { borderColor: colors.line }]}>
                  <ScheduleFooter schedule={schedule} date={scheduleDate}
                    onTime={() => { Keyboard.dismiss(); setPage("time"); }} onCustomRepeat={() => { Keyboard.dismiss(); setPage("repeat"); }} />
                </View>
              )}
            </View>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </GestureHandlerRootView>
  );
  return inline ? content : <Modal transparent animationType="none" onRequestClose={() => close()}>{content}</Modal>;
}

function Option({ label, selected, icon, end, compact, onPress }: {
  label: string; selected: boolean; icon: ReactNode; end?: string; compact: boolean; onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}
      style={({ pressed }) => [styles.option, { minHeight: compact ? 36 : 44,
        backgroundColor: selected ? colors.accentSoft : pressed ? colors.hover : "transparent" }]}>
      {icon}
      <Text style={[styles.optionName, { color: colors.text }]}>{label}</Text>
      {!!end && <Text style={[styles.hint, { color: colors.text2 }]}>{end}</Text>}
    </Pressable>
  );
}

function Calendar({ value, selected, reference, min, shortcuts, onPick }: {
  value: string | null; selected: string | null; reference: string; min?: string; shortcuts: ReactNode;
  onPick: (date: string) => void;
}) {
  const t = useT();
  const colors = useColors();
  const [months] = useState(() => datePickerMonths(value, reference, min).map((month) => ({ month, days: datePickerDays(month) })));
  return (
    <FlatList data={months} keyExtractor={({ month }) => month} style={styles.days} initialNumToRender={3} windowSize={5}
      keyboardShouldPersistTaps="handled" alwaysBounceVertical
      ListHeaderComponent={(
        <>
          {shortcuts}
          <View style={[styles.grid, styles.monthPadding]}>
            {weekHead().map((day, index) => (
              <Text key={index} accessible={false} importantForAccessibility="no" style={[styles.weekday, { color: colors.text2 }]}>{day}</Text>
            ))}
          </View>
        </>
      )}
      renderItem={({ item }) => (
        <View style={styles.monthPadding}>
          <View style={[styles.monthHeading, { borderColor: colors.line }]}>
            <Text accessibilityRole="header" style={[styles.optionName, { color: colors.text }]}>{monthHeading(item.month)}</Text>
          </View>
          <View style={styles.grid}>
            {item.days.map((date, dayIndex) => {
              if (!date) return <View key={dayIndex} style={styles.cell} />;
              const chosen = date === selected;
              const today = date === reference;
              const unavailable = !!min && date < min;
              return (
                <View key={date} style={styles.cell}>
                  <Pressable accessibilityRole="button" accessibilityState={{ selected: chosen, disabled: unavailable }} disabled={unavailable}
                    accessibilityLabel={longDate(date)} accessibilityHint={today ? t("Hoje") : undefined} onPress={() => onPick(date)}
                    style={({ pressed }) => [styles.day, { backgroundColor: chosen ? colors.accent : pressed ? colors.hover : "transparent" }]}>
                    <Text style={[styles.dayText, {
                      color: chosen ? colors.onAccent : unavailable || date < reference ? colors.text3 : today ? colors.accentText : colors.text,
                      fontFamily: chosen || today ? fonts.bold : fonts.text,
                    }]}>{dayOfMonth(date)}</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      )} />
  );
}

const styles = StyleSheet.create({
  contents: { flex: 1 },
  layer: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    width: "100%", maxWidth: 560, overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 18, borderTopRightRadius: 18,
  },
  grab: { height: 20, alignItems: "center", justifyContent: "center" },
  handle: { width: 40, height: 5, borderRadius: 3 },
  field: { paddingHorizontal: 12, paddingVertical: 6 },
  input: { minHeight: 40, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontFamily: fonts.text, fontSize: 16 },
  options: { paddingHorizontal: 12, paddingTop: 2, borderTopWidth: StyleSheet.hairlineWidth },
  divider: { height: 1, marginHorizontal: 20, marginTop: 10, marginBottom: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, borderRadius: 8 },
  optionName: { flex: 1, fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.text, fontSize: 13 },
  monthPadding: { paddingHorizontal: 12 },
  monthHeading: { height: MONTH_HEADING, justifyContent: "center", paddingHorizontal: 4, paddingTop: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  days: { flex: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "14.2857%", alignItems: "center" },
  weekday: { width: "14.2857%", textAlign: "center", paddingVertical: 3, fontFamily: fonts.semibold, fontSize: 12 },
  day: { height: DAY_HEIGHT, width: "100%", maxWidth: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  dayText: { fontSize: 16, fontVariant: ["tabular-nums"] },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
});
