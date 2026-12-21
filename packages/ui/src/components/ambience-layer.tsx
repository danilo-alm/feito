"use client";
import { isAdminPath } from "../client/admin";
import { useAmbience } from "../client/ambience";
import { usePathname } from "../navigation";
import { useApp } from "./app";
import { MascotWalk } from "./mascot";
import { WallpaperLayer } from "./wallpaper";

/** O mascote passeia fora do Foco e da administração. Nos projetos, segue a preferência do aparelho. */
function mascotFits(pathname: string, inProjects: boolean) {
  if (pathname.startsWith("/projects/")) return inProjects;
  return !isAdminPath(pathname) && pathname !== "/focus" && !pathname.startsWith("/focus/");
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
