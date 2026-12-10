import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

declare global {
  interface Window {
    /** Valor de `gtk-decoration-layout` entregue pelo lado nativo antes do primeiro desenho (só no Linux). */
    __FEITO_BUTTON_LAYOUT__?: string | null;
  }
}

export type WindowButton = "minimize" | "maximize" | "close";
export type ButtonLayout = { start: WindowButton[]; end: WindowButton[] };

const DEFAULT_LAYOUT: ButtonLayout = { start: [], end: ["minimize", "maximize", "close"] };
const buttons = new Set<string>(["minimize", "maximize", "close"]);

/**
 * Lê o formato do GTK: botões antes de `:` vão para o começo da faixa, os depois dela para o fim.
 * Itens que o app não desenha (`appmenu`, `icon`, `menu`, `spacer`) e repetidos são ignorados.
 * Sem valor, vale o layout de sempre, com os três botões no fim.
 */
export function parseButtonLayout(value: string | null | undefined): ButtonLayout {
  if (value == null) return DEFAULT_LAYOUT;
  const seen = new Set<string>();
  const side = (part: string | undefined) => (part ?? "").split(",").map((item) => item.trim())
    .filter((item): item is WindowButton => buttons.has(item) && !seen.has(item) && Boolean(seen.add(item)));
  const [start, end] = value.split(":");
  return { start: side(start), end: side(end) };
}

function initialLayout(): string | null | undefined {
  if (import.meta.env.DEV) {
    const forced = new URLSearchParams(location.search).get("button-layout");
    if (forced !== null) return forced;
  }
  return window.__FEITO_BUTTON_LAYOUT__;
}

/** Botões da janela em cada ponta da faixa. No Linux segue o sistema; no Windows, sempre no fim. */
export function useButtonLayout(platform: "windows" | "linux" | "macos"): ButtonLayout {
  const [layout, setLayout] = useState(() => platform === "linux" ? parseButtonLayout(initialLayout()) : DEFAULT_LAYOUT);
  useEffect(() => {
    if (platform !== "linux" || !isTauri()) return;
    let active = true;
    let stop: (() => void) | undefined;
    void listen<string | null>("window-button-layout", ({ payload }) => setLayout(parseButtonLayout(payload)))
      .then((unlisten) => { if (active) stop = unlisten; else unlisten(); }, () => undefined);
    return () => {
      active = false;
      stop?.();
    };
  }, [platform]);
  return platform === "macos" ? { start: [], end: [] } : layout;
}
