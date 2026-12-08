"use client";
import { useSyncExternalStore } from "react";
import type { Locale, TimeFormat } from "@feito/core/types";
import type { Ambience, Mascot } from "./ambience";

// O primeiro acesso é por aparelho: a conta guarda idioma, fuso, nome e avatar; este aparelho guarda que a pessoa
// já passou pela apresentação, assim como guarda a aparência, o mascote e o papel de parede.
const KEY = "feito:onboarded";

export function deviceOnboarded() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    // Sem armazenamento, não insiste a cada visita.
    return true;
  }
}

export function markDeviceOnboarded() {
  try { localStorage.setItem(KEY, "1"); } catch { /* Sem armazenamento disponível. */ }
}

// Enquanto a apresentação está na tela, a faixa de título do desktop esconde o que só serve ao app:
// recolher o menu, voltar e avançar, e o vidro sobre o conteúdo.
const listeners = new Set<() => void>();
let showing = false;

export function setOnboardingShowing(value: boolean) {
  if (showing === value) return;
  showing = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useOnboardingShowing = () => useSyncExternalStore(subscribe, () => showing, () => false);

/**
 * Formato de hora mais usado em cada idioma, fixo: o relógio que o navegador informa segue o ajuste do sistema
 * (o WebKit do desktop devolve 12 horas para o português num Mac em 12 horas), não o costume do idioma.
 * Só o inglês fica com 12 horas, como nos Estados Unidos; os demais usam 24.
 */
const LIKELY_TIME_FORMAT: Record<Locale, TimeFormat> = { "pt-BR": "24h", "pt-PT": "24h", en: "12h", es: "24h", fr: "24h", it: "24h", de: "24h" };

export function likelyTimeFormat(locale: Locale): TimeFormat {
  return LIKELY_TIME_FORMAT[locale];
}

/** O mascote do alto do cartão: só na aconchegante e só enquanto o escolhido não for "Nenhum". */
export function onboardingMascot(face: Ambience["face"], mascot: Ambience["mascot"]): Mascot | null {
  return face === "cozy" && mascot !== "none" ? mascot : null;
}
