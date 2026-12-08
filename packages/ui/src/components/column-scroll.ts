"use client";
import { useEffect } from "react";
import { dragPointer } from "./drag-pointer";

/** Área rolável de uma coluna do Painel: o que fica abaixo do cabeçalho. */
const COLUMN_BODY = ".col-body";
/** Folga entre o item revelado e a borda da coluna, para o contorno de foco caber. */
const REVEAL_GAP = 6;
/** Faixa junto às bordas da coluna em que o arraste começa a rolar, e a maior velocidade (px por quadro de 60 Hz). */
const EDGE = 64;
const MAX_STEP = 14;
/** Quanto o ponteiro precisa andar na vertical para a rolagem naquele sentido valer. */
const INTENT = 5;

export const isColumnBody = (node: EventTarget | null): node is HTMLElement =>
  node instanceof HTMLElement && node.matches(COLUMN_BODY);

/** `onScroll` da coluna: longe do topo, ela marca `data-scrolled` e as tarefas que passam do cabeçalho esmaecem. */
export function markColumnScroll(event: { currentTarget: HTMLElement }) {
  const body = event.currentTarget;
  body.toggleAttribute("data-scrolled", body.scrollTop > 0);
}

/**
 * Rola a coluna do Painel até o item aparecer; sem coluna em volta, não faz nada.
 * Mede pela posição no layout: durante as animações de lista, o item é desenhado onde estava antes.
 */
export function revealInColumn(node: HTMLElement) {
  const body = node.closest<HTMLElement>(COLUMN_BODY);
  if (!body) return;
  let top = 0;
  for (let current: HTMLElement | null = node; current && current !== body; current = current.offsetParent as HTMLElement | null) {
    top += current.offsetTop;
  }
  const bottom = top + node.offsetHeight + REVEAL_GAP - body.clientHeight;
  // Um item mais alto que a coluna fica alinhado pelo começo.
  const next = Math.min(Math.max(body.scrollTop, bottom), top - REVEAL_GAP);
  if (next !== body.scrollTop) body.scrollTop = next;
  body.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/**
 * Durante um arraste, rola a coluna sob o ponteiro quando ele chega perto do topo ou do fim dela.
 * A biblioteca de arraste só rola quem contém o destino, e a área rolável fica dentro da coluna.
 * `startY` é a altura em que o gesto começou, ou `null` sem arraste: só rola no sentido em que o ponteiro já andou,
 * para uma tarefa pega perto da borda não sair correndo.
 */
export function useColumnAutoScroll(startY: number | null) {
  useEffect(() => {
    if (startY === null) return;
    let frame = 0;
    let last = performance.now();
    let up = false;
    let down = false;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const frames = Math.min(3, (now - last) / (1000 / 60));
      last = now;
      const point = dragPointer();
      if (!point) return;
      up ||= point.y < startY - INTENT;
      down ||= point.y > startY + INTENT;
      for (const body of document.querySelectorAll<HTMLElement>(COLUMN_BODY)) {
        const column = body.parentElement!.getBoundingClientRect();
        // Abaixo da coluna (a faixa da barra de abas, no celular) continua valendo como o fim dela.
        if (point.x < column.left || point.x > column.right || point.y < column.top) continue;
        const rect = body.getBoundingClientRect();
        const top = Math.max(rect.top, 0);
        const bottom = Math.min(rect.bottom, window.innerHeight);
        const edge = Math.min(EDGE, (bottom - top) / 4);
        if (edge <= 0) return;
        const before = up ? Math.min(1, (top + edge - point.y) / edge) : 0;
        const after = down ? Math.min(1, (point.y - bottom + edge) / edge) : 0;
        const strength = after > 0 ? after : before > 0 ? -before : 0;
        if (strength) body.scrollTop += Math.sign(strength) * Math.max(1, Math.round(Math.abs(strength) * MAX_STEP * frames));
        return;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [startY]);
}
