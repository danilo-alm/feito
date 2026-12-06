"use client";
import { useAmbience } from "../client/ambience";
import { WallpaperLayer } from "./wallpaper";

/** Papel de parede e mascote do aparelho (Ajustes › Ambiente), atrás e em volta da área principal. */
export function AmbienceLayer() {
  const ambience = useAmbience();
  return <>
    {ambience.wallpaper !== "none" && <WallpaperLayer pattern={ambience.wallpaper} intensity={ambience.wallpaperIntensity} />}
  </>;
}
