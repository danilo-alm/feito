import { HStack, Image, Menu, Text } from "@expo/ui/swift-ui";
import { background, buttonStyle, fixedSize, font, foregroundStyle, frame, lineLimit, padding, shapes } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import type { SFSymbol } from "expo-symbols";
import { useColors } from "./theme";

/** `.tone-*` and `.p1`…`.p3` of globals.css: the color of an active pill and its soft background. */
export type Tone = { color: string; soft: string };

/** The soft tint of a color, as `color-mix(… var(--tint), transparent)`: 12% in light, 16% in dark. */
export const soft = (color: string, dark: boolean) => color + (dark ? "29" : "1F");

/**
 * The label of `.md-chips .pill`: 32 high, radius 10, a line border; an active pill takes its tone
 * for the border, the text and a soft fill. Drawn in SwiftUI so it can open a system menu.
 */
export function PillLabel({ icon, text, tone, iconColor }: { icon: SFSymbol; text: string; tone?: Tone; iconColor?: string }) {
  const colors = useColors();
  const color = tone?.color ?? colors.text;
  // The border is the outer shape showing 1 pt around the inner one, as SwiftUI fills shapes by default.
  return (
    <HStack modifiers={[padding({ all: 1 }), background(tone?.color ?? colors.lineStrong, shapes.roundedRectangle({ cornerRadius: 10 }))]}>
      <HStack spacing={6} modifiers={[padding({ horizontal: 9 }), frame({ height: 30 }), fixedSize(),
        background(tone?.soft ?? "transparent", shapes.roundedRectangle({ cornerRadius: 9 })),
        background(colors.surfaceRaised, shapes.roundedRectangle({ cornerRadius: 9 }))]}>
        <Image systemName={icon} size={13} color={iconColor ?? (tone ? color : colors.text2)} />
        <Text modifiers={[font({ family: "Inter", weight: tone ? "semibold" : "medium", size: 13 }), foregroundStyle(color), lineLimit(1)]}>{text}</Text>
      </HStack>
    </HStack>
  );
}

/** A pill that opens a system menu. */
export function PillMenu(props: { icon: SFSymbol; text: string; tone?: Tone; iconColor?: string; children: ReactNode }) {
  const { children, ...label } = props;
  return <Menu label={<PillLabel {...label} />} modifiers={[buttonStyle("plain")]}>{children}</Menu>;
}

/** `.md-link`: a 20 pt icon and 16 pt text, in the tone of a date when it has one. */
export function LinkLabel({ icon, text, color, iconColor, size = 16 }: { icon: SFSymbol; text: string; color: string; iconColor?: string; size?: number }) {
  return (
    <HStack spacing={12} modifiers={[frame({ height: 44 })]}>
      <Image systemName={icon} size={18} color={iconColor ?? color} />
      <Text modifiers={[font({ family: "Inter", size }), foregroundStyle(color), lineLimit(1)]}>{text}</Text>
    </HStack>
  );
}
