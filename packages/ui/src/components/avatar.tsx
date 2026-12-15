"use client";
import type { Avatar } from "@feito/core/types";
import { useT } from "./language";
import { MascotFigure, type MascotMood } from "./mascot";
import { MASCOT_NAMES } from "../client/mascot-art";
import { ICONS, MASCOT_BACKGROUNDS, isMascot } from "../client/avatar-art";

export { DEFAULT_AVATAR, ICON_AVATARS } from "../client/avatar-art";

/** Nome acessível do avatar: os mascotes têm nome próprio; os ícones são traduzidos. */
export function useAvatarLabel() {
  const t = useT();
  return (avatar: Avatar) => isMascot(avatar) ? MASCOT_NAMES[avatar] : t(ICONS[avatar].label);
}

/** Avatar redondo da conta: um mascote saindo da borda de baixo ou um ícone de duas cores. */
export function AvatarImage({ avatar, size = 64, mood = "idle" }: { avatar: Avatar; size?: number; mood?: MascotMood }) {
  if (isMascot(avatar)) {
    return (
      <span className="avatar" style={{ width: size, height: size, background: MASCOT_BACKGROUNDS[avatar] }} aria-hidden="true">
        <span className="avatar-pet" style={{ marginBottom: -Math.round(size * 0.11) }}><MascotFigure species={avatar} mood={mood} size={size} /></span>
      </span>
    );
  }
  const icon = ICONS[avatar];
  const inner = Math.round(size * 0.69);
  return (
    <span className="avatar" style={{ width: size, height: size, background: icon.bg }} aria-hidden="true">
      <svg className="avatar-icon" viewBox="0 0 48 48" style={{ width: inner, height: inner }} focusable="false">
        {icon.paths.map((path, index) => (
          <path key={index} d={path.d} fill={path.fill ?? "none"} stroke={path.stroke ?? "none"} strokeWidth={path.width ?? 1.6}
            strokeLinecap="round" strokeLinejoin="round" transform={icon.transform} />
        ))}
      </svg>
    </span>
  );
}
