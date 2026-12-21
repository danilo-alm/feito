import { DESCRIPTION_CLIP, DESCRIPTION_LONG } from "@feito/ui/client/description-collapse";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useReduceMotion } from "./collapse";
import { useT } from "./i18n";
import { Text } from "./text";
import { fonts, useColors } from "./theme";

const FADE = 64;

/** The web's long description: clipped under a fade, with "Ver mais" to unfold it. */
export function LongText({ children, background }: { children: ReactNode; background: string }) {
  const t = useT();
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const [height, setHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const long = height > DESCRIPTION_LONG;

  useEffect(() => {
    const toValue = expanded ? 1 : 0;
    if (reduceMotion) { progress.setValue(toValue); return; }
    const animation = Animated.timing(progress, { toValue, duration: 260, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [expanded, progress, reduceMotion]);

  return (
    <View>
      {/* Until the text is measured, the maximum keeps a long one from showing whole for a frame. */}
      <Animated.View style={[styles.clip, long
        ? { height: progress.interpolate({ inputRange: [0, 1], outputRange: [DESCRIPTION_CLIP, height] }) }
        : { maxHeight: DESCRIPTION_LONG }]}>
        <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>{children}</View>
        {long && !expanded && (
          <Svg width="100%" height={FADE} style={styles.fade} pointerEvents="none">
            <Defs>
              <LinearGradient id="long-text-fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={background} stopOpacity={0} />
                <Stop offset="1" stopColor={background} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height={FADE} fill="url(#long-text-fade)" />
          </Svg>
        )}
      </Animated.View>
      {long && (
        <Pressable onPress={() => setExpanded((current) => !current)} hitSlop={8} style={styles.more}
          accessibilityRole="button" accessibilityState={{ expanded }}>
          <Text style={[styles.label, { color: colors.accentText }]}>{t(expanded ? "Ver menos" : "Ver mais")}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  more: { alignSelf: "flex-start", paddingTop: 10, paddingBottom: 2 },
  label: { fontFamily: fonts.medium, fontSize: 15 },
});
