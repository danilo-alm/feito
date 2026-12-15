import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { Avatar } from "@feito/core/types";
import { ICONS, isMascot, MASCOT_BACKGROUNDS } from "@feito/ui/client/avatar-art";
import type { MascotMood } from "@feito/ui/client/mascot-motion";
import { MascotFigure } from "./mascot";

/** `AvatarImage` of the web: a mascot rising from the bottom edge of a circle, or a two-color icon. */
export function AvatarImage({ avatar, size = 64, mood = "idle" }: { avatar: Avatar; size?: number; mood?: MascotMood }) {
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (isMascot(avatar)) {
    return (
      <View style={[styles.avatar, circle, { backgroundColor: MASCOT_BACKGROUNDS[avatar] }]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={{ marginBottom: -Math.round(size * 0.11) }}><MascotFigure species={avatar} mood={mood} size={size} /></View>
      </View>
    );
  }
  const icon = ICONS[avatar];
  const inner = Math.round(size * 0.69);
  return (
    <View style={[styles.avatar, styles.center, circle, { backgroundColor: icon.bg }]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={inner} height={inner} viewBox="0 0 48 48">
        {icon.paths.map((path, index) => (
          <Path key={index} d={path.d} fill={path.fill ?? "none"} stroke={path.stroke ?? "none"} strokeWidth={path.width ?? 1.6}
            strokeLinecap="round" strokeLinejoin="round" transform={icon.transform} />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { overflow: "hidden", alignItems: "center", justifyContent: "flex-end" },
  center: { justifyContent: "center" },
});
