import { useMemo } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { useAmbience, type Wallpaper } from "@feito/ui/client/ambience";
import { WALLPAPER_PATTERNS } from "@feito/ui/client/wallpaper-art";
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
 * (a quarter of it in light, a fifth in dark). Tasks keep their solid cards over it.
 */
export function WallpaperLayer() {
  const { wallpaper, wallpaperIntensity } = useAmbience();
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  if (wallpaper === "none" || wallpaperIntensity === 0) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { opacity: wallpaperIntensity / (dark ? 500 : 400) }]} pointerEvents="none">
      <WallpaperPattern pattern={wallpaper} color={colors.accentText} />
    </View>
  );
}
