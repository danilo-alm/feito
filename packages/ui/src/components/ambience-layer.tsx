"use client";
import { useAmbience } from "../client/ambience";
import { usePathname } from "../navigation";
import { useApp } from "./app";
import { MascotWalk } from "./mascot";
import { WallpaperLayer } from "./wallpaper";

/** Telas de lista em que o mascote passeia. Nos projetos, só se a pessoa pedir. */
function mascotFits(pathname: string, inProjects: boolean) {
  if (pathname.startsWith("/projects/")) return inProjects;
  return !/^\/(settings|focus)(\/|$)/.test(pathname);
}

/** Papel de parede e mascote do aparelho (Ajustes › Ambiente), atrás e em volta da área principal. */
export function AmbienceLayer() {
  const ambience = useAmbience();
  const pathname = usePathname();
  const app = useApp();
  return <>
    {ambience.wallpaper !== "none" && <WallpaperLayer pattern={ambience.wallpaper} intensity={ambience.wallpaperIntensity} />}
    {ambience.mascot !== "none" && mascotFits(pathname, ambience.mascotInProjects) && (
      <MascotWalk species={ambience.mascot} reacts={ambience.mascotReacts} sleeps={ambience.mascotSleeps} timezone={app.timezone} />
    )}
  </>;
}
