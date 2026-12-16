import { useColorScheme } from "react-native";
import type { ProjectColor } from "@feito/core/validation/project-style";
import { isHexAccent, type Accent } from "@feito/core/types";
import { customAccentTokens } from "@feito/ui/client/accent-colors";
import type { DueTone } from "@feito/ui/client/dates";
import { chosenAccent, chosenDark, chosenLight, isFeitoTheme, isLightTheme, type ThemeName } from "@feito/ui/client/themes";
import { useDeviceSettings } from "../data/device-settings";
import { ACCENT_TOKENS, THEMES, type AccentTokens } from "./themes.generated";

/** The phone measures shared with the web (`--ui-*` in globals.css). */
export { SIZES } from "./themes.generated";

/**
 * The app's colors: the tokens of the theme in use, from the same table as the web (`themes.generated.ts`,
 * made from packages/ui/src/globals.css), with the chosen accent on the Feito themes.
 */
export type Colors = {
  bg: string; sidebar: string; surface: string; surfaceRaised: string; surfaceSunken: string;
  overlay: string; overlayLine: string; hover: string; line: string; lineStrong: string;
  text: string; text2: string; text3: string;
  accent: string; accentHover: string; accentText: string; onAccent: string; accentSoft: string; focus: string;
  late: string; warn: string; ok: string; p1: string; p2: string; p3: string; p4: string; violet: string;
  scrim: string; tabbar: string; toast: string; onToast: string;
  project: Record<ProjectTone, string>;
};

export type ProjectTone = "cereja" | "vermelho" | "coral" | "salmao" | "laranja" | "terracota" | "ambar" | "amarelo"
  | "oliva" | "limao" | "verde" | "floresta" | "menta" | "turquesa" | "petroleo" | "ceu" | "azul" | "marinho"
  | "indigo" | "uva" | "violeta" | "lavanda" | "magenta" | "rosa" | "marrom" | "taupe" | "grafite" | "cinza";

/** `color-mix(in srgb, color pct%, transparent)` of globals.css, for a `#RRGGBB` color. */
export const withAlpha = (color: string, percent: number) =>
  color.slice(0, 7) + Math.round(percent / 100 * 255).toString(16).padStart(2, "0");

/** The accent tokens a theme gets for an accent: its own, a preset's, or ones derived from a custom color. */
function accentTokens(theme: ThemeName, accent: Accent): AccentTokens {
  const own = THEMES[theme];
  if (!isFeitoTheme(theme)) return own;
  if (isHexAccent(accent)) {
    const custom = customAccentTokens(accent, !isLightTheme(theme));
    return { accent: custom.accent, accentHover: custom.hover, accentText: custom.accent, onAccent: custom.foreground, focus: custom.accent };
  }
  return ACCENT_TOKENS[accent]?.[theme] ?? own;
}

const cache = new Map<string, Colors>();

export function themeColors(theme: ThemeName, accent: Accent): Colors {
  const key = `${theme}|${accent}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const tokens = THEMES[theme];
  const { accent: accentColor, accentHover, accentText, onAccent, focus } = accentTokens(theme, accent);
  const project = Object.fromEntries(Object.entries(tokens)
    .filter(([name]) => name.startsWith("proj"))
    .map(([name, value]) => [name.slice(4).toLowerCase(), value])) as Record<ProjectTone, string>;
  const colors: Colors = {
    bg: tokens.bg, sidebar: tokens.sidebar, surface: tokens.surface, surfaceRaised: tokens.surfaceRaised, surfaceSunken: tokens.surfaceSunken,
    overlay: tokens.overlay, overlayLine: tokens.overlayLine, hover: tokens.hover, line: tokens.line, lineStrong: tokens.lineStrong,
    text: tokens.text, text2: tokens.text2, text3: tokens.text3,
    accent: accentColor, accentHover, accentText, onAccent, focus, accentSoft: withAlpha(accentColor, tokens.tint),
    late: tokens.late, warn: tokens.warn, ok: tokens.ok, p1: tokens.p1, p2: tokens.p2, p3: tokens.p3, p4: tokens.p4,
    violet: project.violeta, scrim: tokens.scrim, tabbar: withAlpha(tokens.surface, 92), toast: tokens.toast, onToast: tokens.onToast,
    project,
  };
  cache.set(key, colors);
  return colors;
}

/** The theme in use: the light or dark one chosen on this device, by the color scheme the app is showing. */
export function useThemeName(): ThemeName {
  const settings = useDeviceSettings();
  return useColorScheme() === "dark" ? chosenDark(settings) : chosenLight(settings);
}

const TAGS = ["verde", "azul", "violeta", "ambar", "turquesa", "rosa", "oliva", "terracota"] as const;

/**
 * The color of a project or label: its own color, or the `--tag-1…8` tone of its place in the
 * navigation, as `packages/ui/src/client/colors.ts` gives it on the web.
 */
export function useProjectColor() {
  const { project } = useColors();
  return (color: ProjectColor | null, index: number) => project[color ?? TAGS[index % TAGS.length]!];
}

export const fonts = {
  text: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  title: "Literata_600SemiBold",
  greeting: "Literata_400Regular",
  /** The OpenDyslexic font of Ajustes › Aparência, which stands in for all of these: see `ui/text.tsx`. */
  dyslexic: "OpenDyslexic_400Regular",
  dyslexicBold: "OpenDyslexic_700Bold",
};

export function useColors(): Colors {
  return themeColors(useThemeName(), chosenAccent(useDeviceSettings()));
}

export const priorityColor = (colors: Colors, priority: 1 | 2 | 3 | 4) =>
  ({ 1: colors.p1, 2: colors.p2, 3: colors.p3, 4: colors.p4 })[priority];

/** `.tone-*` of globals.css: the color of a date by how far it is, and its soft background. */
export function useDueTone() {
  const colors = useColors();
  const tint = THEMES[useThemeName()].tint;
  const soft = (color: string) => withAlpha(color, tint);
  return (tone: DueTone) => {
    const color = { late: colors.late, today: colors.accentText, tomorrow: colors.p2, weekend: colors.p3, later: colors.violet, past: colors.text2 }[tone];
    return { color, soft: tone === "past" ? colors.surfaceSunken : tone === "today" ? colors.accentSoft : soft(color) };
  };
}
