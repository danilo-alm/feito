import { Button, Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, disabled, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { NativeHost } from "./native-host";
import { Text } from "./text";
import { fonts, useColors } from "./theme";

export const slideTiming = { duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
export const sheetEntrance = SlideInDown.duration(slideTiming.duration).easing(slideTiming.easing);

/** A sheet's round glass button: close or back on the left, save on the right. */
export function SheetAction({ icon, label, onPress, unavailable = false }: {
  icon: "xmark" | "chevron.left" | "checkmark"; label: string; onPress: () => void; unavailable?: boolean;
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

/** The heading every picker sheet shares: a round button on each side and the title between them. */
export function SheetHeading({ title, back, backLabel, saveLabel, onBack, onSave, unavailable }: {
  title: string; back: "xmark" | "chevron.left"; backLabel: string; saveLabel: string;
  onBack: () => void; onSave: () => void; unavailable?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={styles.heading}>
      <SheetAction icon={back} label={backLabel} onPress={onBack} />
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
      <SheetAction icon="checkmark" label={saveLabel} onPress={onSave} unavailable={unavailable} />
    </View>
  );
}

/**
 * A sheet as tall as what it holds, over a scrim: tapping the scrim or pulling the sheet down goes back.
 * `inline` draws it inside a modal that is already open, as the date sheet does with its pages.
 */
export function ContentSheet({ inline, onDismiss, children }: { inline?: boolean; onDismiss: () => void; children: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const offset = useSharedValue(0);
  const pull = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-14, 14],
    onUpdate: ({ translationY }) => { offset.value = Math.max(0, translationY); },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      if (!canceled && translationY + velocityY * 0.12 > 64) scheduleOnRN(onDismiss);
      else offset.value = withTiming(0, slideTiming);
    },
  });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
  const content = (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <View style={[styles.layer, { paddingTop: insets.top + 8 }]}>
        <Animated.View entering={FadeIn} style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        </Animated.View>
        <GestureDetector gesture={pull}>
          <Animated.View entering={sheetEntrance} accessibilityViewIsModal onAccessibilityEscape={onDismiss}
            style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine, paddingBottom: Math.max(insets.bottom, 12) }, moved]}>
            <View style={styles.grab}><View style={[styles.handle, { backgroundColor: colors.lineStrong }]} /></View>
            {children}
          </Animated.View>
        </GestureDetector>
      </View>
    </GestureHandlerRootView>
  );
  return inline ? content : <Modal transparent animationType="none" onRequestClose={onDismiss}>{content}</Modal>;
}

export const sheetStyles = StyleSheet.create({
  sheet: {
    width: "100%", maxWidth: 560, overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 18, borderTopRightRadius: 18,
  },
  layer: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  grab: { height: 20, alignItems: "center", justifyContent: "center" },
  handle: { width: 40, height: 5, borderRadius: 3 },
});

const styles = StyleSheet.create({
  ...sheetStyles,
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, minHeight: 44, gap: 8 },
  title: { flexShrink: 1, textAlign: "center", fontFamily: fonts.bold, fontSize: 17 },
  control: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
