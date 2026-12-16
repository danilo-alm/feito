import * as Haptics from "expo-haptics";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, ScrollView as GestureScrollView, usePanGesture } from "react-native-gesture-handler";
import Reanimated, {
  cancelAnimation, Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStack } from "../routes";
import { useT } from "./i18n";
import { useWide } from "./layout";
import { useColors } from "./theme";

/** Height of the grab handle row, as `.sheet-grab`. */
const GRAB = 24;
/** The resting height of the sheet, as `max-height: min(68dvh, …)` of `.sheet-x`. */
const HALF = 0.68;

export type DetailSheetControls = { close: () => void };

type SheetProps = {
  children: ReactNode;
  header?: ReactNode;
  editing?: boolean;
  controls?: Ref<DetailSheetControls>;
  onDismiss?: () => void;
};

/**
 * The task detail as the web's phone sheet (`.dialog.sheet-x`): attached to the bottom, it opens at
 * 68% of the screen, or at the height of its content when that is shorter, and a drag up takes it to
 * the full screen. A drag down from there, or from the top of the content, brings it back or closes it.
 * The controls and handle overlay the scroll view, leaving the sheet surface continuous.
 */
export function DetailSheet(props: SheetProps) {
  // Where there is room, as on the iPhone Duo and the iPad, the detail is the desktop's dialog instead.
  return useWide() ? <DetailDialog {...props} /> : <PhoneSheet {...props} />;
}

/**
 * The task detail as the web's desktop dialog (`.pop.dialog.wide`): centred over the scrim, up to 840 points
 * wide, as tall as its content up to the screen less 32 points, scrolling inside past that. It opens rising
 * and growing slightly and closes the other way, as `.dialog-wrap[data-state]` does.
 */
function DetailDialog({ children, header, controls, onDismiss }: SheetProps) {
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const shown = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 200, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [shown]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(shown, { toValue: 0, duration: 140, easing: Easing.bezier(0.4, 0, 1, 1), useNativeDriver: true })
      .start(() => stack.goBack());
  };
  useImperativeHandle(controls, () => ({ close }));
  const maxHeight = height - Math.max(insets.top, 16) - Math.max(insets.bottom, 16);
  return (
    <View style={[StyleSheet.absoluteFill, styles.center]}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss ?? close} accessibilityRole="button" accessibilityLabel={t("Fechar")} />
      </Animated.View>
      <Animated.View accessibilityViewIsModal style={[styles.dialog, {
        width: Math.min(840, width - 32), maxHeight, opacity: shown,
        transform: [
          { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
          { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
        ],
      }]}>
        <View style={[styles.clip, { maxHeight, backgroundColor: colors.surfaceSunken }]}>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}
            contentContainerStyle={header ? styles.dialogInset : undefined}>
            {children}
          </ScrollView>
          {header && <View style={styles.dialogHeader} pointerEvents="box-none">{header}</View>}
        </View>
      </Animated.View>
    </View>
  );
}

/** How far a drag down, at half resistance, must move the sheet while editing to ask to discard. */
const DISMISS_PULL = 60;

const FULL = 0;
const REST = 1;
const CLOSED = 2;
type Stage = typeof FULL | typeof REST | typeof CLOSED;

/** Moves the sheet to a stage with the system sheet's spring. Runs on the UI thread from the drag, and on JS otherwise. */
function settle(y: SharedValue<number>, stage: SharedValue<Stage>, to: Stage, target: number, velocity: number, closed: () => void) {
  "worklet";
  stage.value = to;
  y.value = withSpring(target, { velocity, damping: 32, stiffness: 320, mass: 1, overshootClamping: to === CLOSED },
    (finished) => { if (finished && to === CLOSED) scheduleOnRN(closed); });
}

function PhoneSheet({ children, header, editing = false, controls, onDismiss }: SheetProps) {
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const full = height - insets.top - 8;
  const [contentHeight, setContentHeight] = useState(full);
  const restY = full - Math.min(height * HALF, contentHeight);

  // The position and the drag live on the UI thread, so the sheet follows the finger at the screen's own rate.
  const y = useSharedValue(full);
  const stage = useSharedValue<Stage>(REST);
  const positions = useSharedValue({ full, rest: restY });
  const scrollY = useSharedValue(0);
  const start = useSharedValue(0);
  const tracking = useSharedValue(false);
  const dragging = useSharedValue(false);
  const lastScroll = useSharedValue({ y: 0, at: 0 });
  const [expanded, setExpanded] = useState(false);
  const goBack = stack.goBack;
  // While editing, a drag down does not move the sheet away: it springs back and asks to discard or save, through onDismiss.
  const editingNow = useSharedValue(editing);
  useEffect(() => { editingNow.value = editing; }, [editing, editingNow]);
  const askToDismiss = () => onDismiss?.();

  const snap = (to: Stage) => {
    setExpanded(to === FULL);
    settle(y, stage, to, to === FULL ? 0 : to === REST ? restY : full, 0, goBack);
  };
  const close = () => snap(CLOSED);
  useImperativeHandle(controls, () => ({ close }));

  // Opens at rest, and follows the content while it is at rest and its height changes.
  useEffect(() => {
    positions.value = { full, rest: restY };
    if (editing && stage.value !== FULL) snap(FULL);
    else if (stage.value === REST) snap(REST);
  }, [restY, full, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const landed = (to: Stage, changed: boolean) => {
    setExpanded(to === FULL);
    if (changed) void Haptics.selectionAsync();
  };

  const scroll = useAnimatedScrollHandler({
    onBeginDrag: () => { dragging.value = true; },
    onEndDrag: () => { dragging.value = false; },
    onScroll: (event) => {
      const next = event.contentOffset.y;
      const now = Date.now();
      const { y: before, at } = lastScroll.value;
      lastScroll.value = { y: next, at: now };
      scrollY.value = next;
      // The content stops at its top, so a throw that reaches it gives the sheet a small dip instead of a dead stop.
      if (next > 0 || before <= 0 || dragging.value || tracking.value || stage.value !== FULL) return;
      const speed = Math.min(1500, ((before - next) / Math.max(1, now - at)) * 1000);
      if (speed > 200) y.value = withSpring(0, { velocity: speed * 0.6, damping: 22, stiffness: 300, mass: 1 });
    },
  });
  const pan = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-14, 14],
    onActivate: () => {
      // At rest every vertical drag moves the sheet; at full screen only one that starts at the top of the content.
      tracking.value = stage.value === REST || scrollY.value <= 0;
      cancelAnimation(y);
      start.value = y.value;
    },
    onUpdate: (event) => {
      if (!tracking.value) return;
      if (stage.value === FULL && scrollY.value > 0) return;
      const next = start.value + event.translationY;
      if (editingNow.value) { y.value = Math.max(0, next) / 2; return; }
      // Past the top it resists, as system sheets do; at full screen the content scrolls instead.
      if (next < 0) y.value = stage.value === FULL ? 0 : next / 3;
      else y.value = Math.min(next, positions.value.full);
    },
    onDeactivate: (event) => {
      if (!tracking.value) return;
      tracking.value = false;
      if (editingNow.value) {
        const dismissed = y.value > DISMISS_PULL || (y.value > 8 && event.velocityY > 800);
        settle(y, stage, FULL, 0, event.velocityY, goBack);
        if (dismissed) scheduleOnRN(askToDismiss);
        return;
      }
      const { full: closedY, rest } = positions.value;
      const projected = y.value + event.velocityY * 0.18;
      const targets: [Stage, number][] = [[FULL, 0], [REST, rest], [CLOSED, closedY]];
      let best = targets[0]!;
      for (const item of targets) if (Math.abs(item[1] - projected) < Math.abs(best[1] - projected)) best = item;
      const changed = best[0] !== stage.value;
      settle(y, stage, best[0], best[1], event.velocityY, goBack);
      scheduleOnRN(landed, best[0], changed);
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [positions.value.rest, positions.value.full], [1, 0], Extrapolation.CLAMP),
  }));
  return (
    <View style={StyleSheet.absoluteFill}>
      <Reanimated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss ?? close} accessibilityRole="button" accessibilityLabel={t("Fechar")} />
      </Reanimated.View>
      <GestureDetector gesture={pan}>
        <Reanimated.View style={[styles.sheet, { height: full, backgroundColor: colors.bg }, sheetStyle]}>
          {/* The scroll view fills the sheet. Only the controls receive touches above it. */}
          <SheetScroll scrollEnabled={expanded || editing} bounces={false} scrollEventThrottle={16} keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false} simultaneousWith={pan}
            contentContainerStyle={header ? styles.sheetInset : styles.loadingInset}
            onScroll={scroll} onContentSizeChange={(_, contentSize) => setContentHeight(contentSize)}>
            {children}
          </SheetScroll>
          <View style={styles.controls} pointerEvents="box-none">
            <Pressable onPress={() => snap(expanded ? REST : FULL)} disabled={editing} style={styles.grab} accessibilityRole="button"
              accessibilityLabel={expanded ? t("Recolher") : t("Expandir")}>
              <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
            </Pressable>
            {header}
          </View>
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const SheetScroll = Reanimated.createAnimatedComponent(GestureScrollView);

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  clip: { borderRadius: 16, overflow: "hidden" },
  dialogInset: { paddingTop: 56 },
  dialogHeader: { position: "absolute", top: 8, left: 0, right: 0 },
  sheetInset: { paddingTop: GRAB + 48 },
  loadingInset: { paddingTop: GRAB },
  controls: { position: "absolute", top: 0, left: 0, right: 0, alignItems: "stretch" },
  dialog: {
    borderRadius: 16,
    shadowColor: "#14140F", shadowOpacity: 0.22, shadowRadius: 32, shadowOffset: { width: 0, height: 12 },
  },
  sheet: {
    position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: "hidden",
    shadowColor: "#14140F", shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: -6 },
  },
  grab: { alignSelf: "center", width: 72, height: GRAB, alignItems: "center", justifyContent: "center" },
  handle: { width: 40, height: 5, borderRadius: 3 },
});
