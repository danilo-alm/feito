import { Button, Capsule, Image, Menu } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, disabled, foregroundStyle, frame, glassEffect, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView, type SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useAmbience } from "../data/ambience";
import { IconPlus } from "./icons";
import { NativeHost } from "./native-host";
import { useColors, SIZES } from "./theme";

/**
 * A capsule that floats over the wallpaper, such as a group's heading. On iOS it is the system's
 * Liquid Glass; elsewhere it is the card's surface lifted by elevation 1, as Material 3's elevated chips.
 */
export function GlassCapsule({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const colors = useColors();
  if (Platform.OS !== "ios") {
    return <View style={[styles.capsule, styles.raised, { backgroundColor: colors.surface, borderRadius: 8 }, style]}>{children}</View>;
  }
  return (
    <View style={[styles.capsule, style]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <NativeHost style={StyleSheet.absoluteFill}>
          <Capsule modifiers={[foregroundStyle("#00000000"), frame({ maxWidth: 10000, maxHeight: 10000 }),
            glassEffect({ glass: { variant: "regular" }, shape: "capsule" })]} />
        </NativeHost>
      </View>
      {children}
    </View>
  );
}

/** The round button beside a heading that adds a task to the group: glass on iOS, a raised surface elsewhere. */
export function GlassAddButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <GlassIconButton icon="plus" label={label} onPress={onPress} plain={useAmbience().face === "classic"} />;
}

/** A round glass button with a system symbol, such as + beside a heading or the sidebar's toggle. */
export function GlassIconButton({ icon, label, onPress, plain, disabled: off }: {
  icon: SFSymbol; label: string; onPress: () => void; plain?: boolean; disabled?: boolean;
}) {
  const colors = useColors();
  if (plain) {
    // The classic face has no glass: a bare icon, as the web's `.icon-btn`.
    return (
      <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off }} hitSlop={5}
        style={({ pressed }) => [styles.round, pressed && { backgroundColor: colors.hover }, off && styles.off]}>
        <SymbolView name={icon} size={16} tintColor={colors.text2} />
      </Pressable>
    );
  }
  if (Platform.OS !== "ios") {
    return (
      <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off }} hitSlop={5}
        style={({ pressed }) => [styles.round, styles.raised, { backgroundColor: pressed ? colors.hover : colors.surface }, off && styles.off]}>
        {icon === "plus" ? <IconPlus size={16} color={colors.text2} strokeWidth={2.2} /> : <SymbolView name={icon} size={16} tintColor={colors.text2} />}
      </Pressable>
    );
  }
  return (
    <NativeHost matchContents>
      <Button onPress={onPress} modifiers={[buttonStyle("glass"), buttonBorderShape("circle"), tint(colors.text2), disabled(!!off), accessibilityLabel(label)]}>
        <Image systemName={icon} size={15} modifiers={[frame({ width: 20, height: 20 })]} />
      </Button>
    </NativeHost>
  );
}

/**
 * The round ⋯ beside a heading that opens its menu, the same glass circle as `GlassAddButton`. The
 * menu is the system's, so it exists only on iOS.
 */
export function GlassMenuButton({ label, children }: { label: string; children: ReactNode }) {
  const colors = useColors();
  // The classic face has no glass: the ⋯ is a bare icon, as the web's `.icon-btn`.
  const plain = useAmbience().face === "classic";
  if (Platform.OS !== "ios") return null;
  return (
    <NativeHost matchContents>
      <Menu label={<Image systemName="ellipsis" size={15} modifiers={[frame({ width: plain ? 34 : 20, height: plain ? 34 : 20 })]} />}
        modifiers={plain ? [buttonStyle("plain"), tint(colors.text2), accessibilityLabel(label)]
          : [buttonStyle("glass"), buttonBorderShape("circle"), tint(colors.text2), accessibilityLabel(label)]}>
        {children}
      </Menu>
    </NativeHost>
  );
}

const styles = StyleSheet.create({
  capsule: { minHeight: SIZES.control, borderRadius: SIZES.control / 2, flexDirection: "row", alignItems: "center" },
  round: { width: SIZES.control, height: SIZES.control, borderRadius: SIZES.control / 2, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.5 },
  raised: { elevation: 1, shadowColor: "#1E1C14", shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
});
