import { Button, Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, disabled, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useEffect, useState, type ReactNode } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { DATE_SHEET_HEIGHT, datePickerDays, datePickerMonths, useDatePickerDraft } from "@feito/ui/client/date-picker";
import { dayOfMonth, longDate, monthHeading, weekdayShort, weekHead } from "@feito/ui/client/dates";
import { quickDates } from "@feito/ui/client/task-options";
import { IconDateShortcut, IconDay } from "./icons";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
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
  footer?: ReactNode;
  accessory?: { label: string; content: ReactNode; onClose: () => void; onSave: () => void };
  onPick: (date: string | null) => void;
  onClose: () => void;
};

const DAY_HEIGHT = 42;
const MONTH_HEADING = 34;
const shortcutTones = { today: "today", tomorrow: "tomorrow", weekend: "weekend", nextWeek: "later" } as const;

export function DatePickerSheet({ value, reference, label, clearLabel, min, inline, footer, onPick, onClose, accessory }: DatePickerProps) {
  const t = useT();
  const colors = useColors();
  const tone = useDueTone();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [available, setAvailable] = useState(windowHeight - insets.top - 8);
  const [expanded, setExpanded] = useState(false);
  const draft = useDatePickerDraft(value, reference, min);
  const rest = Math.min(available, windowHeight * DATE_SHEET_HEIGHT);
  const full = Math.max(rest, available);
  const height = expanded ? full : rest;
  const position = useSharedValue(height);
  useEffect(() => { position.value = withSpring(height, { damping: 30, stiffness: 300 }); }, [position, height]);
  const options = quickDates(reference).filter(({ date }) => !min || date >= min);

  const close = () => { Keyboard.dismiss(); onClose(); };
  const save = () => { if (draft.canSave) { onPick(draft.date); close(); } };
  const toggle = () => setExpanded(!expanded);

  const grab = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-14, 14],
    onActivate: () => cancelAnimation(position),
    onUpdate: ({ translationY }) => { position.value = Math.min(full, Math.max(0, height - translationY)); },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      const projected = translationY + velocityY * 0.12;
      if (!canceled && projected > 48 && !expanded) scheduleOnRN(close);
      else if (!canceled && (projected < -48 && !expanded || projected > 48 && expanded)) scheduleOnRN(toggle);
      else position.value = withSpring(height, { damping: 30, stiffness: 300 });
    },
  });
  const sheetSize = useAnimatedStyle(() => ({ height: position.value }));
  const closeTop = accessory?.onClose ?? close;

  const content = (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={StyleSheet.absoluteFill}>
        <View style={[styles.layer, { paddingTop: insets.top + 8 }]} onLayout={({ nativeEvent }) =>
          setAvailable(Math.max(0, nativeEvent.layout.height - insets.top - 8))}>
          <Animated.View entering={FadeIn} style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeTop} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          </Animated.View>
          <Animated.View entering={SlideInDown.springify().damping(30)} accessibilityViewIsModal onAccessibilityEscape={closeTop}
            style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine }, sheetSize]}>
            <GestureDetector gesture={grab}>
              <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded }}
                accessibilityLabel={t(expanded ? "Reduzir painel" : "Expandir painel")} style={styles.grab}>
                <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
              </Pressable>
            </GestureDetector>
            <View style={styles.heading}>
              <SheetAction icon="xmark" label={t("Fechar")} onPress={closeTop} />
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{accessory?.label ?? label}</Text>
              <SheetAction icon="checkmark" label={t("Salvar")} onPress={accessory?.onSave ?? save}
                unavailable={!accessory && !draft.canSave} />
            </View>
            {accessory && <ScrollView keyboardShouldPersistTaps="handled" style={styles.days}>{accessory.content}</ScrollView>}
            <View style={accessory ? styles.hidden : styles.contents} accessibilityElementsHidden={!!accessory}
              importantForAccessibility={accessory ? "no-hide-descendants" : "auto"}>
              <Calendar value={value} selected={draft.date} reference={reference} min={min} onPick={draft.choose}
                shortcuts={(
                  <>
                    <View style={styles.field}>
                      <TextInput value={draft.text} onChangeText={draft.setInput} accessibilityLabel={t("Digite um vencimento")}
                        placeholder={t("Digite um vencimento: sexta, 25/12…")} placeholderTextColor={colors.text2}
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
                  </>
                )} />
              <View style={{ paddingBottom: Math.max(insets.bottom, 8) }}>
                {footer && <View style={[styles.footer, { borderColor: colors.line }]}>{footer}</View>}
              </View>
            </View>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </GestureHandlerRootView>
  );
  return inline ? content : <Modal transparent animationType="none" onRequestClose={closeTop}>{content}</Modal>;
}

function SheetAction({ icon, label, onPress, unavailable = false }: {
  icon: "xmark" | "checkmark"; label: string; onPress: () => void; unavailable?: boolean;
}) {
  const colors = useColors();
  const primary = icon === "checkmark";
  return Platform.OS === "ios" ? (
    <NativeHost matchContents>
      <Button onPress={onPress} modifiers={[buttonStyle(primary ? "glassProminent" : "glass"), buttonBorderShape("circle"),
        tint(primary ? colors.accent : colors.text2), accessibilityLabel(label), disabled(unavailable)]}>
        <Image systemName={icon} size={17} color={primary && !unavailable ? colors.onAccent : undefined}
          modifiers={[frame({ width: 24, height: 24 })]} />
      </Button>
    </NativeHost>
  ) : (
    <Pressable onPress={onPress} style={styles.control} disabled={unavailable} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: unavailable }}>
      <SymbolView name={icon} size={17} tintColor={unavailable ? colors.text3 : colors.text} />
    </Pressable>
  );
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
      keyboardShouldPersistTaps="handled" bounces={false}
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
  hidden: { display: "none" },
  layer: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    width: "100%", maxWidth: 560, overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 18, borderTopRightRadius: 18,
  },
  grab: { height: 20, alignItems: "center", justifyContent: "center" },
  handle: { width: 40, height: 5, borderRadius: 3 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, minHeight: 44, gap: 8 },
  title: { flexShrink: 1, textAlign: "center", fontFamily: fonts.bold, fontSize: 17 },
  control: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  field: { paddingHorizontal: 12, paddingVertical: 6 },
  input: { minHeight: 40, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontFamily: fonts.text, fontSize: 16 },
  options: { paddingHorizontal: 12, paddingVertical: 2, borderBottomWidth: StyleSheet.hairlineWidth, borderTopWidth: StyleSheet.hairlineWidth },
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
