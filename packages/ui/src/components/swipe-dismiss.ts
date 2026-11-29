"use client";
import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { motionEasing, motionMs } from "./motion";

/** Distância, em pixels, que o dedo percorre antes de o toque virar arraste. */
const SLOP = 6;
/** Soltar além desta distância para baixo descarta, mesmo devagar. */
const DISTANCE = 28;
/** Velocidade (px/ms) a partir da qual um peteleco decide o destino, qualquer que seja a distância. */
const FLICK = 0.4;
/** Janela, em ms, usada para medir a velocidade do dedo ao soltar. */
const SPEED_WINDOW = 100;

type Sample = { y: number; t: number };

/**
 * Descarta um elemento preso ao pé da tela arrastando-o para baixo. Ele acompanha o dedo (com resistência
 * para cima); ao soltar, é jogado para fora da tela no embalo do gesto ou volta ao lugar.
 * `onHold` e `onRelease` suspendem a saída automática enquanto o dedo está sobre ele; `onDismiss` recebe a
 * duração do arremesso, para o elemento só ser removido depois dele. Usa a propriedade `translate`, que se
 * soma às animações de `transform` (entrada e deslizes do `useFlip`).
 */
export function useSwipeDown({ enabled, onHold, onRelease, onDismiss }: {
  enabled: boolean; onHold: () => void; onRelease: () => void; onDismiss: (duration: number) => void;
}) {
  const stop = useRef<(() => void) | null>(null);
  const swallowClick = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    swallowClick.current = false;
    if (!enabled || stop.current || !event.isPrimary || event.button !== 0) return;
    const node = event.currentTarget;
    const id = event.pointerId;
    const startY = event.clientY;
    let samples: Sample[] = [{ y: startY, t: event.timeStamp }];
    let offset = 0;
    let dragging = false;
    for (const animation of node.getAnimations()) if (animation.id === "swipe-back") animation.cancel();
    onHold();

    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== id) return;
      const dy = e.clientY - startY;
      if (!dragging && Math.abs(dy) < SLOP) return;
      dragging = true;
      offset = dy > 0 ? dy : dy * 0.15;
      node.style.translate = `0 ${offset}px`;
      samples = [...samples.filter((sample) => e.timeStamp - sample.t <= SPEED_WINDOW), { y: e.clientY, t: e.timeStamp }];
    };
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== id) return;
      stop.current?.();
      if (!dragging) return onRelease();
      // O arraste decide o destino; o clique que o navegador ainda dispare não deve acionar o botão.
      swallowClick.current = true;
      const from = samples.find((sample) => e.timeStamp - sample.t <= SPEED_WINDOW);
      const speed = from ? (e.clientY - from.y) / Math.max(e.timeStamp - from.t, 16) : 0;
      const dy = e.clientY - startY;
      const thrown = e.type === "pointerup" && dy > 0 && (speed > FLICK || (dy > DISTANCE && speed > -FLICK));
      if (thrown) {
        const target = offset + window.innerHeight - node.getBoundingClientRect().top + 24;
        const slow = motionMs("slow");
        // Quanto mais rápido o gesto, mais curto o arremesso.
        const duration = slow && Math.max(motionMs("fast"), Math.min(slow, (3 * (target - offset)) / Math.max(speed, 0.01)));
        node.dataset.swiped = "";
        node.animate(
          [{ translate: `0 ${offset}px`, opacity: 1 }, { translate: `0 ${target}px`, opacity: 0.6 }],
          { duration, easing: motionEasing("out"), fill: "forwards" },
        );
        onDismiss(duration);
        return;
      }
      node.style.removeProperty("translate");
      const duration = motionMs("base");
      if (duration) {
        node.animate([{ translate: `0 ${offset}px` }, { translate: "0 0" }], { id: "swipe-back", duration, easing: motionEasing("out") });
      }
      onRelease();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stop.current = () => {
      stop.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  };
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    // `detail` 0 é ativação por teclado, que nunca vem de um arraste.
    if (!swallowClick.current || event.detail === 0) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return { onPointerDown, onClickCapture };
}
