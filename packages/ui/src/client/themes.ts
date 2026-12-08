import { DARK_THEMES, LIGHT_THEMES, type Accent, type DarkTheme, type LightTheme, type Preferences } from "@feito/core/types";

export type ThemeName = LightTheme | DarkTheme;
export const FONT_SIZES = ["small", "default", "large", "larger"] as const;
export type FontSize = (typeof FONT_SIZES)[number];
/** `contentWidth`: largura máxima, em pixels, da coluna principal das telas. `fontSize`: tamanho do texto neste aparelho. */
export type Appearance = Pick<Preferences, "theme" | "lightTheme" | "darkTheme" | "accent"> & { contentWidth?: number; fontSize?: FontSize };

// Nomes próprios dos temas de editor ficam no original; só os temas do Feito são traduzidos.
const NAMES: Record<ThemeName, string> = {
  "feito-light": "Feito Claro",
  "feito-dark": "Feito Escuro",
  "feito-darker": "Feito Darker",
  "feito-black": "Feito Preto",
  "catppuccin-latte": "Catppuccin Latte",
  "catppuccin-mocha": "Catppuccin Mocha",
  "catppuccin-macchiato": "Catppuccin Macchiato",
  "monokai-pro-spectrum": "Monokai Pro Spectrum",
  dracula: "Dracula",
  nord: "Nord",
  "tokyo-night": "Tokyo Night",
  "gruvbox-dark": "Gruvbox Dark",
  "one-dark": "One Dark",
  "rose-pine": "Rosé Pine",
  "solarized-light": "Solarized Light",
  "solarized-dark": "Solarized Dark",
  "github-light": "GitHub Light",
  "github-dark": "GitHub Dark",
  "ayu-light": "Ayu Light",
  "ayu-mirage": "Ayu Mirage",
  "everforest-light": "Everforest Light",
  "everforest-dark": "Everforest Dark",
  "gruvbox-light": "Gruvbox Light",
  "one-light": "One Light",
  "rose-pine-dawn": "Rosé Pine Dawn",
  "kanagawa-wave": "Kanagawa Wave",
  "night-owl": "Night Owl",
  "material-oceanic": "Material Oceanic",
  palenight: "Palenight",
  nightfox: "Nightfox",
  "winter-is-coming": "Winter is Coming",
  cobalt2: "Cobalt2",
  "shades-of-purple": "Shades of Purple",
  "synthwave-84": "SynthWave '84",
};

export const lightThemes: readonly LightTheme[] = LIGHT_THEMES;
export const darkThemes: readonly DarkTheme[] = DARK_THEMES;

export const isFeitoTheme = (theme: ThemeName) => theme.startsWith("feito-");
export const isLightTheme = (theme: ThemeName): theme is LightTheme => (LIGHT_THEMES as readonly string[]).includes(theme);
export const systemColorScheme = () => window.matchMedia("(prefers-color-scheme: dark)");

/** Nome exibido; os temas do Feito passam pela tradução. */
export const themeName = (theme: ThemeName, t: (text: string) => string) => isFeitoTheme(theme) ? t(NAMES[theme]) : NAMES[theme];

export const chosenLight = (appearance: Appearance): LightTheme => appearance.lightTheme ?? "feito-light";
export const chosenDark = (appearance: Appearance): DarkTheme => appearance.darkTheme ?? "feito-dark";
export const chosenAccent = (appearance: Appearance): Accent => appearance.accent ?? "green";
