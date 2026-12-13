"use client";

import { useSyncExternalStore } from "react";
import { deviceStorage } from "./device-storage";

// O ambiente pertence ao aparelho, como o tema: não entra nas preferências da conta nem na sincronização.
// O script em apps/web/src/app/layout.tsx lê a mesma chave antes da primeira pintura. O app nativo guarda no
// próprio armazenamento (veja client/device-storage.ts), com as mesmas regras.
const KEY = "feito:ambience";

export const WALLPAPERS = [
  "folhas", "estrelas", "xicaras", "nuvens", "patinhas", "livros",
  "codigo", "terminal", "pinguins", "tux", "linguagens", "plantas",
] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];

export const MASCOTS = ["broto", "novelo", "castanha", "pipoca", "picole", "tux"] as const;
export type Mascot = (typeof MASCOTS)[number];

export type AmbienceFace = "cozy" | "classic";
export const TITLE_FONTS = ["cozy", "classic", "dyslexic"] as const;
export type TitleFont = (typeof TITLE_FONTS)[number];

export type Ambience = {
  face: AmbienceFace;
  titleFont: TitleFont;
  greeting: boolean;
  wallpaper: Wallpaper | "none";
  /** De 0 a 100. */
  wallpaperIntensity: number;
  mascot: Mascot | "none";
  mascotReacts: boolean;
  mascotInProjects: boolean;
  mascotSleeps: boolean;
  seasonalAccessories: boolean;
  sounds: boolean;
};

export const COZY_AMBIENCE: Ambience = {
  face: "cozy",
  titleFont: "cozy",
  greeting: true,
  wallpaper: "folhas",
  wallpaperIntensity: 40,
  mascot: "broto",
  mascotReacts: true,
  mascotInProjects: true,
  mascotSleeps: true,
  seasonalAccessories: true,
  sounds: true,
};

const CLASSIC_AMBIENCE: Ambience = {
  ...COZY_AMBIENCE,
  face: "classic",
  titleFont: "classic",
  greeting: false,
  wallpaper: "none",
  mascot: "none",
};

type AmbienceSelection = { active: Ambience; alternate: Ambience };
type AmbiencePatch = Partial<Omit<Ambience, "face">>;

const listeners = new Set<() => void>();
let raw: string | null | undefined;
let current: AmbienceSelection = { active: COZY_AMBIENCE, alternate: CLASSIC_AMBIENCE };

const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

function parseOptions(value: unknown, d: Ambience): Ambience {
  if (!value || typeof value !== "object") return d;
  const saved = value as Partial<Record<keyof Ambience, unknown>>;
  const intensity = Number(saved.wallpaperIntensity);
  return {
    face: d.face,
    titleFont: TITLE_FONTS.includes(saved.titleFont as TitleFont) ? saved.titleFont as TitleFont : d.titleFont,
    greeting: bool(saved.greeting, d.greeting),
    wallpaper: saved.wallpaper === "none" || WALLPAPERS.includes(saved.wallpaper as Wallpaper) ? saved.wallpaper as Ambience["wallpaper"] : d.wallpaper,
    wallpaperIntensity: Number.isFinite(intensity) ? Math.round(Math.min(100, Math.max(0, intensity))) : d.wallpaperIntensity,
    mascot: saved.mascot === "none" || MASCOTS.includes(saved.mascot as Mascot) ? saved.mascot as Ambience["mascot"] : d.mascot,
    mascotReacts: bool(saved.mascotReacts, d.mascotReacts),
    mascotInProjects: bool(saved.mascotInProjects, d.mascotInProjects),
    mascotSleeps: bool(saved.mascotSleeps, d.mascotSleeps),
    seasonalAccessories: bool(saved.seasonalAccessories, d.seasonalAccessories),
    sounds: bool(saved.sounds, d.sounds),
  };
}

export function parseAmbience(value: string | null): AmbienceSelection {
  let saved: { face?: unknown; alternate?: unknown } | null = null;
  try {
    saved = JSON.parse(value ?? "null");
  } catch {
    // Valor corrompido: volta ao padrão.
  }
  const classic = saved?.face === "classic";
  return {
    active: parseOptions(saved, classic ? CLASSIC_AMBIENCE : COZY_AMBIENCE),
    alternate: parseOptions(saved?.alternate, classic ? COZY_AMBIENCE : CLASSIC_AMBIENCE),
  };
}

function readSelection() {
  try {
    const saved = deviceStorage().getItem(KEY);
    if (saved !== raw) {
      raw = saved;
      current = parseAmbience(saved);
    }
  } catch {
    // Sem armazenamento disponível, vale a escolha desta sessão.
  }
  return current;
}

export function getAmbience() {
  return readSelection().active;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const unsubscribe = deviceStorage().subscribe?.(KEY, listener);
  return () => {
    listeners.delete(listener);
    unsubscribe?.();
  };
}

function save(next: AmbienceSelection) {
  current = next;
  try {
    // Mantém as opções ativas na raiz para o script da primeira pintura da web.
    const saved = JSON.stringify({ ...next.active, alternate: next.alternate });
    deviceStorage().setItem(KEY, saved);
    raw = saved;
  } catch {
    // Sem armazenamento disponível, mantém a escolha durante esta sessão.
  }
  listeners.forEach((listener) => listener());
}

export function setAmbience(patch: AmbiencePatch, face?: AmbienceFace) {
  const selection = readSelection();
  const target = !face || face === selection.active.face ? "active" : "alternate";
  save({ ...selection, [target]: { ...selection[target], ...patch } });
}

export function setAmbienceFace(face: AmbienceFace) {
  const { active, alternate } = readSelection();
  if (active.face !== face) save({ active: alternate, alternate: active });
}

export const useAmbience = () => useSyncExternalStore(subscribe, getAmbience, () => COZY_AMBIENCE);

/** Aplica no elemento raiz o que o CSS precisa saber antes do React: a cara e a fonte dos títulos. */
export function applyAmbience() {
  const root = document.documentElement;
  const { face, titleFont } = getAmbience();
  if (face === "classic") root.dataset.face = "classic";
  else delete root.dataset.face;
  if (titleFont === "classic") delete root.dataset.titleFont;
  else root.dataset.titleFont = titleFont;
}

export function watchAmbience() {
  applyAmbience();
  return subscribe(applyAmbience);
}
