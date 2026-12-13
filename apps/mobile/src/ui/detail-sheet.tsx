import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStack } from "../navigation";
import { useT } from "./i18n";
import { useColors } from "./theme";

/** Height of the grab handle row, as `.sheet-grab`. */
const GRAB = 24;
/** The resting height of the sheet, as `max-height: min(68dvh, …)` of `.sheet-x`. */
const HALF = 0.68;

const SheetContext = createContext<{ close: () => void } | null>(null);

/** Closes the task sheet with its own animation, then leaves the route. */
export function useDetailSheet() {
  const sheet = useContext(SheetContext);
  if (!sheet) throw new Error("useDetailSheet outside DetailSheet");
  return sheet;
}

/**
 * The task detail as the web's phone sheet (`.dialog.sheet-x`): attached to the bottom, it opens at
 * 68% of the screen, or at the height of its content when that is shorter, and a drag up takes it to
 * the full screen. A drag down from there, or from the top of the content, brings it back or closes it.
 * The scrim is `.scrim`: its color over a light blur of the page.
 */
export function DetailSheet({ children }: { children: ReactNode }) {
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const full = height - insets.top - 8;
  const [contentHeight, setContentHeight] = useState(full);
  const halfY = full - Math.min(height * HALF, contentHeight + GRAB);

  const y = useRef(new Animated.Value(full)).current;
  const stage = useRef<"half" | "full" | "closed">("half");
  const [expanded, setExpanded] = useState(false);
  const scrollY = useRef(0);
  const start = useRef(0);
  const positions = useRef({ full, halfY });
  positions.current = { full, halfY };

  const snap = (to: "half" | "full" | "closed", velocity = 0) => {
    stage.current = to;
    setExpanded(to === "full");
    const { full: closedY, halfY: restY } = positions.current;
    Animated.spring(y, {
      toValue: to === "full" ? 0 : to === "half" ? restY : closedY,
      velocity, damping: 32, stiffness: 320, mass: 1, overshootClamping: to === "closed", useNativeDriver: true,
    }).start(({ finished }) => { if (finished && to === "closed") stack.goBack(); });
  };
  const close = () => snap("closed");

  // Opens at rest, and follows the content while it is at rest and its height changes.
  useEffect(() => { if (stage.current === "half") snap("half"); }, [halfY]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useMemo(() => {
    const vertical = (dx: number, dy: number) => Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx) * 1.5;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      // At rest every vertical drag moves the sheet; at full screen only a drag down from the top of the content.
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => vertical(dx, dy)
        && (stage.current === "half" || (dy > 0 && scrollY.current <= 0)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { y.stopAnimation((value) => { start.current = value; }); },
      onPanResponderMove: (_, { dy }) => {
        const next = start.current + dy;
        // Past the top it resists, as system sheets do.
        y.setValue(next < 0 ? next / 3 : Math.min(next, positions.current.full));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        const { full: closedY, halfY: restY } = positions.current;
        const projected = start.current + dy + vy * 180;
        const targets = [["full", 0], ["half", restY], ["closed", closedY]] as const;
        const [to] = targets.reduce((best, item) => Math.abs(item[1] - projected) < Math.abs(best[1] - projected) ? item : best);
        if (to !== stage.current) void Haptics.selectionAsync();
        snap(to, vy);
      },
      onPanResponderTerminate: () => snap(stage.current === "closed" ? "half" : stage.current),
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The content scrolls only at full screen and when it does not fit: otherwise every drag moves the sheet.
  const scrolls = expanded && contentHeight > full - GRAB;
  const scrim = y.interpolate({ inputRange: [halfY, full], outputRange: [1, 0], extrapolate: "clamp" });
  return (
    <SheetContext.Provider value={{ close }}>
      <View style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: scrim }]}>
          <BlurView intensity={8} tint="default" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel={t("Fechar")} />
        </Animated.View>
        <Animated.View {...pan.panHandlers}
          style={[styles.sheet, { height: full, backgroundColor: colors.bg, transform: [{ translateY: y }] }]}>
          <Pressable onPress={() => snap(expanded ? "half" : "full")} style={styles.grab} accessibilityRole="button"
            accessibilityLabel={expanded ? t("Recolher") : t("Expandir")}>
            <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
          </Pressable>
          <ScrollView scrollEnabled={scrolls} bounces={false} scrollEventThrottle={16} keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={scrolls}
            onScroll={({ nativeEvent }) => { scrollY.current = nativeEvent.contentOffset.y; }}
            onContentSizeChange={(_, contentSize) => setContentHeight(contentSize)}>
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </SheetContext.Provider>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: "hidden",
    shadowColor: "#14140F", shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: -6 },
  },
  grab: { height: GRAB, alignItems: "center", justifyContent: "center" },
  handle: { width: 40, height: 5, borderRadius: 3 },
});
