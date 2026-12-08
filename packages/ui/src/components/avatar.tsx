"use client";
import type { Avatar } from "@feito/core/types";
import { MASCOTS, type Mascot } from "../client/ambience";
import { useT } from "./language";
import { MascotFigure, type MascotMood } from "./mascot";

type IconPath = { d: string; fill?: string; stroke?: string; width?: number };
type IconAvatar = Exclude<Avatar, Mascot>;

export const MASCOT_NAMES: Record<Mascot, string> = { broto: "Broto", novelo: "Novelo", castanha: "Castanha", pipoca: "Pipoca", picole: "Picolé" };
const MASCOT_BACKGROUNDS: Record<Mascot, string> = { broto: "#CFE3D3", novelo: "#E3DDF2", castanha: "#E2EAD5", pipoca: "#D6E6F5", picole: "#F6E2CF" };

// Ícones de duas cores num quadro de 48 px. Tux por Larry Ewing, feito com o GIMP.
const ICONS: Record<IconAvatar, { label: string; bg: string; transform?: string; paths: IconPath[] }> = {
  livros: { label: "Livros", bg: "#E3DDF2", paths: [{ d: "M11 14 H18 V38 H11Z M19 10 H26 V38 H19Z", fill: "#8E7CD9", stroke: "#4B3C8C" }, { d: "M28 16 L34 14.5 L40 37 L34 38.5Z", fill: "#E9A86A", stroke: "#8E5A2E" }, { d: "M11 19 H18 M19 15 H26 M19 33 H26 M8 38.5 H41", stroke: "#4B3C8C", width: 1.8 }] },
  codigo: { label: "Programação", bg: "#DDE9E1", paths: [{ d: "M8 12 H40 A3 3 0 0 1 43 15 V34 A3 3 0 0 1 40 37 H8 A3 3 0 0 1 5 34 V15 A3 3 0 0 1 8 12Z", fill: "#FFFEFB", stroke: "#1E5B45" }, { d: "M5 18 H43 V15 A3 3 0 0 0 40 12 H8 A3 3 0 0 0 5 15Z", fill: "#6CCB98", stroke: "#1E5B45" }, { d: "M17 23 L13 27.5 L17 32 M31 23 L35 27.5 L31 32 M26 21.5 L22 33.5", stroke: "#1E5B45", width: 2.2 }] },
  computador: { label: "Computador", bg: "#D6E6F5", paths: [{ d: "M11 11 H37 A2 2 0 0 1 39 13 V31 H9 V13 A2 2 0 0 1 11 11Z", fill: "#2B4A8C", stroke: "#1B2F5C" }, { d: "M5 31 H43 L41 36.5 H7Z", fill: "#C9D3E6", stroke: "#1B2F5C" }, { d: "M14 17 H26 M14 21.5 H32 M14 26 H22", stroke: "#8EA6E6", width: 2.2 }] },
  terminal: { label: "Terminal", bg: "#E4E1DA", paths: [{ d: "M8 11 H40 A3 3 0 0 1 43 14 V35 A3 3 0 0 1 40 38 H8 A3 3 0 0 1 5 35 V14 A3 3 0 0 1 8 11Z", fill: "#2A2926", stroke: "#121110" }, { d: "M11 20 L16 24 L11 28", stroke: "#6CCB98", width: 2.4 }, { d: "M19 29 H27", stroke: "#EDE9E2", width: 2.4 }] },
  tux: { label: "Tux", bg: "#E8E6E1", transform: "translate(4.2 2.5) scale(.82)", paths: [{ d: "M22 2 C13 2 10 10 10 18 C10 22 9 25 7 29 C3 35 2 42 6 46 C9 49 14 47 17 49 H27 C30 47 35 49 38 46 C42 42 41 35 37 29 C35 25 34 22 34 18 C34 10 31 2 22 2Z", fill: "#2A2926", stroke: "#121110" }, { d: "M22 20 C16 20 13 27 13 35 C13 42 16 47 22 47 C28 47 31 42 31 35 C31 27 28 20 22 20Z", fill: "#FFFEFB" }, { d: "M18 7.6 C16.6 7.6 15.4 9.1 15.4 11 C15.4 12.9 16.6 14.4 18 14.4 C19.4 14.4 20.6 12.9 20.6 11 C20.6 9.1 19.4 7.6 18 7.6Z M26 7.6 C24.6 7.6 23.4 9.1 23.4 11 C23.4 12.9 24.6 14.4 26 14.4 C27.4 14.4 28.6 12.9 28.6 11 C28.6 9.1 27.4 7.6 26 7.6Z", fill: "#FFFEFB" }, { d: "M18.8 10.4 a1.2 1.2 0 1 0 0.1 0Z M25.2 10.4 a1.2 1.2 0 1 0 0.1 0Z", fill: "#2A2926" }, { d: "M16.5 15.5 C19 13.8 25 13.8 27.5 15.5 C26 18.5 18 18.5 16.5 15.5Z M10 47 C6 47 4 50 6 52 H18 C20 50 17 47 14 47Z M34 47 C38 47 40 50 38 52 H26 C24 50 27 47 30 47Z", fill: "#F2B33A", stroke: "#B5781E", width: 1.2 }] },
  cafe: { label: "Café", bg: "#EFD9C6", paths: [{ d: "M11 20 H33 V27 A11 11 0 0 1 11 27Z", fill: "#FFFEFB", stroke: "#7A5235" }, { d: "M33 21.5 A5 5 0 0 1 33 31.5 M7 39.5 H37", stroke: "#7A5235", width: 2.0 }, { d: "M18 15 Q16 12 18 9 M25 15 Q23 12 25 9", stroke: "#B07A54", width: 2.0 }, { d: "M12.5 22 H31.5", stroke: "#B07A54", width: 2.4 }] },
  planta: { label: "Planta", bg: "#D8E8DA", paths: [{ d: "M24 30 C16 28 13 20 15 15 C21 17 24 23 24 30Z M24 30 C32 28 35 20 33 15 C27 17 24 23 24 30Z M24 30 C22.5 22 23 13 24 8 C25.5 13 26 22 24 30Z", fill: "#62AB7B", stroke: "#2F6B4A" }, { d: "M15 30 H33 L31 41 H17Z", fill: "#E0873A", stroke: "#9A4F1E" }, { d: "M13 30 H35", stroke: "#9A4F1E", width: 2.2 }] },
  musica: { label: "Música", bg: "#F6D2DE", paths: [{ d: "M10 28 V24 A14 14 0 0 1 38 24 V28", stroke: "#8C2F55", width: 2.6 }, { d: "M8 27 H14 V39 H8 A2 2 0 0 1 6 37 V29 A2 2 0 0 1 8 27Z M34 27 H40 A2 2 0 0 1 42 29 V37 A2 2 0 0 1 40 39 H34Z", fill: "#E05A8C", stroke: "#8C2F55" }] },
  camera: { label: "Fotografia", bg: "#FCE3C2", paths: [{ d: "M8 16 H16 L19 12 H29 L32 16 H40 A3 3 0 0 1 43 19 V35 A3 3 0 0 1 40 38 H8 A3 3 0 0 1 5 35 V19 A3 3 0 0 1 8 16Z", fill: "#4A4740", stroke: "#2A2926" }, { d: "M24 19 A8 8 0 1 0 24.1 19Z", fill: "#9FB8D6", stroke: "#2A2926", width: 1.8 }, { d: "M21.5 23 A2 2 0 1 0 21.6 23Z", fill: "#FFFFFF" }, { d: "M36 21 H38.5", stroke: "#F2C94C", width: 2.4 }] },
  lua: { label: "Lua", bg: "#2B3550", paths: [{ d: "M30 9 A15 15 0 1 0 39 33 A12 12 0 1 1 30 9Z", fill: "#F3E2A9", stroke: "#C9B06A" }, { d: "M19 25 a2.2 2.2 0 1 0 0.1 0Z M24 33 a1.6 1.6 0 1 0 0.1 0Z M15 32 a1.2 1.2 0 1 0 0.1 0Z", fill: "#E2CC86" }, { d: "M38 11 h.1 M41 18 h.1 M12 11 h.1", stroke: "#F3E2A9", width: 2.4 }] },
};

/** Sem escolha, a conta aparece com o Broto. */
export const DEFAULT_AVATAR: Avatar = "broto";

export const ICON_AVATARS = Object.keys(ICONS) as IconAvatar[];
const isMascot = (avatar: Avatar): avatar is Mascot => (MASCOTS as readonly string[]).includes(avatar);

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
