import { ColorPicker, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { accessibilityLabel, disabled, labelsHidden, pickerStyle, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { ACCENTS, isHexAccent, type Accent, type DarkTheme, type HexAccent, type LightTheme, type PresetAccent } from "@feito/core/types";
import {
  chosenAccent, chosenDark, chosenLight, darkThemes, isFeitoTheme, isLightTheme, lightThemes, themeName, type ThemeName,
} from "@feito/ui/client/themes";
import { setAmbience, useAmbience } from "../data/ambience";
import type { TitleFont } from "@feito/ui/client/ambience";
import { setDeviceSettings, useDeviceSettings } from "../data/device-settings";
import { useSettingsStack } from "../routes";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { Segmented, SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings-rows";
import { fonts, themeColors, useColors, useThemeName } from "./theme";
import { THEMES } from "./themes.generated";

/**
 * Aparência: a preview of the two themes, the theme mode, the accent and the title font. As on the web,
 * these choices stay on this device; the lists of themes open on pages of their own.
 */
export function AppearanceSettings() {
  const t = useT();
  const stack = useSettingsStack();
  const settings = useDeviceSettings();
  const ambience = useAmbience();
  const colors = useColors();
  const current = useThemeName();
  const light = chosenLight(settings);
  const dark = chosenDark(settings);
  const setMode = (mode: "system" | "light" | "dark") => setDeviceSettings({ theme: mode });
  return (
    <>
      <View style={[styles.previews, { backgroundColor: colors.surface, borderColor: colors.line }]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MiniToday theme={light} />
        <MiniToday theme={dark} />
      </View>
      <SettingsGroup title={t("Tema")}>
        <View style={styles.segment}>
          <Segmented label={t("Tema")} value={settings.theme}
            options={[{ value: "system", label: t("Sistema") }, { value: "light", label: t("Claro") }, { value: "dark", label: t("Escuro") }]}
            onChange={setMode} />
        </View>
        {settings.theme === "system" ? (
          <>
            <SettingsLinkRow leading={<Swatch theme={light} />} label={t("Quando claro")} value={themeName(light, t)}
              onPress={() => stack.push("Section", { section: "tema-claro" })} />
            <SettingsLinkRow leading={<Swatch theme={dark} />} label={t("Quando escuro")} value={themeName(dark, t)}
              onPress={() => stack.push("Section", { section: "tema-escuro" })} />
          </>
        ) : (
          <SettingsLinkRow leading={<Swatch theme={current} />} label={t("Tema")} value={themeName(current, t)}
            onPress={() => stack.push("Section", { section: "tema" })} />
        )}
      </SettingsGroup>
      <AccentPicker theme={current} value={chosenAccent(settings)} />
      <SettingsGroup title={t("Texto")} footer={t("Estas escolhas ficam só neste iPhone.")}>
        <SettingsRow first label={t("Fonte")} hint={t("Aconchegante e Clássica mudam só os títulos. A OpenDyslexic vale para todo o texto.")} control={(
          <NativeHost matchContents>
            <Picker selection={ambience.titleFont} modifiers={[pickerStyle("menu"), tint(colors.text2)]}
              onSelectionChange={(titleFont: TitleFont) => setAmbience({ titleFont })}>
              <SwiftText modifiers={[tag("cozy")]}>{t("Aconchegante")}</SwiftText>
              <SwiftText modifiers={[tag("classic")]}>{t("Clássica")}</SwiftText>
              <SwiftText modifiers={[tag("dyslexic")]}>OpenDyslexic</SwiftText>
            </Picker>
          </NativeHost>
        )} />
      </SettingsGroup>
    </>
  );
}

/** The Today list in miniature, painted with a theme's own tokens. */
function MiniToday({ theme }: { theme: ThemeName }) {
  const tokens = THEMES[theme];
  const accent = themeColors(theme, chosenAccent(useDeviceSettings())).accent;
  return (
    <View style={[styles.mini, { backgroundColor: tokens.bg, borderColor: tokens.line }]}>
      <Text style={[styles.miniTitle, { color: tokens.text }]}>Hoje</Text>
      {[tokens.p1, tokens.p2, tokens.p3].map((tone, index) => (
        <View key={index} style={styles.miniRow}>
          <View style={[styles.miniCheck, { borderColor: tone }]} />
          <View style={[styles.miniLine, { backgroundColor: tokens.lineStrong }, index === 2 && { flex: 0.6 }]} />
        </View>
      ))}
      <View style={[styles.miniAdd, { backgroundColor: accent }]} />
    </View>
  );
}

/** A small square of a theme: its background, sidebar and accent. */
function Swatch({ theme }: { theme: ThemeName }) {
  const tokens = THEMES[theme];
  return (
    <View style={[styles.swatch, { backgroundColor: tokens.bg, borderColor: tokens.lineStrong }]}>
      <View style={{ width: 7, backgroundColor: tokens.sidebar }} />
      <View style={[styles.swatchDot, { backgroundColor: tokens.accent }]} />
    </View>
  );
}

/** Quando claro, Quando escuro or Tema: every theme of that kind as a card, two to a row. */
export function ThemePage({ mode }: { mode?: "light" | "dark" }) {
  const t = useT();
  const settings = useDeviceSettings();
  const current = useThemeName();
  const themes = mode === "light" ? lightThemes : mode === "dark" ? darkThemes : [...lightThemes, ...darkThemes];
  const value = mode === "light" ? chosenLight(settings) : mode === "dark" ? chosenDark(settings) : current;
  const pick = (theme: ThemeName) => setDeviceSettings(mode === "light" ? { lightTheme: theme as LightTheme }
    : mode === "dark" ? { darkTheme: theme as DarkTheme }
      : isLightTheme(theme) ? { theme: "light", lightTheme: theme } : { theme: "dark", darkTheme: theme as DarkTheme });
  const footer = mode === "light" ? t("Toque e o app muda na hora, sem fechar a página. O tema escuro fica em “Quando escuro”.")
    : mode === "dark" ? t("Toque e o app muda na hora, sem fechar a página. O tema claro fica em “Quando claro”.")
      : t("Toque e o app muda na hora, sem fechar a página.");
  return <ThemeGrid themes={themes} value={value} onPick={pick} footer={footer} />;
}

const GAP_X = 12;

/** `.theme-grid` on a phone: two columns of theme cards. */
function ThemeGrid({ themes, value, onPick, footer }: {
  themes: readonly ThemeName[]; value: ThemeName; onPick: (theme: ThemeName) => void; footer: string;
}) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const cardWidth = width ? (width - GAP_X) / 2 : 0;
  return (
    <View style={styles.gridPage}>
      <View style={styles.grid} accessibilityRole="radiogroup" onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        {cardWidth > 0 && themes.map((theme) => (
          <ThemeCard key={theme} theme={theme} width={cardWidth} checked={theme === value} onPick={() => onPick(theme)} />
        ))}
      </View>
      <Text style={[styles.footer, { color: colors.text2 }]}>{footer}</Text>
    </View>
  );
}

/** `.theme-card`: a miniature of the theme, painted with its own tokens, and its name. */
function ThemeCard({ theme, width, checked, onPick }: { theme: ThemeName; width: number; checked: boolean; onPick: () => void }) {
  const t = useT();
  const colors = useColors();
  const tokens = THEMES[theme];
  const name = themeName(theme, t);
  return (
    <Pressable onPress={onPick} accessibilityRole="radio" accessibilityState={{ checked }} accessibilityLabel={name}
      style={[styles.card, { width }]}>
      <View style={[styles.preview, { backgroundColor: tokens.bg, borderColor: checked ? colors.accent : tokens.line },
        checked && styles.previewOn]}>
        <View style={[styles.side, { backgroundColor: tokens.sidebar }]}>
          <View style={[styles.sideAccent, { backgroundColor: tokens.accent }]} />
          <View style={[styles.sideItem, { backgroundColor: tokens.lineStrong }]} />
          <View style={[styles.sideItem, { backgroundColor: tokens.lineStrong }]} />
        </View>
        <View style={styles.main}>
          <View style={[styles.title, { backgroundColor: tokens.text }]} />
          {[tokens.p1, tokens.p2, tokens.p3].map((tone, index) => (
            <View key={index} style={styles.row}>
              <View style={[styles.check, { borderColor: tone }]} />
              <View style={[styles.bar, { backgroundColor: tokens.line }]} />
            </View>
          ))}
        </View>
        {checked && (
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <SymbolView name="checkmark" size={10} weight="bold" tintColor={colors.onAccent} />
          </View>
        )}
      </View>
      <Text style={[styles.name, { color: colors.text, fontFamily: checked ? fonts.semibold : fonts.text }]} numberOfLines={1}>{name}</Text>
    </Pressable>
  );
}

const ACCENT_NAMES: Record<PresetAccent, string> = {
  green: "Verde",
  teal: "Verde-azulado",
  mint: "Verde menta",
  lime: "Verde limão",
  cyan: "Ciano",
  sky: "Azul céu",
  blue: "Azul",
  indigo: "Índigo",
  violet: "Violeta",
  lavender: "Lavanda",
  purple: "Roxo",
  magenta: "Magenta",
  pink: "Rosa",
  red: "Vermelho",
  coral: "Coral",
  orange: "Laranja",
  terracotta: "Terracota",
  amber: "Âmbar",
  yellow: "Amarelo",
  graphite: "Grafite",
};
const PRESETS = ACCENTS.filter((accent) => accent !== "graphite");

/**
 * `AccentPicker` of the web as a wrap of dots, all in sight, with the system color well in place of the
 * web's own editor for a custom color. Only the Feito themes take an accent.
 */
function AccentPicker({ theme, value }: { theme: ThemeName; value: Accent }) {
  const t = useT();
  const colors = useColors();
  const enabled = isFeitoTheme(theme);
  const custom = isHexAccent(value);
  const swatch = (accent: Accent) => themeColors(theme, accent).accent;
  return (
    <SettingsGroup title={t("Cor de destaque")} footer={enabled
      ? t("Botões, itens ativos e foco. Vale nos temas Feito; o + abre o seletor de cores do iOS.")
      : t("O tema atual usa uma cor de destaque própria.")}>
      <View style={[styles.dots, !enabled && { opacity: 0.4 }]} accessibilityRole="radiogroup" accessibilityLabel={t("Cor de destaque")}>
        {PRESETS.map((accent) => {
          const on = enabled && accent === value;
          return (
            <Pressable key={accent} disabled={!enabled} onPress={() => setDeviceSettings({ accent })} hitSlop={4}
              accessibilityRole="radio" accessibilityLabel={t(ACCENT_NAMES[accent])} accessibilityState={{ checked: on, disabled: !enabled }}
              style={[styles.dotRing, { borderColor: on ? colors.text : "transparent" }]}>
              <View style={[styles.dot, { backgroundColor: swatch(accent) }]} />
            </Pressable>
          );
        })}
        <View style={[styles.dotRing, { borderColor: enabled && custom ? colors.text : "transparent" }]}>
          <NativeHost matchContents>
            <ColorPicker selection={custom ? value : colors.accent} supportsOpacity={false}
              modifiers={[labelsHidden(), disabled(!enabled), accessibilityLabel(t("Cor personalizada"))]}
              onSelectionChange={(color) => setDeviceSettings({ accent: color.slice(0, 7).toLowerCase() as HexAccent })} />
          </NativeHost>
        </View>
      </View>
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  previews: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1 },
  mini: { flex: 1, borderRadius: 10, borderWidth: 1, padding: 10, gap: 7 },
  miniTitle: { fontFamily: fonts.title, fontSize: 15 },
  miniRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  miniCheck: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  miniLine: { flex: 1, height: 5, borderRadius: 3 },
  miniAdd: { alignSelf: "flex-end", width: 18, height: 18, borderRadius: 9 },
  segment: { paddingHorizontal: 14, paddingVertical: 12 },
  swatch: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, overflow: "hidden", flexDirection: "row" },
  swatchDot: { width: 6, height: 6, borderRadius: 3, marginTop: 8, marginLeft: 2 },
  dots: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 14 },
  dotRing: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  dot: { width: 28, height: 28, borderRadius: 14 },
  gridPage: { gap: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: GAP_X, rowGap: 16 },
  card: { gap: 6 },
  preview: { flexDirection: "row", height: 84, borderRadius: 12, overflow: "hidden", borderWidth: 1 },
  previewOn: { borderWidth: 2 },
  side: { width: "26%", gap: 5, paddingVertical: 10, paddingHorizontal: 6 },
  sideAccent: { height: 7, borderRadius: 2 },
  sideItem: { height: 5, borderRadius: 2 },
  main: { flex: 1, gap: 7, paddingVertical: 10, paddingHorizontal: 8 },
  title: { width: "50%", height: 6, borderRadius: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 5 },
  check: { width: 9, height: 9, borderRadius: 4.5, borderWidth: 1.5 },
  bar: { flex: 1, height: 5, borderRadius: 2.5 },
  badge: { position: "absolute", top: 6, right: 6, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 13, lineHeight: 17 },
  footer: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
});
