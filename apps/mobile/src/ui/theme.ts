import { useColorScheme } from "react-native";
import type { ProjectColor } from "@feito/core/validation/project-style";
import type { DueTone } from "@feito/ui/client/dates";

// The default light and dark themes of packages/ui/src/globals.css (`:root` and the dark block).
const light = {
  bg: "#F6F4EF", surface: "#FFFEFB", surfaceSunken: "#F1EEE8", overlay: "#FFFEFB", overlayLine: "#DBD6CC",
  hover: "#E8E4DC", line: "#E4E0D8", lineStrong: "#CBC5BA",
  text: "#2A2926", text2: "#5E5A53", text3: "#67625A",
  surfaceRaised: "#FFFEFB", violet: "#6E45C9", accent: "#1E6B4E", accentText: "#1E6449", onAccent: "#FFFFFF", accentSoft: "rgba(30,107,78,.12)",
  late: "#C42D26", warn: "#B05E00", p1: "#D3332B", p2: "#B05E00", p3: "#2563D9", p4: "#85857E",
  scrim: "rgba(20,20,15,.32)", tabbar: "rgba(255,254,251,.92)", toast: "#2A2926", onToast: "#F6F4EF",
};

const dark: typeof light = {
  bg: "#1B1A18", surface: "#242320", surfaceSunken: "#191816", overlay: "#2D2B28", overlayLine: "#403D38",
  hover: "#2E2C29", line: "#312F2B", lineStrong: "#46433D",
  text: "#EDE9E2", text2: "#B0AA9F", text3: "#9C968C",
  surfaceRaised: "#282724", violet: "#B39BFF", accent: "#6CCB98", accentText: "#8CD1AB", onAccent: "#10241A", accentSoft: "rgba(108,203,152,.16)",
  late: "#FF6B63", warn: "#FFAA3B", p1: "#FF6B63", p2: "#FFAA3B", p3: "#70A9FF", p4: "#8F939B",
  scrim: "rgba(0,0,0,.58)", tabbar: "rgba(40,39,36,.92)", toast: "#EDE9E2", onToast: "#1B1A18",
};

export type Colors = typeof light;

// The `--proj-*` tones of the default light and dark themes, for projects and labels.
const projectLight = { cereja: "#B8325E", vermelho: "#C63F35", coral: "#C4473A", salmao: "#B05A50", laranja: "#BD5A10", terracota: "#B0562E", ambar: "#A86400", amarelo: "#8C7000", oliva: "#6B7F1F", limao: "#4E8A1F", verde: "#2B7A58", floresta: "#2F5D3A", menta: "#1E8069", turquesa: "#13797F", petroleo: "#1E6A8A", ceu: "#1F7DB5", azul: "#2E6BD0", marinho: "#2B4A8C", indigo: "#4B4FC2", uva: "#5B3A9E", violeta: "#6E45C9", lavanda: "#7A5FC0", magenta: "#A63C9E", rosa: "#B8487A", marrom: "#7A5235", taupe: "#7D6B58", grafite: "#4A4740", cinza: "#75716A" };
const projectDark: typeof projectLight = { cereja: "#F0779E", vermelho: "#FF7B6E", coral: "#FF9580", salmao: "#F2A69E", laranja: "#F59A4E", terracota: "#EE9A70", ambar: "#F2AA3E", amarelo: "#E8C547", oliva: "#B5C76A", limao: "#A3D86A", verde: "#8CD1AB", floresta: "#7FB58C", menta: "#7FDCC3", turquesa: "#6CC9CF", petroleo: "#6BB4D6", ceu: "#7CC4F2", azul: "#74AAFF", marinho: "#8EA6E6", indigo: "#9A9DFF", uva: "#A88BE8", violeta: "#B39BFF", lavanda: "#C9B6F2", magenta: "#E58AD9", rosa: "#F08DB6", marrom: "#C9A07E", taupe: "#BBA893", grafite: "#CFC9BE", cinza: "#A09A90" };
const TAGS = ["verde", "azul", "violeta", "ambar", "turquesa", "rosa", "oliva", "terracota"] as const;

/**
 * The color of a project or label: its own color, or the `--tag-1…8` tone of its place in the
 * navigation, as `packages/ui/src/client/colors.ts` gives it on the web.
 */
export function useProjectColor() {
  const dark = useColorScheme() === "dark";
  const tones = dark ? projectDark : projectLight;
  return (color: ProjectColor | null, index: number) => tones[color ?? TAGS[index % TAGS.length]!];
}

export const fonts = {
  text: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  title: "Fraunces_600SemiBold",
  greeting: "Fraunces_400Regular",
};

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const priorityColor = (colors: Colors, priority: 1 | 2 | 3 | 4) =>
  ({ 1: colors.p1, 2: colors.p2, 3: colors.p3, 4: colors.p4 })[priority];

/** `.tone-*` of globals.css: the color of a date by how far it is, and its soft background. */
export function useDueTone() {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const soft = (color: string) => color + (dark ? "29" : "1F");
  return (tone: DueTone) => {
    const color = { late: colors.late, today: colors.accentText, tomorrow: colors.p2, weekend: colors.p3, later: colors.violet, past: colors.text2 }[tone];
    return { color, soft: tone === "past" ? colors.surfaceSunken : tone === "today" ? colors.accentSoft : soft(color) };
  };
}
