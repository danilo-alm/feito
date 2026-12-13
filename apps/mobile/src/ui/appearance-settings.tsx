import { Button, ColorPicker, HStack, Image, Popover, Text as SwiftText, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel, background, buttonStyle, disabled, font, foregroundStyle, frame, labelsHidden, padding, shapes,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ACCENTS, isHexAccent, type Accent, type DarkTheme, type HexAccent, type LightTheme, type PresetAccent } from "@feito/core/types";
import {
  chosenAccent, chosenDark, chosenLight, darkThemes, isFeitoTheme, isLightTheme, lightThemes, themeName, type ThemeName,
} from "@feito/ui/client/themes";
import { setDeviceSettings, useDeviceSettings } from "../data/device-settings";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { SettingsRow, Toggle } from "./settings-rows";
import { fonts, themeColors, useColors, useThemeName } from "./theme";
import { THEMES } from "./themes.generated";

/** `ThemeSettings` of the web: follow the system with a light and a dark theme, or keep one theme. */
export function ThemeSettings() {
  const t = useT();
  const colors = useColors();
  const settings = useDeviceSettings();
  const current = useThemeName();
  const follow = settings.theme === "system";
  const pickFixed = (theme: ThemeName) => setDeviceSettings(isLightTheme(theme)
    ? { theme: "light", lightTheme: theme }
    : { theme: "dark", darkTheme: theme as DarkTheme });
  return (
    <>
      <SettingsRow first label={t("Seguir o sistema")} hint={t("Usa um tema quando o sistema estiver claro e outro quando estiver escuro.")}
        control={<Toggle on={follow} label={t("Seguir o sistema")}
          onChange={(on) => setDeviceSettings({ theme: on ? "system" : isLightTheme(current) ? "light" : "dark" })} />}
        extra={follow ? (
          <View style={styles.groups}>
            <GroupHeading icon="sun.max" label={t("Quando o sistema estiver claro")} color={colors.text2} />
            <ThemeGrid themes={lightThemes} value={chosenLight(settings)}
              onPick={(theme) => setDeviceSettings({ lightTheme: theme as LightTheme })} />
            <GroupHeading icon="moon" label={t("Quando o sistema estiver escuro")} color={colors.text2} />
            <ThemeGrid themes={darkThemes} value={chosenDark(settings)}
              onPick={(theme) => setDeviceSettings({ darkTheme: theme as DarkTheme })} />
          </View>
        ) : (
          <View style={styles.groups}>
            <ThemeGrid themes={[...lightThemes, ...darkThemes]} value={current} onPick={pickFixed} />
          </View>
        )} />
      <AccentPicker theme={current} value={chosenAccent(settings)} />
    </>
  );
}

function GroupHeading({ icon, label, color }: { icon: "sun.max" | "moon"; label: string; color: string }) {
  return (
    <View style={styles.groupHeading} accessibilityRole="header">
      <NativeHost matchContents>
        <Image systemName={icon} size={15} modifiers={[foregroundStyle(color)]} />
      </NativeHost>
      <Text style={[styles.groupLabel, { color }]}>{label}</Text>
    </View>
  );
}

const CARD_MIN = 88;
const GAP_X = 10;

/** `.theme-grid` on a phone: as many 88-point columns as fit, the cards stretched to fill the row. */
function ThemeGrid({ themes, value, onPick }: { themes: readonly ThemeName[]; value: ThemeName; onPick: (theme: ThemeName) => void }) {
  const [width, setWidth] = useState(0);
  const columns = Math.max(1, Math.floor((width + GAP_X) / (CARD_MIN + GAP_X)));
  const cardWidth = width ? (width - (columns - 1) * GAP_X) / columns : 0;
  return (
    <View style={styles.grid} accessibilityRole="radiogroup" onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {cardWidth > 0 && themes.map((theme) => (
        <ThemeCard key={theme} theme={theme} width={cardWidth} checked={theme === value} onPick={() => onPick(theme)} />
      ))}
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
      <View>
        {checked ? (
          <>
            <View style={[styles.ring, styles.ringOuter, { borderColor: tokens.focus }]} />
            <View style={[styles.ring, styles.ringInner, { borderColor: tokens.surface }]} />
          </>
        ) : <View style={[styles.ring, styles.ringIdle, { borderColor: tokens.line }]} />}
        <View style={[styles.preview, { backgroundColor: tokens.bg }]}>
          <View style={[styles.side, { backgroundColor: tokens.sidebar }]}>
            <View style={[styles.sideAccent, { backgroundColor: tokens.accent }]} />
            <View style={[styles.sideItem, { backgroundColor: tokens.lineStrong }]} />
            <View style={[styles.sideItem, { backgroundColor: tokens.lineStrong }]} />
          </View>
          <View style={styles.main}>
            <View style={[styles.title, { backgroundColor: tokens.text }]} />
            {[tokens.projVioleta, tokens.projAmbar, tokens.projTurquesa].map((tone) => (
              <View key={tone} style={styles.row}>
                <View style={[styles.check, { borderColor: tone }]} />
                <View style={[styles.bar, { backgroundColor: tokens.line }]} />
              </View>
            ))}
          </View>
        </View>
      </View>
      <Text style={[styles.name, { color: colors.text, fontFamily: checked ? fonts.bold : fonts.text }]}>{name}</Text>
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
const COLUMNS = 5;

/**
 * `AccentPicker` of the web: the presets in a popover grid of five, as there, with the system color
 * picker in place of the web's own editor for a custom color. Only the Feito themes take an accent.
 */
function AccentPicker({ theme, value }: { theme: ThemeName; value: Accent }) {
  const t = useT();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const enabled = isFeitoTheme(theme);
  const custom = isHexAccent(value);
  const swatch = (accent: Accent) => themeColors(theme, accent).accent;
  const label = custom ? value.toUpperCase() : t(ACCENT_NAMES[value]);
  const pick = (accent: Accent) => {
    setOpen(false);
    if (accent !== value) setDeviceSettings({ accent });
  };
  const cells: (PresetAccent | "custom")[] = [...PRESETS, "custom"];
  const rows = Array.from({ length: Math.ceil(cells.length / COLUMNS) }, (_, row) => cells.slice(row * COLUMNS, row * COLUMNS + COLUMNS));
  return (
    <SettingsRow label={t("Cor de destaque")}
      hint={enabled ? t("Personaliza botões, itens ativos e indicadores de foco.") : t("O tema atual usa uma cor de destaque própria.")}
      control={(
        <NativeHost matchContents>
          <Popover isPresented={enabled && open} onIsPresentedChange={setOpen} arrowEdge="bottom">
            <Popover.Trigger>
              <Button onPress={() => setOpen(true)} modifiers={[buttonStyle("plain"), disabled(!enabled), accessibilityLabel(`${t("Cor de destaque")}: ${label}`)]}>
                <HStack spacing={8} modifiers={[padding({ vertical: 6 })]}>
                  <Image systemName="circle.fill" size={16} modifiers={[foregroundStyle(enabled ? colors.accent : THEMES[theme].accent)]} />
                  {enabled ? (
                    <>
                      <SwiftText modifiers={[font({ family: "Inter", size: 15 }), foregroundStyle(colors.accentText)]}>{label}</SwiftText>
                      <Image systemName="chevron.up.chevron.down" size={12} modifiers={[foregroundStyle(colors.accentText)]} />
                    </>
                  ) : <Image systemName="lock" size={13} modifiers={[foregroundStyle(colors.text3)]} />}
                </HStack>
              </Button>
            </Popover.Trigger>
            <Popover.Content>
              <VStack spacing={4} modifiers={[padding({ all: 10 })]}>
                {rows.map((row, index) => (
                  <HStack key={index} spacing={4}>
                    {row.map((accent) => accent === "custom" ? (
                      <ZStack key={accent} modifiers={[frame({ width: 44, height: 44 }),
                        background(custom ? colors.accentSoft : "transparent", shapes.roundedRectangle({ cornerRadius: 10 }))]}>
                        <ColorPicker selection={custom ? value : colors.accent} supportsOpacity={false}
                          modifiers={[labelsHidden(), accessibilityLabel(t("Cor personalizada"))]}
                          onSelectionChange={(color) => setDeviceSettings({ accent: color.slice(0, 7).toLowerCase() as HexAccent })} />
                      </ZStack>
                    ) : (
                      <Button key={accent} onPress={() => pick(accent)}
                        modifiers={[buttonStyle("plain"), accessibilityLabel(t(ACCENT_NAMES[accent]))]}>
                        <ZStack modifiers={[frame({ width: 44, height: 44 }),
                          background(accent === value ? colors.accentSoft : "transparent", shapes.roundedRectangle({ cornerRadius: 10 }))]}>
                          <Image systemName="circle.fill" size={26} modifiers={[foregroundStyle(swatch(accent))]} />
                          {accent === value && (
                            <Image systemName="checkmark" size={12} modifiers={[font({ weight: "bold", size: 12 }),
                              foregroundStyle(themeColors(theme, accent).onAccent)]} />
                          )}
                        </ZStack>
                      </Button>
                    ))}
                  </HStack>
                ))}
              </VStack>
            </Popover.Content>
          </Popover>
        </NativeHost>
      )} />
  );
}

const styles = StyleSheet.create({
  groups: { gap: 10, paddingTop: 4 },
  groupHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  groupLabel: { fontFamily: fonts.semibold, fontSize: 13 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: GAP_X, rowGap: 12 },
  card: { gap: 6 },
  ring: { position: "absolute" },
  ringIdle: { top: -1, left: -1, right: -1, bottom: -1, borderRadius: 11, borderWidth: 1 },
  ringInner: { top: -2, left: -2, right: -2, bottom: -2, borderRadius: 12, borderWidth: 2 },
  ringOuter: { top: -4, left: -4, right: -4, bottom: -4, borderRadius: 14, borderWidth: 2 },
  preview: { flexDirection: "row", height: 60, borderRadius: 10, overflow: "hidden" },
  side: { width: "26%", gap: 4, paddingVertical: 8, paddingHorizontal: 5 },
  sideAccent: { height: 6, borderRadius: 2 },
  sideItem: { height: 4, borderRadius: 2 },
  main: { flex: 1, gap: 5, paddingVertical: 8, paddingHorizontal: 7 },
  title: { width: "50%", height: 5, borderRadius: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  check: { width: 7, height: 7, borderRadius: 3.5, borderWidth: 1.5 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  name: { fontSize: 12, lineHeight: 16 },
});
