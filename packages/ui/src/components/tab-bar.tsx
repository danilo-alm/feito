"use client";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link, usePathname, useRouter } from "../navigation";

export type TabItem = { href: string; label: string; icon: ReactNode; active: boolean };

/** Distância, em pixels, que o dedo percorre antes de o toque virar arraste. */
const DRAG_SLOP = 6;

type Gesture = { id: number; startX: number; dragging: boolean };
/** Arraste em curso: `index` é a aba mais próxima do dedo e `x`, o deslocamento do indicador em pixels. */
type Drag = { index: number; x: number };

/**
 * Pílula de abas do celular. O indicador desliza até a aba escolhida e acompanha o arraste pela pílula;
 * soltar sobre outra aba navega até ela. O toque sozinho não move nem deforma nada.
 */
export function TabBar({ label, tabs }: { label: string; tabs: TabItem[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const [pending, setPending] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const routeIndex = tabs.findIndex((tab) => tab.active);
  const index = drag?.index ?? pending ?? routeIndex;

  useEffect(() => setPending(null), [pathname]);

  const tabRects = () => [...(nav.current?.querySelectorAll<HTMLElement>(".tab") ?? [])].map((tab) => tab.getBoundingClientRect());
  const indexAt = (clientX: number) => {
    const rects = tabRects();
    let best = 0;
    rects.forEach((rect, i) => {
      if (Math.abs(clientX - (rect.left + rect.width / 2)) < Math.abs(clientX - (rects[best].left + rects[best].width / 2))) best = i;
    });
    return best;
  };
  const offsetAt = (clientX: number) => {
    const rects = tabRects();
    const first = rects[0], last = rects[rects.length - 1];
    if (!first || !last) return 0;
    return Math.min(Math.max(clientX - first.left - first.width / 2, 0), last.left - first.left);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    swallowClick.current = false;
    gesture.current = { id: event.pointerId, startX: event.clientX, dragging: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.dragging && Math.abs(event.clientX - current.startX) < DRAG_SLOP) return;
    current.dragging = true;
    setDrag({ index: indexAt(event.clientX), x: offsetAt(event.clientX) });
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    setDrag(null);
    if (!current.dragging) return;
    // O arraste decide a aba; o clique que o navegador ainda possa disparar não deve navegar de novo.
    swallowClick.current = true;
    const target = indexAt(event.clientX);
    setPending(target);
    if (!tabs[target].active) router.push(tabs[target].href);
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setDrag(null);
  };
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const indicator = {
    "--tabs": tabs.length,
    "--tab-x": drag ? `${drag.x}px` : `calc(${Math.max(index, 0)} * (100% + 2px))`,
  } as CSSProperties;

  return (
    <nav ref={nav} className="tabbar" aria-label={label}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}>
      <span aria-hidden className={`tab-indicator${index < 0 ? " off" : ""}${drag ? " drag" : ""}`} style={indicator} />
      {tabs.map((tab, i) => (
        <Link key={tab.href} href={tab.href} className={`tab${i === index ? " on" : ""}`} draggable={false}
          aria-current={tab.active ? "page" : undefined} onClick={() => setPending(i)}>
          {tab.icon}{tab.label}
        </Link>
      ))}
    </nav>
  );
}
