import { useMemo } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop, SvgXml } from "react-native-svg";
import type { Wallpaper } from "@feito/ui/client/ambience";
import { WALLPAPER_PATTERNS } from "@feito/ui/client/wallpaper-art";
import { useAmbience } from "../data/ambience";
import { useColors } from "./theme";

/** The pattern drawn over the whole box, as `WallpaperPattern` on the web, in the current color. */
export function WallpaperPattern({ pattern, scale = 1, color }: { pattern: Wallpaper; scale?: number; color: string }) {
  const xml = useMemo(() => {
    const { size, markup } = WALLPAPER_PATTERNS[pattern];
    const id = `wp-${pattern}`;
    // The native SVG parser leaves XML entities in text nodes as literal text.
    const drawing = markup.replaceAll("UID", id).replaceAll("currentColor", color)
      .replace(/>([^<>]*&(?:lt|gt);[^<>]*)</g, (_, content: string) =>
        `><![CDATA[${content.replaceAll("&lt;", "<").replaceAll("&gt;", ">")}]]><`);
    return `<svg width="100%" height="100%"><defs><pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="scale(${scale})">${drawing}</pattern></defs><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
  }, [pattern, scale, color]);
  return <SvgXml xml={xml} width="100%" height="100%" />;
}

/**
 * The wallpaper behind a page, as `.wallpaper` on the web: in the accent's text color, at the chosen intensity
 * (a quarter of it in light, a fifth in dark). Tasks keep their solid cards over it. Toward the top it fades
 * into the page's background, so the large title and the first headings read on a clean ground; screens with no
 * title, as the onboarding, show it whole with `fade={false}`.
 */
export function WallpaperLayer({ fade: fades = true }: { fade?: boolean } = {}) {
  const { wallpaper, wallpaperIntensity } = useAmbience();
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const { top } = useSafeAreaInsets();
  if (wallpaper === "none" || wallpaperIntensity === 0) return null;
  // Clean behind the status bar and the large title, then the pattern comes in gradually.
  const clear = top + 96;
  const fade = clear + 180;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { opacity: wallpaperIntensity / (dark ? 500 : 400) }]}>
        <WallpaperPattern pattern={wallpaper} color={colors.accentText} />
      </View>
      {fades && <Svg width="100%" height={fade} style={styles.fade}>
        <Defs>
          <LinearGradient id="wallpaper-fade" x1="0" y1="0" x2="0" y2={fade} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={colors.bg} stopOpacity={1} />
            <Stop offset={clear / fade} stopColor={colors.bg} stopOpacity={0.9} />
            <Stop offset={1} stopColor={colors.bg} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={fade} fill="url(#wallpaper-fade)" />
      </Svg>}
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", top: 0, left: 0, right: 0 },
});
