import { isDragging } from "@feito/ui/components/app";
import { motionEasing, motionMs } from "@feito/ui/components/motion";
import { canTraverseHistory, subscribeNavigation, takeHistorySwipe, traverseHistory, type HistoryStep } from "./navigation";

declare global {
  interface Window {
    __FEITO_HISTORY_SWIPE__?: true;
  }
}

const directionThreshold = 8;
const swipeDistance = 96;
const previewDistance = 52;
const wheelIdleMs = 180;

type Swipe = { page: HTMLElement; step: HistoryStep; href: string; distance: number; preview?: Animation };

function slide(offset: number): Keyframe {
  // Keep the translated page inside its original bounds, including beside the sidebar.
  return {
    transform: `translateX(${offset}px)`,
    clipPath: `inset(0 ${Math.max(0, offset)}px 0 ${Math.max(0, -offset)}px)`,
  };
}

export function historySwipeEntrance() {
  const step = takeHistorySwipe();
  if (step) return [slide(step * previewDistance), slide(0)];
}

function hasHorizontalScroll(target: Element) {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

function startSwipe(event: WheelEvent, deltaX: number, deltaY: number): Swipe | undefined {
  if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.5 || event.buttons || isDragging()) return;
  const { target } = event;
  if (!(target instanceof Element) || target.closest("input, textarea, select, [contenteditable], [role=menu]")) return;
  if (document.querySelector(".dialog-wrap:not([data-state=exiting])") || hasHorizontalScroll(target)) return;
  const page = document.querySelector<HTMLElement>(".app > main#conteudo");
  const step = deltaX < 0 ? -1 : 1;
  if (!page || !canTraverseHistory(step)) return;
  return { page, step, href: location.href, distance: 0 };
}

/** The scroll updates move the page, while the browser store owns the history traversal. */
export function listenForHistorySwipe() {
  if (!window.__FEITO_HISTORY_SWIPE__) return;
  // null holds off a vertical scroll or the momentum after a completed swipe until the sequence ends.
  let swipe: Swipe | null | undefined;
  let timer: number | undefined;
  let initialX = 0;
  let initialY = 0;

  const finish = (settle: boolean) => {
    clearTimeout(timer);
    if (swipe?.preview) {
      swipe.preview.cancel();
      const duration = motionMs("base");
      if (settle && duration && swipe.href === location.href && swipe.distance < swipeDistance) {
        const offset = -swipe.step * previewDistance * swipe.distance / swipeDistance;
        swipe.page.animate([slide(offset), slide(0)], { duration, easing: motionEasing("out") });
      }
    }
    swipe = undefined;
    initialX = 0;
    initialY = 0;
  };

  const onWheel = (event: WheelEvent) => {
    if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => finish(true), wheelIdleMs);
    let deltaX = event.deltaX;
    if (swipe === undefined) {
      initialX += deltaX;
      initialY += event.deltaY;
      if (Math.max(Math.abs(initialX), Math.abs(initialY)) < directionThreshold) return;
      swipe = event.defaultPrevented ? null : startSwipe(event, initialX, initialY) ?? null;
      deltaX = initialX;
    }
    if (!swipe || event.defaultPrevented || swipe.href !== location.href) return;
    event.preventDefault();
    if (swipe.distance >= swipeDistance) return;
    swipe.distance = Math.max(0, swipe.distance + deltaX * swipe.step);
    if (swipe.distance >= swipeDistance) {
      traverseHistory(swipe.step, true);
      return;
    }
    if (!swipe.preview && motionMs("base")) {
      swipe.preview = swipe.page.animate([slide(0), slide(-swipe.step * previewDistance)], { duration: swipeDistance, fill: "both" });
      swipe.preview.pause();
    }
    if (swipe.preview) swipe.preview.currentTime = swipe.distance;
  };

  const unsubscribe = subscribeNavigation(() => {
    if (!swipe) return;
    swipe.preview?.cancel();
    swipe = null;
  });
  const onBlur = () => finish(false);
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("blur", onBlur);
  return () => {
    finish(false);
    unsubscribe();
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("blur", onBlur);
  };
}
