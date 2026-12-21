import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

// The curves of the web's `.section-contents` (--ease-out to open, --ease-in to close), one motion
// step slower (--dur-slow and --dur-base), so the fold reads on a phone instead of looking like a cut.
const OPEN = { duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const CLOSE = { duration: 180, easing: Easing.bezier(0.4, 0, 1, 1) };

/**
 * Content that folds to its top edge when `open` turns false and unfolds back, pushing what follows
 * along, rather than disappearing at once. With Reduce Motion on, it changes without animating.
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  const [height, setHeight] = useState(0);
  // Only at rest and open does the content keep its own height, so changes inside it need no measuring.
  const [settled, setSettled] = useState(open);
  const reduceMotion = useReduceMotion();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!open) setSettled(false);
    if (reduceMotion) { progress.setValue(open ? 1 : 0); setSettled(open); return; }
    const animation = Animated.timing(progress, { toValue: open ? 1 : 0, ...(open ? OPEN : CLOSE), useNativeDriver: false });
    animation.start(({ finished }) => { if (finished && open) setSettled(true); });
    return () => animation.stop();
  }, [open, progress, reduceMotion]);

  const sized = !(open && settled);
  const hidden = !open;
  return (
    <Animated.View style={[styles.clip, sized && { height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) },
      { opacity: progress }]} pointerEvents={open ? "auto" : "none"} accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}>
      <View style={sized && styles.measure} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}

export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => subscription.remove();
  }, []);
  return reduce;
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  // Out of the flow while the height is set, so the content keeps its own height to be measured and revealed.
  measure: { position: "absolute", top: 0, left: 0, right: 0 },
});
