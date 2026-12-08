"use client";
// Rolagem de cada tela, por caminho e só na memória: ao voltar a uma tela, ela reabre onde estava.
import { useEffect, type RefObject } from "react";

const positions = new Map<string, number>();
/** Tempo máximo esperando o conteúdo crescer até a posição guardada (dados que ainda chegam). */
const RESTORE_WINDOW_MS = 3000;

export function clearScrollPositions() {
  positions.clear();
}

/**
 * No layout largo, rola a área da tela (`.content`, `.project-content`...): o primeiro contêiner rolável perto do topo
 * do `main` com pelo menos metade da altura dele. No celular, a página.
 */
function scrollerIn(main: HTMLElement): HTMLElement {
  for (const node of main.querySelectorAll<HTMLElement>(":scope > *, :scope > * > *, :scope > * > * > *")) {
    if (node.clientHeight >= main.clientHeight / 2 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return document.scrollingElement as HTMLElement ?? document.documentElement;
}

export function useScrollMemory(main: RefObject<HTMLElement | null>, pathname: string) {
  // Guarda a posição a cada rolagem da tela atual (depois da troca, a tela anterior já saiu do DOM).
  useEffect(() => {
    const node = main.current;
    if (!node) return;
    let restoring = true;
    const onScroll = (event: Event) => {
      const scroller = scrollerIn(node);
      const target = event.target === document ? document.scrollingElement : event.target;
      if (target !== scroller || restoring) return;
      positions.set(pathname, scroller.scrollTop);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });

    // Volta à posição guardada, esperando o conteúdo ter altura para ela. Quem mexe na tela antes assume a rolagem.
    const saved = positions.get(pathname) ?? 0;
    let frame = 0;
    const stop = () => {
      restoring = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.clearTimeout(timer);
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) document.removeEventListener(type, stop, true);
    };
    const attempt = () => {
      if (!restoring) return;
      const scroller = scrollerIn(node);
      scroller.scrollTop = saved;
      if (Math.abs(scroller.scrollTop - saved) < 1) stop();
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(attempt);
    });
    const timer = window.setTimeout(stop, RESTORE_WINDOW_MS);
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) document.addEventListener(type, stop, true);
    if (saved) {
      observer.observe(node, { childList: true, subtree: true });
      attempt();
    } else stop();
    return () => {
      stop();
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [main, pathname]);
}

