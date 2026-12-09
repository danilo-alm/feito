"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";

/** Escala relativa à foto inteira na tela; x e y deslocam o centro, em pixels de CSS. */
export type ZoomView = { scale: number; x: number; y: number };
/** Área da foto e tamanho original da imagem. */
export type ZoomBox = { width: number; height: number; naturalWidth: number; naturalHeight: number };
type Point = { x: number; y: number };

export const FIT_VIEW: ZoomView = { scale: 1, x: 0, y: 0 };
const STEP = 1.5;
const MIN_MAX_SCALE = 4;
const KEY_PAN = 80;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Tamanho da foto inteira dentro da área, como `object-fit: contain`. */
export function fitSize({ width, height, naturalWidth, naturalHeight }: ZoomBox) {
  const fitWidth = Math.min(width, height * naturalWidth / naturalHeight);
  return { width: fitWidth, height: fitWidth * naturalHeight / naturalWidth };
}

/** Escala em que um pixel da imagem ocupa um pixel de CSS. */
export const actualScale = (box: ZoomBox) => box.naturalWidth / fitSize(box).width;

/** Permite pelo menos 4x e o dobro do tamanho real em fotos grandes. */
export const maxScale = (box: ZoomBox) => Math.max(MIN_MAX_SCALE, actualScale(box) * 2);

/** Mantém a escala nos limites e a foto cobrindo a área no eixo em que passa dela. */
export function clampView(view: ZoomView, box: ZoomBox): ZoomView {
  const scale = clamp(view.scale, 1, maxScale(box));
  const fit = fitSize(box);
  const limitX = Math.max(0, (fit.width * scale - box.width) / 2);
  const limitY = Math.max(0, (fit.height * scale - box.height) / 2);
  return { scale, x: clamp(view.x, -limitX, limitX) || 0, y: clamp(view.y, -limitY, limitY) || 0 };
}

/** Muda a escala mantendo parado o ponto sob o cursor, medido a partir do centro da área. */
export function zoomAround(view: ZoomView, scale: number, point: Point, box: ZoomBox): ZoomView {
  const next = clamp(scale, 1, maxScale(box));
  const ratio = next / view.scale;
  return clampView({ scale: next, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio }, box);
}

/** Próximo passo dos botões; perto da foto inteira, volta a ela. */
export const stepScale = (scale: number, direction: 1 | -1) => {
  const next = direction > 0 ? scale * STEP : scale / STEP;
  return next < 1.05 ? 1 : next;
};

/** Pinça no trackpad e ⌘ ou Ctrl com a roda. Trackpads mandam passos pequenos; a roda, de 100 em 100. */
export const wheelFactor = (deltaY: number, deltaMode: number) =>
  Math.exp(-clamp(deltaY * (deltaMode === 1 ? 16 : 1), -50, 50) * 0.01);

type Gesture =
  | { kind: "pan"; start: Point; origin: ZoomView }
  | { kind: "pinch"; distance: number; middle: Point; origin: ZoomView };

/** WebKit, como o app para Mac, manda a pinça do trackpad como gesto, não como roda. */
type WebKitGesture = Event & { scale: number; clientX: number; clientY: number };

export function usePhotoZoom(canvas: RefObject<HTMLDivElement | null>, image: RefObject<HTMLImageElement | null>, resetKey: string) {
  const [state, setState] = useState({ view: FIT_VIEW, animate: false });
  const [box, setBox] = useState<ZoomBox | null>(null);
  const [dragging, setDragging] = useState(false);
  const view = useRef(FIT_VIEW);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);

  const measure = (): ZoomBox | null => {
    const area = canvas.current;
    const img = image.current;
    if (!area || !img?.naturalWidth || !img.naturalHeight) return null;
    return { width: area.clientWidth, height: area.clientHeight, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight };
  };
  const apply = (next: ZoomView, animate: boolean) => {
    view.current = next;
    setState({ view: next, animate });
  };
  const fromCenter = (clientX: number, clientY: number): Point => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
  };
  const zoomTo = (scale: number, point: Point = { x: 0, y: 0 }, animate = true) => {
    const current = measure();
    if (current) apply(zoomAround(view.current, scale, point, current), animate);
  };
  const panBy = (dx: number, dy: number, animate = false) => {
    const current = measure();
    if (current) apply(clampView({ ...view.current, x: view.current.x + dx, y: view.current.y + dy }, current), animate);
  };

  useEffect(() => {
    view.current = FIT_VIEW;
    setState({ view: FIT_VIEW, animate: false });
    setBox(null);
    pointers.current.clear();
    gesture.current = null;
    setDragging(false);
  }, [resetKey]);

  // A janela mudou de tamanho: a foto continua dentro dos limites novos.
  useEffect(() => {
    const area = canvas.current;
    if (!area) return;
    const observer = new ResizeObserver(() => {
      const current = measure();
      if (!current) return;
      setBox(current);
      apply(clampView(view.current, current), false);
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [canvas]);

  // Precisa de ouvintes nativos e não passivos para impedir o zoom da página.
  useEffect(() => {
    const area = canvas.current;
    if (!area) return;
    let gestureStart = 1;
    const onWheel = (event: WheelEvent) => {
      if (!measure()) return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomTo(view.current.scale * wheelFactor(event.deltaY, event.deltaMode), fromCenter(event.clientX, event.clientY), false);
      } else if (view.current.scale > 1) {
        event.preventDefault();
        const line = event.deltaMode === 1 ? 16 : 1;
        panBy(-event.deltaX * line, -event.deltaY * line);
      }
    };
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureStart = view.current.scale;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as WebKitGesture;
      zoomTo(gestureStart * scale, fromCenter(clientX, clientY), false);
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    area.addEventListener("gesturestart", onGestureStart);
    area.addEventListener("gesturechange", onGestureChange);
    return () => {
      area.removeEventListener("wheel", onWheel);
      area.removeEventListener("gesturestart", onGestureStart);
      area.removeEventListener("gesturechange", onGestureChange);
    };
  }, [canvas]);

  const startGesture = () => {
    const points = [...pointers.current.values()];
    if (points.length >= 2) {
      const [a, b] = points;
      gesture.current = { kind: "pinch", distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, origin: view.current };
    } else if (points.length === 1 && view.current.scale > 1) {
      gesture.current = { kind: "pan", start: points[0], origin: view.current };
    } else {
      gesture.current = null;
    }
    setDragging(gesture.current !== null);
  };
  const endPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    startGesture();
  };

  const current = box ?? null;
  const percent = current ? Math.round(state.view.scale / actualScale(current) * 100) : 100;
  const zoomed = state.view.scale > 1;
  return {
    view: state.view,
    animate: state.animate,
    dragging,
    zoomed,
    ready: !!current,
    percent,
    canZoomIn: !!current && state.view.scale < maxScale(current) - 0.001,
    onImageLoad: () => setBox(measure()),
    zoomIn: () => zoomTo(stepScale(view.current.scale, 1)),
    zoomOut: () => zoomTo(stepScale(view.current.scale, -1)),
    fit: () => apply(FIT_VIEW, true),
    actualSize: () => {
      const measured = measure();
      if (measured) zoomTo(actualScale(measured));
    },
    canvasProps: {
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        // Sem zoom, o mouse não move a foto: o arraste fica com o navegador, que leva a foto para outro app.
        if (event.pointerType === "mouse" && view.current.scale <= 1) return;
        if (!measure()) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, fromCenter(event.clientX, event.clientY));
        startGesture();
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
        if (!pointers.current.has(event.pointerId)) return;
        pointers.current.set(event.pointerId, fromCenter(event.clientX, event.clientY));
        const active = gesture.current;
        const measured = measure();
        if (!active || !measured) return;
        if (active.kind === "pan") {
          const point = pointers.current.values().next().value!;
          apply(clampView({ ...active.origin, x: active.origin.x + point.x - active.start.x, y: active.origin.y + point.y - active.start.y }, measured), false);
          return;
        }
        const [a, b] = [...pointers.current.values()];
        if (!b) return;
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scaled = zoomAround(active.origin, active.origin.scale * Math.hypot(a.x - b.x, a.y - b.y) / active.distance, active.middle, measured);
        apply(clampView({ ...scaled, x: scaled.x + middle.x - active.middle.x, y: scaled.y + middle.y - active.middle.y }, measured), false);
      },
      onPointerUp: endPointer,
      onPointerCancel: endPointer,
      onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
        const measured = measure();
        if (!measured) return;
        if (view.current.scale > 1) apply(FIT_VIEW, true);
        else zoomTo(clamp(actualScale(measured), 2, MIN_MAX_SCALE), fromCenter(event.clientX, event.clientY));
      },
    },
    /** +, - e 0 controlam o zoom; com a foto ampliada, as setas movem a foto em vez de trocar de foto. */
    onKeyDown: (event: KeyboardEvent) => {
      if (event.altKey || event.shiftKey && !["+", "_"].includes(event.key) || !measure()) return;
      const command = event.metaKey || event.ctrlKey;
      const action = { "+": "in", "=": "in", "-": "out", "_": "out", "0": "fit" }[event.key];
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        if (action === "in") zoomTo(stepScale(view.current.scale, 1));
        else if (action === "out") zoomTo(stepScale(view.current.scale, -1));
        else apply(FIT_VIEW, true);
        return;
      }
      if (command || view.current.scale <= 1) return;
      const pan = { ArrowLeft: [KEY_PAN, 0], ArrowRight: [-KEY_PAN, 0], ArrowUp: [0, KEY_PAN], ArrowDown: [0, -KEY_PAN] }[event.key];
      if (!pan) return;
      event.preventDefault();
      event.stopPropagation();
      panBy(pan[0], pan[1], true);
    },
  };
}
