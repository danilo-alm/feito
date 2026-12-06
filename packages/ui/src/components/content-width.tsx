"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CONTENT_WIDTH, contentWidth, setAppearance, useAppearance } from "../client/appearance";
import { useT } from "./language";

const SAMPLE = [
  { title: "Revisar a proposta do cliente", meta: "Trabalho" },
  { title: "Comprar café e pão", meta: "Casa" },
  { title: "Responder os e-mails pendentes", meta: "Trabalho" },
  { title: "Agendar a consulta no dentista", meta: "Saúde" },
] as const;
const STEP = 10;
const SNAP = 16;

/** Espaço útil da área principal: a mesma `.content` em que as telas centralizam a `.col`. */
function availableWidth(from: HTMLElement) {
  const content = from.closest<HTMLElement>(".content");
  if (!content) return window.innerWidth;
  const style = getComputedStyle(content);
  return content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}

/**
 * Prévia da coluna principal na proporção da área disponível. As duas bordas andam juntas:
 * arrastar uma move a outra na mesma medida, e a coluna continua centralizada.
 */
export function ContentWidthPreview() {
  const t = useT();
  const appearance = useAppearance();
  const frame = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<number>(CONTENT_WIDTH.default * 1.5);
  const [draft, setDraft] = useState<number | null>(null);
  const saved = contentWidth(appearance);
  const max = Math.max(CONTENT_WIDTH.min, Math.min(CONTENT_WIDTH.max, Math.floor(available)));
  const width = Math.min(max, draft ?? saved);

  useLayoutEffect(() => {
    const element = frame.current!;
    const measure = () => setAvailable(availableWidth(element));
    const observer = new ResizeObserver(measure);
    const content = element.closest(".content");
    observer.observe(content ?? element);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const clamp = (next: number) => Math.max(CONTENT_WIDTH.min, Math.min(max, next));
  const save = (next: number) => {
    // Ocupar todo o espaço desta janela grava o máximo, para continuar cheio numa tela maior.
    const value = next >= max && max === Math.floor(available) ? CONTENT_WIDTH.max : clamp(next);
    if (value !== saved) setAppearance({ contentWidth: value === CONTENT_WIDTH.default ? undefined : value });
  };
  const fromPointer = (clientX: number) => {
    const rect = frame.current!.getBoundingClientRect();
    const half = Math.abs(clientX - (rect.left + rect.width / 2));
    const next = Math.round((half * 2 / rect.width) * available / STEP) * STEP;
    return Math.abs(next - CONTENT_WIDTH.default) <= SNAP ? CONTENT_WIDTH.default : clamp(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft(width);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (draft !== null) setDraft(fromPointer(event.clientX));
  };
  const finish = () => {
    if (draft === null) return;
    save(draft);
    setDraft(null);
  };
  const onKeyDown = (side: "start" | "end") => (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? STEP * 8 : STEP * 2;
    // A borda esquerda cresce para a esquerda; a direita, para a direita. Ambas alargam a coluna.
    const outward = side === "start" ? "ArrowLeft" : "ArrowRight";
    const inward = side === "start" ? "ArrowRight" : "ArrowLeft";
    const next = event.key === outward ? width + step : event.key === inward ? width - step
      : event.key === "Home" ? CONTENT_WIDTH.min : event.key === "End" ? max : undefined;
    if (next === undefined) return;
    event.preventDefault();
    save(clamp(next));
  };

  const handle = (side: "start" | "end") => (
    <div className={`cw-handle ${side}`} role="slider" tabIndex={0}
      aria-label={side === "start" ? t("Borda esquerda do conteúdo") : t("Borda direita do conteúdo")}
      aria-orientation="horizontal" aria-valuemin={CONTENT_WIDTH.min} aria-valuemax={max} aria-valuenow={width}
      aria-valuetext={t("{0} pixels", [String(width)])}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finish} onPointerCancel={finish}
      onLostPointerCapture={finish} onDoubleClick={() => save(CONTENT_WIDTH.default)} onKeyDown={onKeyDown(side)}>
      <span className="cw-grip" aria-hidden="true" />
    </div>
  );

  return (
    <div ref={frame} className={`cw-frame${draft !== null ? " dragging" : ""}`}>
      <div className="cw-page" style={{ width: `${Math.min(100, width / available * 100)}%` }}>
        <div className="cw-sample" aria-hidden="true">
          <span className="cw-title">{t("Hoje")}</span>
          {SAMPLE.map((task) => (
            <span key={task.title} className="cw-task">
              <i className="cw-check" />
              <span className="cw-text">{t(task.title)}</span>
              <span className="cw-meta">{t(task.meta)}</span>
            </span>
          ))}
        </div>
        <span className="cw-size" aria-hidden="true">{width >= Math.floor(available) ? t("Largura total") : `${width} px`}</span>
        {handle("start")}
        {handle("end")}
      </div>
    </div>
  );
}

export function resetContentWidth() {
  setAppearance({ contentWidth: undefined });
}
