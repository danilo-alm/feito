"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IconChevronLeft, IconChevronRight } from "./icons";
import { useT } from "./language";
import { motionMs } from "./motion";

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
