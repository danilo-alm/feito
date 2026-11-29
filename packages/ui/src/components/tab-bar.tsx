"use client";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link, usePathname, useRouter } from "../navigation";

export type TabItem = { href: string; label: string; icon: ReactNode; active: boolean };

/** Distância, em pixels, que o dedo percorre antes de o toque virar arraste da bolha. */
const DRAG_SLOP = 6;

type Gesture = { id: number; startX: number; lastX: number; lastT: number; dragging: boolean };
/** Bolha sob o dedo: `x` é o deslocamento em pixels durante o arraste; `stretch` alonga a bolha conforme a velocidade. */
type Press = { index: number; x: number | null; stretch: number };

/**
 * Pílula de abas do celular. A bolha da aba escolhida desliza com mola até a nova aba, cresce sob o dedo
 * e acompanha o arraste pela pílula; soltar sobre outra aba navega até ela.
 */
export function TabBar({ label, tabs }: { label: string; tabs: TabItem[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const [pending, setPending] = useState<number | null>(null);
  const [press, setPress] = useState<Press | null>(null);
  const routeIndex = tabs.findIndex((tab) => tab.active);
  const index = press?.index ?? pending ?? routeIndex;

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
    gesture.current = { id: event.pointerId, startX: event.clientX, lastX: event.clientX, lastT: event.timeStamp, dragging: false };
    setPress({ index: indexAt(event.clientX), x: null, stretch: 1 });
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.dragging && Math.abs(event.clientX - current.startX) < DRAG_SLOP) return;
    current.dragging = true;
    const speed = Math.abs(event.clientX - current.lastX) / Math.max(event.timeStamp - current.lastT, 8);
    current.lastX = event.clientX;
    current.lastT = event.timeStamp;
    setPress({ index: indexAt(event.clientX), x: offsetAt(event.clientX), stretch: 1 + Math.min(speed * 0.12, 0.2) });
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    setPress(null);
    if (!current.dragging) return;
    // O arraste decide a aba; o clique que o navegador ainda possa disparar não deve navegar de novo.
    swallowClick.current = true;
    const target = indexAt(event.clientX);
    setPending(target);
    if (!tabs[target].active) router.push(tabs[target].href);
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setPress(null);
  };
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const bubble = {
    "--tabs": tabs.length,
    "--tab-x": press?.x != null ? `${press.x}px` : `calc(${Math.max(index, 0)} * (100% + 2px))`,
    "--tab-stretch": press?.stretch ?? 1,
  } as CSSProperties;

  return (
    <nav ref={nav} className={`tabbar${press ? " pressing" : ""}`} aria-label={label}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}>
      <span aria-hidden className={`tab-bubble${index < 0 ? " off" : ""}${press?.x != null ? " drag" : ""}`} style={bubble} />
      {tabs.map((tab, i) => (
        <Link key={tab.href} href={tab.href} className={`tab${i === index ? " on" : ""}`} draggable={false}
          aria-current={tab.active ? "page" : undefined} onClick={() => setPending(i)}>
          {tab.icon}{tab.label}
        </Link>
      ))}
    </nav>
  );
}
