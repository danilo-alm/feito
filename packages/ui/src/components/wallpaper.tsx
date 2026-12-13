"use client";
import { useId } from "react";
import type { CSSProperties } from "react";
import type { Wallpaper } from "../client/ambience";
import { WALLPAPER_PATTERNS } from "../client/wallpaper-art";

/** O padrão desenhado, sem posição: serve à camada de fundo e às miniaturas dos Ajustes. */
export function WallpaperPattern({ pattern, scale = 1 }: { pattern: Wallpaper; scale?: number }) {
  const id = `wp${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { size, markup } = WALLPAPER_PATTERNS[pattern];
  return (
    <svg className="wallpaper-svg" width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}
          dangerouslySetInnerHTML={{ __html: markup.replaceAll("UID", id) }} />
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** Camada de papel de parede atrás da área principal. As tarefas ficam no cartão sólido, por cima dela. */
export function WallpaperLayer({ pattern, intensity }: { pattern: Wallpaper; intensity: number }) {
  return (
    <div className="wallpaper" aria-hidden="true" style={{ "--wallpaper-intensity": intensity } as CSSProperties}>
      <WallpaperPattern pattern={pattern} />
    </div>
  );
}
