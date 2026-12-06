"use client";

import { useSyncExternalStore } from "react";

// O ambiente pertence ao aparelho, como o tema: não entra nas preferências da conta nem na sincronização.
// O script em apps/web/src/app/layout.tsx lê a mesma chave antes da primeira pintura.
const KEY = "feito:ambience";

export const WALLPAPERS = [
  "folhas", "estrelas", "xicaras", "nuvens", "patinhas", "livros",
  "codigo", "terminal", "pinguins", "tux", "linguagens", "plantas",
] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];

export const MASCOTS = ["broto", "novelo", "castanha", "pipoca"] as const;
export type Mascot = (typeof MASCOTS)[number];

export type AmbienceFace = "cozy" | "classic";
export type TitleFont = "cozy" | "classic";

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
  sounds: true,
};

const listeners = new Set<() => void>();
let raw: string | null | undefined;
let current = COZY_AMBIENCE;

const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

export function parseAmbience(value: string | null): Ambience {
  let saved: Partial<Record<keyof Ambience, unknown>> | null = null;
  try {
    saved = JSON.parse(value ?? "null");
  } catch {
    // Valor corrompido: volta ao padrão.
  }
  if (!saved || typeof saved !== "object") return COZY_AMBIENCE;
  const d = COZY_AMBIENCE;
  const intensity = Number(saved.wallpaperIntensity);
  return {
    face: saved.face === "classic" ? "classic" : "cozy",
    titleFont: saved.titleFont === "classic" ? "classic" : "cozy",
    greeting: bool(saved.greeting, d.greeting),
    wallpaper: saved.wallpaper === "none" || WALLPAPERS.includes(saved.wallpaper as Wallpaper) ? saved.wallpaper as Ambience["wallpaper"] : d.wallpaper,
    wallpaperIntensity: Number.isFinite(intensity) ? Math.round(Math.min(100, Math.max(0, intensity))) : d.wallpaperIntensity,
    mascot: saved.mascot === "none" || MASCOTS.includes(saved.mascot as Mascot) ? saved.mascot as Ambience["mascot"] : d.mascot,
    mascotReacts: bool(saved.mascotReacts, d.mascotReacts),
    mascotInProjects: bool(saved.mascotInProjects, d.mascotInProjects),
    mascotSleeps: bool(saved.mascotSleeps, d.mascotSleeps),
    sounds: bool(saved.sounds, d.sounds),
  };
}

export function getAmbience() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== raw) {
      raw = saved;
      current = parseAmbience(saved);
    }
  } catch {
    // Sem armazenamento disponível, vale a escolha desta sessão.
  }
  return current;
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** A cara aconchegante liga tudo o que estava desligado; a clássica volta ao Feito de sempre. Os sons e os ajustes do mascote ficam como estão. */
export function ambienceForFace(previous: Ambience, face: AmbienceFace): Ambience {
  if (face === "classic") return { ...previous, face, titleFont: "classic", greeting: false, wallpaper: "none", mascot: "none" };
  return {
    ...previous,
    face,
    titleFont: "cozy",
    greeting: true,
    wallpaper: previous.wallpaper === "none" ? COZY_AMBIENCE.wallpaper : previous.wallpaper,
    mascot: previous.mascot === "none" ? COZY_AMBIENCE.mascot : previous.mascot,
  };
}

function save(next: Ambience) {
  current = next;
  try {
    raw = JSON.stringify(next);
    localStorage.setItem(KEY, raw);
  } catch {
    // Sem armazenamento disponível, mantém a escolha durante esta sessão.
  }
  listeners.forEach((listener) => listener());
}

export function setAmbience(patch: Partial<Ambience>) {
  save({ ...getAmbience(), ...patch });
}

export function setAmbienceFace(face: AmbienceFace) {
  save(ambienceForFace(getAmbience(), face));
}

export const useAmbience = () => useSyncExternalStore(subscribe, getAmbience, () => COZY_AMBIENCE);

/** Opacidade do desenho do papel de parede: 40 de intensidade dá 0,1 no claro e 0,08 no escuro. */
export const wallpaperOpacity = (intensity: number, dark: boolean) => (intensity / 400) * (dark ? 0.8 : 1);

/** Aplica no elemento raiz o que o CSS precisa saber antes do React: a fonte dos títulos. */
export function applyAmbience() {
  const root = document.documentElement;
  if (getAmbience().titleFont === "cozy") root.dataset.titleFont = "cozy";
  else delete root.dataset.titleFont;
}

export function watchAmbience() {
  applyAmbience();
  return subscribe(applyAmbience);
}
