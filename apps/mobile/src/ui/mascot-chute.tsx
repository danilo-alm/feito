import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming,
} from "react-native-reanimated";
import { SvgXml } from "react-native-svg";
import type { Mascot } from "@feito/ui/client/ambience";
import { CHUTE_BOX, MASCOT_CHUTES } from "@feito/ui/client/mascot-art";
import { CHUTE_FOLD_MS, type ChuteState } from "@feito/ui/client/mascot-motion";

// The same timings as the .mascot-chute rules in globals.css: it pops open, breathes on the way down and folds
// beside the mascot on the ground.
const POP_MS = 420;
const BREATH_MS = 950;
const GROUND = 169;
const ease = Easing.inOut(Easing.quad);
const xml = (inner: string) => `<svg viewBox="0 0 ${CHUTE_BOX.width} ${CHUTE_BOX.height}">${inner}</svg>`;

/** The mascot's parachute, behind it in the 64 px figure's frame, while `state` is not "none". `lift` raises it. */
export function MascotChute({ species, state, size, lift = 0 }: {
  species: Mascot; state: Exclude<ChuteState, "none">; size: number; lift?: number;
}) {
  const art = MASCOT_CHUTES[species];
  const unit = size / 64;
  const popping = state === "pop";
  const sx = useSharedValue(popping ? .12 : 1);
  const sy = useSharedValue(popping ? .04 : 1);
  const opacity = useSharedValue(popping ? .2 : 1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const turn = useSharedValue(0);
  const cords = useSharedValue(popping ? 0 : 1);

  useEffect(() => {
    const all = [sx, sy, opacity, x, y, turn, cords];
    all.forEach(cancelAnimation);
    const timing = (value: number, duration: number) => withTiming(value, { duration, easing: ease });
    if (state === "pop") {
      sx.value = withSequence(timing(1.14, POP_MS * .55), timing(1, POP_MS * .45));
      sy.value = withSequence(timing(.86, POP_MS * .55), timing(1, POP_MS * .45));
      opacity.value = timing(1, POP_MS * .55);
      cords.value = timing(1, 300);
    } else if (state === "glide") {
      sx.value = withRepeat(withSequence(timing(1.035, BREATH_MS), timing(1, BREATH_MS)), -1);
      sy.value = withRepeat(withSequence(timing(.95, BREATH_MS), timing(1, BREATH_MS)), -1);
    } else {
      const crumple = CHUTE_FOLD_MS * .3;
      const settle = CHUTE_FOLD_MS * .35;
      const fade = CHUTE_FOLD_MS - crumple - settle;
      const lying = GROUND - art.rim;
      x.value = withSequence(timing(8, crumple), timing(42, settle));
      y.value = withSequence(timing(24, crumple), timing(lying, settle));
      turn.value = withSequence(timing(6, crumple), timing(14, settle));
      sx.value = withSequence(timing(1.06, crumple), timing(.9, settle));
      sy.value = withSequence(timing(.62, crumple), timing(.2, settle));
      opacity.value = withDelay(crumple + settle, timing(0, fade));
      cords.value = timing(0, 350);
    }
    return () => all.forEach(cancelAnimation);
  }, [art.rim, cords, opacity, state, sx, sy, turn, x, y]);

  const canopyStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateX: x.value * unit }, { translateY: y.value * unit }, { rotate: `${turn.value}deg` },
      { scaleX: sx.value }, { scaleY: sy.value },
    ],
  }));
  const cordsStyle = useAnimatedStyle(() => ({
    opacity: cords.value,
    transform: [{ scaleY: .25 + .75 * cords.value }],
  }));

  const frame = {
    left: CHUTE_BOX.left * unit, top: CHUTE_BOX.top * unit - lift,
    width: CHUTE_BOX.width * unit, height: CHUTE_BOX.height * unit,
  };
  return (
    <View style={[styles.frame, frame]} pointerEvents="none">
      {art.cords ? (
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [60 * unit, 141 * unit, 0] }, cordsStyle]}>
          <SvgXml xml={xml(art.cords)} width="100%" height="100%" />
        </Animated.View>
      ) : null}
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [60 * unit, art.rim * unit, 0] }, canopyStyle]}>
        <SvgXml xml={xml(art.canopy)} width="100%" height="100%" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: "absolute", overflow: "visible" },
});
