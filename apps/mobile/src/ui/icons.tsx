import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";

import { SymbolView, type SFSymbol } from "expo-symbols";
import { View, type StyleProp, type ViewStyle } from "react-native";
import type { ProjectIcon } from "@feito/core/validation/project-style";
import { datePickerIconPaths } from "@feito/ui/client/date-picker";
import { PROJECT_ICON_PATHS } from "@feito/ui/client/project-icon-paths";

// Same paths as packages/ui/src/components/icons.tsx: 24×24, stroked.
type Props = { size?: number; color: string; strokeWidth?: number };

function Icon({ size = 18, color, strokeWidth = 1.8, children }: Props & { children: React.ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}

export const IconInbox = (props: Props) => <Icon {...props}>
  <Path d="M3 13l3-8h12l3 8v6H3z" /><Path d="M3 13h5l1 3h6l1-3h5" />
</Icon>;

export const IconToday = (props: Props) => <Icon {...props}>
  <Rect x={4} y={5} width={16} height={15} rx={2} /><Path d="M4 10h16M9 3v4M15 3v4" /><Path d="M10 15h4" />
</Icon>;

export const IconUpcoming = (props: Props) => <Icon {...props}>
  <Rect x={4} y={5} width={16} height={15} rx={2} /><Path d="M4 10h16M9 3v4M15 3v4M8 14h2M14 14h2M8 17h2" />
</Icon>;

export const IconBrowse = (props: Props) => <Icon {...props}>
  <Rect x={4} y={4} width={7} height={7} rx={2} /><Rect x={13} y={4} width={7} height={7} rx={2} />
  <Rect x={4} y={13} width={7} height={7} rx={2} /><Rect x={13} y={13} width={7} height={7} rx={2} />
</Icon>;

export const IconPlus = (props: Props) => <Icon {...props}><Path d="M12 5v14M5 12h14" /></Icon>;

export const IconCheck = (props: Props) => <Icon {...props}><Path d="M6 12.5l4 4 8-9" /></Icon>;

export const IconChevronDown = (props: Props) => <Icon {...props}><Path d="M6 9l6 6 6-6" /></Icon>;

export const IconRepeat = (props: Props) => <Icon {...props}>
  <Path d="M17 2l3 3-3 3" /><Path d="M4 11V9a4 4 0 014-4h12" /><Path d="M7 22l-3-3 3-3" /><Path d="M20 13v2a4 4 0 01-4 4H4" />
</Icon>;

/** Calendar with the day of the month, as in the date of a task row. */
export function IconDay({ day, size = 14, color }: Props & { day: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8}>
      <Rect x={4} y={4} width={16} height={16} rx={2} /><Path d={datePickerIconPaths.today} />
      <SvgText x={12} y={17.6} textAnchor="middle" fontSize={8.5} fontWeight="700" fill={color} stroke="none">{day}</SvgText>
    </Svg>
  );
}

export function IconDateShortcut({ kind, ...props }: Props & { kind: Exclude<keyof typeof datePickerIconPaths, "today"> }) {
  return (
    <Icon {...props}>
      {kind === "tomorrow" && <Circle cx={12} cy={12} r={4} />}
      {kind === "clear" && <Circle cx={12} cy={12} r={8} />}
      {kind === "nextWeek" && <Rect x={4} y={4} width={16} height={16} rx={2} />}
      <Path d={datePickerIconPaths[kind]} />
    </Icon>
  );
}

/** A project's own icon, with the same Tabler paths as the web's `Glyph`. */
export function ProjectGlyph({ icon, size = 18, color }: { icon: ProjectIcon; size?: number; color: string }) {
  return <Icon size={size} color={color}><Path d={PROJECT_ICON_PATHS[icon] ?? PROJECT_ICON_PATHS.hash} /></Icon>;
}

/** An SF Symbol, or a project's icon where the row stands for a project. */
export type RowIcon = SFSymbol | { project: ProjectIcon };

export function RowIconView({ icon, size = 17, tint, style }: { icon: RowIcon; size?: number; tint: string; style?: StyleProp<ViewStyle> }) {
  if (typeof icon === "string") return <SymbolView name={icon} size={size} tintColor={tint} style={style} />;
  return <View style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}><ProjectGlyph icon={icon.project} size={size} color={tint} /></View>;
}
