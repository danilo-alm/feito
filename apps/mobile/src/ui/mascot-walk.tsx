import { useEffect, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Mascot } from "@feito/ui/client/ambience";
import { hourIn } from "@feito/ui/client/greeting";
import { chutePivot } from "@feito/ui/client/mascot-art";
import { createMascotMotion, DRAG_START, MASCOT_SIZE, type MascotPose } from "@feito/ui/client/mascot-motion";
import { onTaskReaction, playPokeSound } from "../data/ambience-events";
import { MascotFigure } from "./mascot";
import { MascotChute } from "./mascot-chute";

const EDGE = 16;
// The floating add button sits on the same baseline as the mascot.
const ADD_BUTTON_CLEARANCE = 80;
// The drawing's feet end at 75.8 of its 80 frame: drop it by that margin so it stands on the ground, as on the web.
const FEET_MARGIN = (MASCOT_SIZE * (80 - 75.8)) / 80;

export function MascotWalk({ species, reacts, sleeps, timezone, bottom, rightInset, visible, activity }: {
  species: Mascot; reacts: boolean; sleeps: boolean; timezone: string; bottom: number; rightInset: number;
  visible: boolean; activity: RefObject<(() => void) | null>;
}) {
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [pose, setPose] = useState<Pick<MascotPose, "mood" | "facing" | "chute">>({ mood: "idle", facing: "right", chute: "none" });
  // Position and tilt live on the UI thread: while it is held, the mascot follows the finger there, at the
  // screen's own rate, and the shared motion only decides the mood, the swing and the fall.
  const x = useSharedValue(24);
  const y = useSharedValue(0);
  const tilt = useSharedValue(0);
  const held = useSharedValue(false);
  const grab = useSharedValue({ x: 0, y: 0 });
  const area = useSharedValue({ width: 0, height: 0 });
  const bounds = useRef({ width: 0, height: 0 });
  const schedule = useRef({ sleeps, timezone });
  const lessMotion = useRef(true);
  const lastX = useRef(24);
  schedule.current = { sleeps, timezone };

  const [motion] = useState(() => createMascotMotion({
    bounds: () => bounds.current,
    showPose: (next) => {
      if (!held.value) {
        if (lastX.current !== next.x) {
          x.value = !lessMotion.current && next.mood === "walk" ? withTiming(next.x, { duration: 100, easing: Easing.linear }) : next.x;
        }
        y.value = -next.y;
      }
      lastX.current = next.x;
      tilt.value = next.tilt;
      setPose((current) => current.mood === next.mood && current.facing === next.facing && current.chute === next.chute
        ? current : { mood: next.mood, facing: next.facing, chute: next.chute });
    },
    isNight: () => {
      if (!schedule.current.sleeps) return false;
      const hour = hourIn(schedule.current.timezone);
      return hour >= 22 || hour < 6;
    },
    onPoke: playPokeSound,
  }));
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: () => {
      grab.value = { x: x.value, y: y.value };
      scheduleOnRN(motion.begin, { x: 0, y: 0 });
    },
    onUpdate: (event) => {
      // Past the shared motion's drag threshold, the mascot is held and moves with the finger right here.
      if (!held.value && Math.hypot(event.translationX, event.translationY) >= DRAG_START) held.value = true;
      if (held.value) {
        x.value = Math.min(Math.max(grab.value.x + event.translationX, 0), area.value.width);
        y.value = Math.min(Math.max(grab.value.y + event.translationY, -area.value.height), 0);
      }
      scheduleOnRN(motion.move, { x: event.translationX, y: -event.translationY });
    },
    onFinalize: (event) => {
      held.value = false;
      scheduleOnRN(motion.release, event.canceled);
    },
  });

  useEffect(() => {
    let mounted = true;
    const setMotionPreference = (next: boolean) => {
      if (!mounted) return;
      lessMotion.current = next;
      motion.setReduced(next);
      setReduced(next);
    };
    motion.setReduced(true);
    void AccessibilityInfo.isReduceMotionEnabled().then(setMotionPreference);
    const accessibility = AccessibilityInfo.addEventListener("reduceMotionChanged", setMotionPreference);
    const lifecycle = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => {
      mounted = false;
      lifecycle.remove();
      accessibility.remove();
      motion.setVisible(false);
      motion.destroy();
    };
  }, [motion, x]);

  useEffect(() => {
    motion.setVisible(visible && foreground);
    activity.current = motion.activity;
    return () => { if (activity.current === motion.activity) activity.current = null; };
  }, [activity, foreground, motion, visible, x]);

  useEffect(() => {
    if (reacts) return onTaskReaction(motion.react);
  }, [motion, reacts]);

  const petStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${tilt.value}deg` }],
  }));

  // With the parachute open, the swing turns around the canopy instead of the head. The figure sits FEET_MARGIN
  // lower than the web's box, so the canopy and its pivot move up by the same amount.
  const open = pose.chute === "pop" || pose.chute === "glide";
  const origin = open ? { transformOrigin: [MASCOT_SIZE / 2, chutePivot(species, MASCOT_SIZE) - FEET_MARGIN, 0] } : null;

  return (
    <View style={[styles.area, { bottom, right: rightInset + ADD_BUTTON_CLEARANCE }, !visible && styles.hidden]}
      pointerEvents={visible ? "box-none" : "none"}
      onLayout={({ nativeEvent: { layout } }) => {
        bounds.current = { width: layout.width - MASCOT_SIZE, height: layout.height - MASCOT_SIZE };
        area.value = { width: Math.max(0, bounds.current.width), height: Math.max(0, bounds.current.height) };
        motion.layout();
      }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.pet, origin, petStyle]}>
          {pose.chute !== "none" ? <MascotChute species={species} state={pose.chute} size={MASCOT_SIZE} lift={FEET_MARGIN} /> : null}
          <MascotFigure species={species} mood={pose.mood} facing={pose.facing} size={MASCOT_SIZE}
            animate={foreground && visible && !reduced} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { position: "absolute", zIndex: 2, left: EDGE, top: 0 },
  hidden: { opacity: 0 },
  pet: { position: "absolute", left: 0, bottom: -FEET_MARGIN, width: MASCOT_SIZE, height: MASCOT_SIZE, transformOrigin: "50% 8%", overflow: "visible" },
});
