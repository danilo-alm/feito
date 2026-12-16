"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IconChevronLeft, IconChevronRight } from "./icons";
import { useT } from "./language";
import { motionMs } from "./motion";
import { MOBILE_QUERY } from "./ui";

/**
 * Painel com setas nas bordas: com as barras de rolagem escondidas, elas mostram que há colunas fora da tela
 * e avançam uma coluna por clique. Cada seta só aparece quando há o que ver daquele lado, com um degradê na borda.
 * No toque, o arrasto lateral já basta e as setas ficam escondidas pelo CSS.
 */
export function BoardFrame({ className = "", children }: { className?: string; children: ReactNode }) {
  const t = useT();
  const board = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const endButton = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState({ start: false, end: false });

  const measure = () => {
    const node = board.current;
    if (!node) return;
    const max = node.scrollWidth - node.clientWidth;
    const next = { start: node.scrollLeft > 1, end: node.scrollLeft < max - 1 };
    setMore((current) => current.start === next.start && current.end === next.end ? current : next);
  };

  // Colunas entram, saem e mudam com o filtro: mede a cada renderização, e também quando a janela muda de tamanho.
  useLayoutEffect(measure);
  useEffect(() => {
    const node = board.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = board.current;
    return node ? phoneSwipe(node) : undefined;
  }, []);

  // A seta que some leva o foco para a outra, em vez de largá-lo no corpo da página.
  useEffect(() => {
    const active = document.activeElement;
    if (!more.start && active === startButton.current && more.end) endButton.current?.focus();
    if (!more.end && active === endButton.current && more.start) startButton.current?.focus();
  }, [more]);

  /** Alinha a próxima coluna (ou a anterior) com a margem do painel. */
  const step = (direction: 1 | -1) => {
    const node = board.current;
    if (!node) return;
    const origin = node.getBoundingClientRect().left + (Number.parseFloat(getComputedStyle(node).paddingInlineStart) || 0);
    const offsets = [...node.children]
      .filter((child): child is HTMLElement => child instanceof HTMLElement && child.offsetWidth > 0)
      .map((child) => child.getBoundingClientRect().left - origin);
    const target = direction > 0
      ? offsets.find((offset) => offset > 1)
      : offsets.filter((offset) => offset < -1).at(-1);
    node.scrollBy({ left: target ?? direction * node.clientWidth, behavior: motionMs("base") ? "smooth" : "instant" });
  };

  return (
    <div className="board-frame">
      <div ref={board} className={`board ${className}`.trim()} onScroll={measure}
        data-more-start={more.start || undefined} data-more-end={more.end || undefined}>
        {children}
      </div>
      <button ref={startButton} type="button" className="board-arrow start" aria-label={t("Colunas anteriores")}
        data-show={more.start || undefined} inert={!more.start} onClick={() => step(-1)}><IconChevronLeft /></button>
      <button ref={endButton} type="button" className="board-arrow end" aria-label={t("Próximas colunas")}
        data-show={more.end || undefined} inert={!more.end} onClick={() => step(1)}><IconChevronRight /></button>
    </div>
  );
}

/** Colunas por gesto: começa no 10º pixel, e só se o dedo foi mais para o lado do que para cima ou para baixo. */
const SWIPE_SLOP = 10;

/**
 * No celular, o dedo leva o painel uma coluna por vez. A rolagem nativa do painel fica só na vertical
 * (`touch-action: pan-y` no CSS) e o gesto lateral é feito aqui: assim um toque logo depois, enquanto o painel
 * ainda se acomoda, rola a coluna na vertical. Uma rolagem nativa com encaixe guardaria esse toque para si até parar.
 */
function phoneSwipe(node: HTMLElement) {
  const phone = window.matchMedia(MOBILE_QUERY);
  let swipe: { id: number; x: number; y: number; left: number; active: boolean; samples: [number, number][] } | null = null;
  let frame = 0;

  const max = () => node.scrollWidth - node.clientWidth;
  /** Onde cada coluna encosta na margem do painel, como o encaixe do CSS. */
  const stops = () => {
    const box = node.getBoundingClientRect();
    const pad = Number.parseFloat(getComputedStyle(node).scrollPaddingInlineStart) || 0;
    const ends = [...node.children]
      .filter((child): child is HTMLElement => child instanceof HTMLElement && child.offsetWidth > 0 && !child.matches(".board-arrow"))
      .map((child) => Math.max(0, Math.min(max(), node.scrollLeft + child.getBoundingClientRect().left - box.left - pad)));
    return [...new Set(ends.map(Math.round))].sort((a, b) => a - b);
  };
  const nearest = (list: number[], value: number) =>
    list.reduce((best, item, index) => Math.abs(item - value) < Math.abs(list[best] - value) ? index : best, 0);

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const settle = (target: number) => {
    stop();
    const from = node.scrollLeft;
    const duration = motionMs("slow");
    if (!duration || Math.abs(target - from) < 1) {
      node.scrollLeft = target;
      delete node.dataset.swiping;
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      // --ease-out
      const eased = 1 - (1 - progress) ** 3;
      node.scrollLeft = from + (target - from) * eased;
      if (progress < 1) frame = requestAnimationFrame(tick);
      else { frame = 0; delete node.dataset.swiping; }
    };
    frame = requestAnimationFrame(tick);
  };

  const down = (event: PointerEvent) => {
    if (event.pointerType !== "touch" || !event.isPrimary || !phone.matches) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, left: node.scrollLeft, active: false, samples: [] };
  };
  const move = (event: PointerEvent) => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const dx = event.clientX - swipe.x;
    if (!swipe.active) {
      const dy = event.clientY - swipe.y;
      if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return;
      // Na vertical a coluna rola sozinha; durante o arraste de uma tarefa, o painel é dele.
      if (Math.abs(dy) >= Math.abs(dx) || document.querySelector(".drag-overlay")) {
        swipe = null;
        return;
      }
      // Pega o painel onde a acomodação anterior estiver.
      stop();
      swipe = { ...swipe, x: event.clientX, left: node.scrollLeft, active: true };
      node.dataset.swiping = "";
    }
    node.scrollLeft = Math.max(0, Math.min(max(), swipe.left - (event.clientX - swipe.x)));
    swipe.samples = [...swipe.samples.filter(([time]) => event.timeStamp - time < 100), [event.timeStamp, event.clientX]];
  };
  const up = (event: PointerEvent) => {
    const current = swipe;
    if (!current || event.pointerId !== current.id) return;
    swipe = null;
    if (!current.active) return;
    const [first, last] = [current.samples[0], current.samples.at(-1)];
    const velocity = first && last && last[0] > first[0] ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
    // Uma coluna por gesto, como o encaixe fazia: um peteleco leva à seguinte.
    const list = stops();
    if (!list.length) { delete node.dataset.swiping; return; }
    const from = nearest(list, current.left);
    const aim = nearest(list, node.scrollLeft - velocity * 200);
    settle(list[Math.max(from - 1, Math.min(from + 1, aim))]);
  };

  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", up);
  return () => {
    stop();
    node.removeEventListener("pointerdown", down);
    node.removeEventListener("pointermove", move);
    node.removeEventListener("pointerup", up);
    node.removeEventListener("pointercancel", up);
  };
}
