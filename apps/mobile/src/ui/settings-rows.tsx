import { HStack, Picker, Text as SwiftText, Toggle as SwiftToggle } from "@expo/ui/swift-ui";
import { disabled as disableControl, frame, labelsHidden, pickerStyle, tag, tint, toggleStyle } from "@expo/ui/swift-ui/modifiers";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { NativeHost } from "./native-host";
import { fonts, useColors } from "./theme";

/** `.set-group`: an uppercase heading over a card of rows, and an optional note below it. */
export function SettingsGroup({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.group}>
      {title && <Text style={[styles.groupTitle, { color: colors.text2 }]} accessibilityRole="header">{title.toUpperCase()}</Text>}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>
      {footer && <Text style={[styles.footer, { color: colors.text2 }]}>{footer}</Text>}
    </View>
  );
}

/** Rows in the section pages have no icon, as `.set-panel .set-row>.set-icon` on a phone. */
type RowContent = { icon?: SFSymbol; leading?: ReactNode; label: string; hint?: string; tone?: "brand" | "danger" };

/** `.set-icon` and `.set-text`: the icon, bare and larger than the web's tile, the label and the hint under it. */
function RowText({ icon, leading, label, hint, tone }: RowContent) {
  const colors = useColors();
  const color = tone === "brand" ? colors.accentText : tone === "danger" ? colors.late : colors.text;
  return (
    <>
      {leading && <View style={styles.icon}>{leading}</View>}
      {icon && (
        <View style={styles.icon}>
          <SymbolView name={icon} size={22} tintColor={tone === "brand" ? colors.accentText : colors.text2} />
        </View>
      )}
      <View style={styles.text}>
        <Text style={[styles.label, { color }]}>{label}</Text>
        {hint && <Text style={[styles.hint, { color: colors.text2 }]}>{hint}</Text>}
      </View>
    </>
  );
}

/** `.set-row`: a setting with its control on the right, and anything wider below it. */
export function SettingsRow({ control, extra, first, ...content }: RowContent & { control?: ReactNode; extra?: ReactNode; first?: boolean }) {
  const colors = useColors();
  // As `.set-panel .set-row` on a phone, the text keeps at least 120 points, and the control drops to a line
  // of its own when both do not fit. System controls report their width after the first layout, so it is measured.
  const [width, setWidth] = useState(0);
  const [controlWidth, setControlWidth] = useState(0);
  const stacked = width > 0 && (content.icon || content.leading ? ICON + GAP : 0) + TEXT_MIN + GAP + controlWidth > width;
  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.line }]}>
      <View style={[styles.line, stacked && styles.stacked]} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View style={styles.head}><RowText {...content} /></View>
        {control && (
          <View style={[styles.control, stacked && styles.controlBelow]}
            onLayout={({ nativeEvent }) => setControlWidth(nativeEvent.layout.width)}>{control}</View>
        )}
      </View>
      {extra}
    </View>
  );
}

/** `.set-link`: a row that opens a page, with its current value before the chevron. */
export function SettingsLinkRow({ value, onPress, external, first, ...content }: RowContent & {
  value?: string; onPress: () => void; external?: boolean; first?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole={external ? "link" : "button"} accessibilityHint={value}
      style={({ pressed }) => [styles.row, styles.link, !first && { borderTopWidth: 1, borderTopColor: colors.line }, pressed && { backgroundColor: colors.hover }]}>
      <View style={styles.line}>
        <RowText {...content} />
        {value && <Text style={[styles.value, { color: colors.text2 }]} numberOfLines={1}>{value}</Text>}
        <SymbolView name={external ? "arrow.up.right" : "chevron.right"} size={13} weight="semibold" tintColor={colors.text2} />
      </View>
    </Pressable>
  );
}

/** An iOS settings switch, with any accompanying action aligned in the same SwiftUI stack. */
export function Toggle({ on, label, onChange, disabled = false, leadingControl }: {
  on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void; leadingControl?: ReactNode;
}) {
  const colors = useColors();
  return (
    <NativeHost matchContents>
      <HStack spacing={4} alignment="center">
        {leadingControl}
        <SwiftToggle label={label} isOn={on} onIsOnChange={onChange}
          modifiers={[toggleStyle("switch"), labelsHidden(), tint(colors.accent), disableControl(disabled)]} />
      </HStack>
    </NativeHost>
  );
}

/** A row that is one action across the card, such as Sair da conta. */
export function SettingsActionRow({ label, onPress, tone, first, busy }: {
  label: string; onPress: () => void; tone?: "danger"; first?: boolean; busy?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityState={{ busy }}
      style={({ pressed }) => [styles.row, styles.action, !first && { borderTopWidth: 1, borderTopColor: colors.line },
        pressed && { backgroundColor: colors.hover }]}>
      {busy ? <ActivityIndicator color={colors.text2} />
        : <Text style={[styles.label, { color: tone === "danger" ? colors.late : colors.accentText }]}>{label}</Text>}
    </Pressable>
  );
}

/** The system segmented control, for two or three short choices, as the web's `.seg`. */
export function Segmented<T extends string>({ value, options, label, onChange, width, disabled = false }: {
  value: T; options: { value: T; label: string }[]; label: string; onChange: (value: T) => void; width?: number; disabled?: boolean;
}) {
  return (
    <NativeHost matchContents={width ? true : { vertical: true }}>
      <Picker selection={value} onSelectionChange={(next: T) => onChange(next)}
        modifiers={[pickerStyle("segmented"), labelsHidden(), disableControl(disabled), ...(width ? [frame({ width })] : [])]}>
        {options.map((option) => <SwiftText key={option.value} modifiers={[tag(option.value)]}>{option.label}</SwiftText>)}
      </Picker>
    </NativeHost>
  );
}

/** `.btn` on a phone: a small pill in the accent's soft tint, for the action of a row. */
export function PillButton({ label, onPress, disabled = false, busy = false, accessibilityLabel }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; accessibilityLabel?: string;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || busy, busy }} hitSlop={6}
      style={({ pressed }) => [styles.pill, { backgroundColor: colors.accentSoft, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}>
      <Text style={[styles.pillLabel, { color: colors.accentText, opacity: busy ? 0 : 1 }]}>{label}</Text>
      {busy && <ActivityIndicator style={StyleSheet.absoluteFill} size="small" color={colors.accentText} />}
    </Pressable>
  );
}

/** A row of choices that scrolls sideways inside a card, so long lists take one line on a small screen. */
export function Carousel({ label, children, gap = 10 }: { label: string; children: ReactNode; gap?: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label}
      contentContainerStyle={[styles.carousel, { gap }]}>
      {children}
    </ScrollView>
  );
}

const ICON = 32;
const GAP = 14;
const TEXT_MIN = 120;

const styles = StyleSheet.create({
  group: { gap: 8 },
  groupTitle: { paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.6 },
  card: { borderWidth: 1, borderRadius: 12, overflow: "hidden" },
  footer: { paddingHorizontal: 4, fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  row: { paddingVertical: 12, paddingHorizontal: 16, minHeight: 44, gap: 10 },
  line: { flexDirection: "row", alignItems: "center", gap: 14 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: GAP, flex: 1, minWidth: 0 },
  icon: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  control: { flexShrink: 0, alignItems: "flex-end" },
  controlBelow: { alignSelf: "flex-end" },
  link: { minHeight: 52, justifyContent: "center" },
  action: { alignItems: "center", justifyContent: "center", minHeight: 48 },
  pill: { height: 34, minWidth: 64, paddingHorizontal: 14, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  pillLabel: { fontFamily: fonts.semibold, fontSize: 14 },
  carousel: { paddingHorizontal: 14, paddingVertical: 14 },
  value: { fontFamily: fonts.text, fontSize: 14, maxWidth: 140 },
});
