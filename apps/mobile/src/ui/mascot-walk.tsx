import { useEffect, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, PanResponder, StyleSheet, View } from "react-native";
import type { Mascot } from "@feito/ui/client/ambience";
import { hourIn } from "@feito/ui/client/greeting";
import { createMascotMotion, MASCOT_SIZE, type MascotPose } from "@feito/ui/client/mascot-motion";
import { onTaskReaction, playPokeSound } from "@feito/ui/client/ambience-events";
import { MascotFigure } from "./mascot";

const EDGE = 16;
// The floating add button sits on the same baseline as the mascot.
const ADD_BUTTON_CLEARANCE = 80;

export function MascotWalk({ species, reacts, sleeps, timezone, bottom, rightInset, visible, activity }: {
  species: Mascot; reacts: boolean; sleeps: boolean; timezone: string; bottom: number; rightInset: number;
  visible: boolean; activity: RefObject<(() => void) | null>;
}) {
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [pose, setPose] = useState<Pick<MascotPose, "mood" | "facing">>({ mood: "idle", facing: "right" });
  const [x] = useState(() => new Animated.Value(24));
  const [y] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(0));
  const bounds = useRef({ width: 0, height: 0 });
  const schedule = useRef({ sleeps, timezone });
  const lessMotion = useRef(true);
  const lastX = useRef(24);
  schedule.current = { sleeps, timezone };

  const [motion] = useState(() => createMascotMotion({
    bounds: () => bounds.current,
    showPose: (next) => {
      if (lastX.current !== next.x) {
        if (!lessMotion.current && next.mood === "walk") {
          Animated.timing(x, { toValue: next.x, duration: 100, easing: Easing.linear, useNativeDriver: true }).start();
        } else x.setValue(next.x);
        lastX.current = next.x;
      }
      y.setValue(-next.y);
      tilt.setValue(next.tilt);
      setPose((current) => current.mood === next.mood && current.facing === next.facing
        ? current : { mood: next.mood, facing: next.facing });
    },
    isNight: () => {
      if (!schedule.current.sleeps) return false;
      const hour = hourIn(schedule.current.timezone);
      return hour >= 22 || hour < 6;
    },
    onPoke: playPokeSound,
  }));
  const [responder] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { motion.begin({ x: 0, y: 0 }); },
    onPanResponderMove: (_event, gesture) => motion.move({ x: gesture.dx, y: -gesture.dy }),
    onPanResponderRelease: () => motion.release(),
    onPanResponderTerminate: () => motion.release(true),
  }));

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
      x.stopAnimation();
    };
  }, [motion, x]);

  useEffect(() => {
    motion.setVisible(visible && foreground);
    if (!visible || !foreground) x.stopAnimation();
    activity.current = motion.activity;
    return () => { if (activity.current === motion.activity) activity.current = null; };
  }, [activity, foreground, motion, visible, x]);

  useEffect(() => {
    if (reacts) return onTaskReaction(motion.react);
  }, [motion, reacts]);

  return (
    <View style={[styles.area, { bottom, right: rightInset + ADD_BUTTON_CLEARANCE }, !visible && styles.hidden]}
      pointerEvents={visible ? "box-none" : "none"}
      onLayout={({ nativeEvent: { layout } }) => {
        bounds.current = { width: layout.width - MASCOT_SIZE, height: layout.height - MASCOT_SIZE };
        motion.layout();
      }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View {...responder.panHandlers} style={[styles.pet, {
        transform: [{ translateX: x }, { translateY: y }, { rotate: tilt.interpolate({ inputRange: [-28, 28], outputRange: ["-28deg", "28deg"] }) }],
      }]}>
        <MascotFigure species={species} mood={pose.mood} facing={pose.facing} size={MASCOT_SIZE}
          animate={foreground && visible && !reduced} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { position: "absolute", zIndex: 2, left: EDGE, top: 0 },
  hidden: { opacity: 0 },
  pet: { position: "absolute", left: 0, bottom: 0, width: MASCOT_SIZE, height: MASCOT_SIZE, transformOrigin: "50% 8%" },
});
