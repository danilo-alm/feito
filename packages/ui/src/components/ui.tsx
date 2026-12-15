"use client";
import { ListSkeleton } from "./skeleton";
import { useT } from "./language";

import {
  createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ComponentPropsWithoutRef, type CSSProperties, type MouseEventHandler, type ReactNode, type RefObject, type TouchEventHandler,
} from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "../client/api";
import { moveFocus } from "../client/focus-modality";
import { IconCheck, IconX } from "./icons";
import { exitingProps, motionMs, useFlip, usePresence, useSticky } from "./motion";
import { useSwipeDown } from "./swipe-dismiss";
import { menuKeyLabel, menuKeyOf, menuKeyShortcuts, type MenuKey } from "../client/menu-keys";

export function SegmentedControl({ count, activeIndex, className = "", children, ...props }:
  Omit<ComponentPropsWithoutRef<"div">, "style"> & { count: number; activeIndex: number }) {
  const style = { "--seg-count": count, "--seg-index": Math.max(0, activeIndex) } as CSSProperties;
  return (
    <div {...props} className={`seg ${className}`} style={style}>
      <span className="seg-indicator" aria-hidden="true" hidden={activeIndex < 0} />
      {children}
    </div>
  );
}

// ---------- Mídia ----------

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Layout de celular: tela estreita (menos de 600 px, como o iPad em tela dividida) ou celular deitado.
 * Tablets e o resto usam o layout com menu lateral. */
export const MOBILE_QUERY = "(max-width: 599px), (pointer: coarse) and (max-height: 499px)";
export const useIsMobile = () => useMediaQuery(MOBILE_QUERY);
export const useIsPhone = useIsMobile;
/** Ponteiro principal por toque (celulares e tablets): focar um campo abre o teclado na tela. */
export const useIsTouch = () => useMediaQuery("(pointer: coarse)");

// ---------- Foco ----------

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, initial?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = initial?.current ?? node?.querySelector<HTMLElement>("[data-autofocus]") ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    moveFocus(first);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((item) => item.offsetParent !== null && !item.closest("[inert]"));
      if (!items.length) return;
      const [head, tail] = [items[0], items[items.length - 1]];
      // O próprio diálogo recebe o foco quando o Esc sai de um campo: Shift+Tab não pode escapar dele.
      if (event.shiftKey && (document.activeElement === head || document.activeElement === node)) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault();
        head.focus();
      }
    };
    node?.addEventListener("keydown", onKey);
    return () => {
      node?.removeEventListener("keydown", onKey);
      if (previous?.isConnected && previous !== document.body) moveFocus(previous);
      // O nó continua montado durante a saída: o foco não pode ficar preso nele.
      else if (node?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    };
  }, [active, ref, initial]);
}

// ---------- Diálogo (folha no celular) ----------

const dialogStack: object[] = [];

export function Dialog({
  open, onClose, title, closeLabel, children, className, footer, wide, labelledBy, initialFocus, hideHeader, width, expandable, panelRef, onKeyDown, onPaste,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
  wide?: boolean;
  labelledBy?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  hideHeader?: boolean;
  width?: number;
  panelRef?: RefObject<HTMLDivElement | null>;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onPaste?: (event: ClipboardEvent) => void;
  /** No celular, abre a folha pela metade; arrastar a alça ou rolar o conteúdo para cima ocupa a tela. */
  expandable?: boolean;
}) {
  const t = useT();
  const internalRef = useRef<HTMLDivElement>(null);
  const ref = panelRef ?? internalRef;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const paste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target;
    if (target === document.body || (target instanceof Node && ref.current?.contains(target))) onPaste?.(event);
  });
  const mobile = useIsMobile();
  // Presença: o diálogo fica montado durante a saída (veja docs/04-motion-and-interaction.md).
  const { mounted, state } = usePresence(open, mobile ? { enter: "slow", exit: "base" } : { enter: "base", exit: "fast" });
  const view = useSticky({ title, children, className, footer, wide, labelledBy, hideHeader, width, expandable }, open);
  useFocusTrap(ref, open, initialFocus);
  const sheet = useExpandableSheet(ref, open && mobile && !!view.expandable, onClose);
  const sheetLayout = useSticky({ active: sheet.active, expanded: sheet.expanded }, open);
  useEffect(() => {
    if (!open) return;
    const token = {};
    dialogStack.push(token);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dialogStack[dialogStack.length - 1] === token) {
        event.stopPropagation();
        closeRef.current();
      }
    };
    // Sem um campo focado, o evento de colar chega ao body.
    const onClipboard = (event: ClipboardEvent) => {
      if (dialogStack.at(-1) === token) paste(event);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("paste", onClipboard);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("paste", onClipboard);
      dialogStack.splice(dialogStack.indexOf(token), 1);
    };
  }, [open]);
  if (!mounted) return null;
  return createPortal(
    <div className="dialog-wrap" data-state={state} {...exitingProps(state)}>
      <div className="scrim" onClick={open ? onClose : undefined} />
      <div
        ref={ref}
        className={`pop dialog${view.wide ? " wide" : ""}${sheetLayout.active ? ` sheet-x${sheetLayout.expanded ? " full" : ""}` : ""}${view.className ? ` ${view.className}` : ""}`}
        style={view.width ? { width: `min(${view.width}px, 100%)` } : undefined}
        onScroll={sheet.onScroll}
        onKeyDown={onKeyDown}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={view.labelledBy ? undefined : view.title}
        aria-labelledby={view.labelledBy}
      >
        {sheetLayout.active && (
          <button type="button" className="sheet-grab" {...sheet.grabProps}
            aria-label={sheetLayout.expanded ? t("Reduzir painel") : t("Expandir painel")} aria-expanded={sheetLayout.expanded} />
        )}
        {!view.hideHeader && (
          <div className="dialog-h">
            <h2>{view.title}</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel ?? t("Fechar (Esc)")}><IconX /></button>
          </div>
        )}
        {view.children}
        {view.footer && <div className="dialog-f">{view.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Folha expansível (celular) ----------

const SHEET_SNAP = 48;
const SHEET_FLICK_DISTANCE = 16;
const SHEET_FLICK_SPEED = 0.4; // px/ms

function shouldDismissSheet(distance: number, elapsed: number) {
  return distance > SHEET_SNAP || (distance >= SHEET_FLICK_DISTANCE && distance / Math.max(elapsed, 16) >= SHEET_FLICK_SPEED);
}

/**
 * Folha inferior em dois tamanhos: abre pela metade e ocupa a tela ao arrastar a alça para cima ou rolar o conteúdo.
 * Arrastar a alça para baixo ou puxar o conteúdo para baixo a partir do topo fecha a folha.
 * Tocar na alça alterna os tamanhos (teclado também).
 */
export function useExpandableSheet(ref: RefObject<HTMLDivElement | null>, active: boolean, onClose: () => void) {
  const [expanded, setExpanded] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setExpanded(false);
  }
  const drag = useRef<{ id: number; y: number; time: number; height: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  // Volta ao topo antes de reduzir: com o conteúdo rolado, o próximo evento de rolagem ocuparia a tela de novo.
  const collapse = () => {
    if (ref.current) ref.current.scrollTop = 0;
    setExpanded(false);
  };
  const pulledDown = useEffectEvent(onClose);
  useEffect(() => {
    const node = ref.current;
    if (node && active) return watchPullDown(node, () => pulledDown());
  }, [ref, active]);
  const grabProps = {
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      const node = ref.current;
      if (!node || event.button !== 0) return;
      dragged.current = false;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ponteiro já liberado */ }
      drag.current = { id: event.pointerId, y: event.clientY, time: event.timeStamp, height: node.offsetHeight, moved: false };
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      const node = ref.current;
      const current = drag.current;
      if (!node || !current || current.id !== event.pointerId) return;
      const dy = event.clientY - current.y;
      if (!current.moved && Math.abs(dy) < 6) return;
      current.moved = true;
      node.classList.add("dragging");
      if (dy < 0) {
        node.style.removeProperty("transform");
        node.style.minHeight = `${current.height - dy}px`;
      } else {
        node.style.removeProperty("min-height");
        node.style.transform = `translateY(${dy}px)`;
      }
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => {
      const node = ref.current;
      const current = drag.current;
      if (!node || !current || current.id !== event.pointerId) return;
      drag.current = null;
      const dy = event.clientY - current.y;
      resetSheet(node);
      if (!current.moved) return;
      // O clique que segue um arraste não deve alternar o tamanho de novo.
      dragged.current = true;
      if (dy < -SHEET_SNAP) setExpanded(true);
      else if (shouldDismissSheet(dy, event.timeStamp - current.time)) onClose();
    },
    onPointerCancel: () => {
      if (ref.current) resetSheet(ref.current);
      drag.current = null;
    },
    onClick: () => {
      if (dragged.current) dragged.current = false;
      else if (expanded) collapse();
      else setExpanded(true);
    },
  };
  const onScroll = active && !expanded
    ? (event: React.UIEvent<HTMLDivElement>) => { if (event.currentTarget.scrollTop > 8) setExpanded(true); }
    : undefined;
  return { active, expanded: active && expanded, expand: () => setExpanded(true), grabProps, onScroll };
}

function resetSheet(node: HTMLElement) {
  node.classList.remove("dragging");
  node.style.removeProperty("transform");
  node.style.removeProperty("min-height");
}

/** Há algo rolado entre o ponto tocado e a folha? Então puxar para baixo é rolagem, não gesto da folha. */
function scrolledWithin(target: Element, sheet: Element) {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.scrollTop > 0) return true;
    if (node === sheet) break;
  }
  return false;
}

/**
 * Puxar o conteúdo da folha para baixo, com a rolagem no topo. Usa eventos de toque porque o navegador
 * cancela os eventos de ponteiro quando assume a rolagem; a alça tem o próprio arraste.
 */
function watchPullDown(sheet: HTMLElement, onPull: () => void) {
  let start: { id: number; x: number; y: number; time: number; pulling: boolean } | null = null;
  const cancel = () => {
    if (start?.pulling) resetSheet(sheet);
    start = null;
  };
  const onStart = (event: TouchEvent) => {
    cancel();
    const target = event.target;
    if (event.touches.length !== 1 || !(target instanceof Element) || target.closest(".sheet-grab")) return;
    // Num campo em edição, o gesto pertence ao cursor e à seleção de texto.
    if (target === document.activeElement && target.matches("input,textarea,[contenteditable=true]")) return;
    if (scrolledWithin(target, sheet)) return;
    const { identifier: id, clientX: x, clientY: y } = event.touches[0];
    start = { id, x, y, time: event.timeStamp, pulling: false };
  };
  const onMove = (event: TouchEvent) => {
    const touch = start && Array.from(event.touches).find((item) => item.identifier === start?.id);
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (!start.pulling) {
      if (!dx && !dy) return;
      // Só o primeiro movimento decide: depois que a rolagem nativa começa, não dá mais para impedi-la.
      if (dy <= Math.abs(dx) || !event.cancelable) { start = null; return; }
      start.pulling = true;
    }
    if (event.cancelable) event.preventDefault();
    if (dy < 6) return;
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const onEnd = (event: TouchEvent) => {
    const touch = start && Array.from(event.changedTouches).find((item) => item.identifier === start?.id);
    if (!start || !touch) return;
    const pulled = start.pulling && shouldDismissSheet(touch.clientY - start.y, event.timeStamp - start.time);
    cancel();
    if (pulled) onPull();
  };
  sheet.addEventListener("touchstart", onStart, { passive: true });
  sheet.addEventListener("touchmove", onMove, { passive: false });
  sheet.addEventListener("touchend", onEnd);
  sheet.addEventListener("touchcancel", cancel);
  return () => {
    cancel();
    sheet.removeEventListener("touchstart", onStart);
    sheet.removeEventListener("touchmove", onMove);
    sheet.removeEventListener("touchend", onEnd);
    sheet.removeEventListener("touchcancel", cancel);
  };
}

// ---------- Popover ancorado ----------

// Popovers abertos, do mais antigo ao mais novo. Um popover aberto a partir de outro (ex.: o calendário
// sobre o menu da tarefa) fica no topo: clicar nele não fecha o de baixo, e Esc/setas só valem para o topo.
const popoverStack: HTMLElement[] = [];

function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const release = () => setTimeout(() => document.removeEventListener("click", swallow, true));
  document.addEventListener("click", swallow, true);
  document.addEventListener("pointerup", release, { capture: true, once: true });
  document.addEventListener("pointercancel", release, { capture: true, once: true });
}

type MenuPoint = { x: number; y: number };

const PopoverSheet = createContext<{ close: () => void; label: string; panel: RefObject<HTMLDivElement | null> } | null>(null);

export function usePopoverSheet() {
  return useContext(PopoverSheet);
}

/** Dentro de um Popover aberto como folha, devolve a função que a fecha; fora dela, `null`. */
export function useSheet() {
  return usePopoverSheet()?.close ?? null;
}

export function Popover({
  anchor, point, open, onClose, children, align = "start", side = "below", width, label, role = "dialog", sheet = false, id, clickThrough = false,
}: {
  anchor: HTMLElement | null;
  point?: MenuPoint;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  /** "beside" abre à direita ou à esquerda da âncora, subindo o necessário para caber inteiro; sem espaço lateral, abre abaixo. */
  side?: "below" | "beside";
  width?: number;
  label: string;
  role?: "dialog" | "menu" | "listbox";
  /** Na largura de celular, abre como folha presa à base da tela, com título e fundo escurecido. */
  sheet?: boolean;
  id?: string;
  /** Um clique fora fecha e ainda aciona o que foi clicado, como nas sugestões de um campo. */
  clickThrough?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const asSheet = sheet && mobile;
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: "hidden" });
  // Presença: o popover fica montado durante a saída (veja docs/04-motion-and-interaction.md).
  const { mounted, state } = usePresence(open, { enter: "base", exit: "fast" });
  const content = useSticky(children, open);
  const close = useEffectEvent(onClose);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!open || !anchor || !node) return;
    if (asSheet) {
      // O teclado na tela encolhe só a área visível: a folha sobe junto e cabe no que sobra acima dele.
      const lift = () => {
        const view = window.visualViewport;
        const visible = view && view.scale <= 1.01 ? view : null;
        const covered = visible ? Math.max(0, Math.round(window.innerHeight - visible.offsetTop - visible.height)) : 0;
        node.style.bottom = covered ? `${covered}px` : "";
        if (covered) node.style.setProperty("--pop-max", `${Math.floor(visible!.height - 16)}px`);
        else node.style.removeProperty("--pop-max");
      };
      lift();
      node.style.visibility = "";
      setStyle({});
      const view = window.visualViewport;
      view?.addEventListener("resize", lift);
      view?.addEventListener("scroll", lift);
      return () => {
        view?.removeEventListener("resize", lift);
        view?.removeEventListener("scroll", lift);
      };
    }
    const place = () => {
      // A largura precisa estar no DOM antes de medir; senão a 1ª abertura mede o popover largo demais.
      if (width) node.style.width = `${width}px`;
      // Mede na altura natural; --pop-max limita o conteúdo quando nenhum dos lados comporta tudo.
      node.style.removeProperty("--pop-max");
      const rect = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y } : anchor.getBoundingClientRect();
      // As dimensões do layout não incluem a escala da animação de entrada.
      const { offsetWidth: boxWidth, offsetHeight: boxHeight } = node;
      const margin = 8;
      const gap = 6;
      // O teclado na tela encolhe só a área visível (visualViewport); a janela continua com a altura inteira.
      // Com zoom de pinça a área visível é um recorte da página, e o popover segue a janela.
      const view = window.visualViewport;
      const visible = view && view.scale <= 1.01 ? view : null;
      const minTop = (visible?.offsetTop ?? 0) + margin;
      const maxBottom = (visible ? visible.offsetTop + visible.height : window.innerHeight) - margin;
      if (side === "beside" && !point) {
        // Ao lado: começa na altura da âncora e sobe o necessário para caber, sem cobrir a âncora.
        const right = rect.right + gap;
        const leftSide = rect.left - gap - boxWidth;
        const fitsRight = right + boxWidth <= window.innerWidth - margin;
        if (fitsRight || leftSide >= margin) {
          const room = maxBottom - minTop;
          const height = Math.min(boxHeight, room);
          const top = Math.max(minTop, Math.min(rect.top, maxBottom - height));
          const left = fitsRight ? right : leftSide;
          node.style.setProperty("--pop-max", `${Math.floor(boxHeight > room ? room : maxBottom - top)}px`);
          Object.assign(node.style, { top: `${top}px`, left: `${left}px`, visibility: "" });
          setStyle({ top, left, width, transformOrigin: `${fitsRight ? "left" : "right"} top` });
          return;
        }
      }
      let left = align === "end" ? rect.right - boxWidth : rect.left;
      left = Math.max(margin, Math.min(left, window.innerWidth - boxWidth - margin));
      // Abre abaixo da âncora; senão acima; senão no lado com mais espaço, sem cobrir a âncora.
      // A âncora pode estar atrás do teclado: cada lado conta apenas o trecho visível.
      const below = maxBottom - Math.max(minTop, rect.bottom + gap);
      const over = Math.min(maxBottom, rect.top - gap) - minTop;
      const above = boxHeight > below && (boxHeight <= over || over > below);
      const room = above ? over : below;
      const height = Math.min(boxHeight, room);
      const top = Math.max(minTop, Math.min(above ? rect.top - gap - height : rect.bottom + gap, maxBottom - height));
      // Também limita o que crescer depois de posicionado (ex.: etiqueta recém-criada), para não passar da área visível.
      node.style.setProperty("--pop-max", `${Math.floor(boxHeight > room ? room : maxBottom - top)}px`);
      // A escala parte do lado da âncora, inclusive quando o popover vira para cima.
      const placed = { top, left, width, transformOrigin: `${align === "end" ? "right" : "left"} ${above ? "bottom" : "top"}` };
      // Aplica já no DOM: o foco inicial (efeito seguinte) falha num nó ainda com visibility:hidden.
      Object.assign(node.style, { top: `${top}px`, left: `${left}px`, visibility: "" });
      setStyle(placed);
    };
    const onScroll = (event: Event) => {
      // Só reposiciona quando a rolagem pode mover a âncora.
      if (event.target === window || (event.target instanceof Node && event.target.contains(anchor))) place();
    };
    place();
    const view = window.visualViewport;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
    };
  }, [open, mounted, anchor, point, align, side, width, asSheet]);

  useEffect(() => {
    const node = ref.current;
    if (!open || !node || !anchor) return;
    const first = node.querySelector<HTMLElement>("[data-autofocus]") ?? node.querySelector<HTMLElement>(FOCUSABLE);
    moveFocus(first);
    popoverStack.push(node);
    const above = () => popoverStack.slice(popoverStack.indexOf(node) + 1);
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (node.contains(target) || anchor.contains(target)) return;
      if (above().some((child) => child.contains(target))) return;
      // Clique num popover de baixo (ex.: o menu sob o calendário) só fecha este: o clique não aciona nada lá.
      const below = popoverStack.slice(0, popoverStack.indexOf(node));
      if (!clickThrough && below.some((parent) => parent.contains(target))) swallowNextClick();
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (above().length) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
        anchor.focus();
      }
      if (role === "menu" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        const items = [...node.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')];
        const index = items.indexOf(document.activeElement as HTMLElement);
        const direction = event.key === "ArrowDown" ? 1 : -1;
        const next = index < 0 ? items.at(direction === 1 ? 0 : -1)
          : items[(index + direction + items.length) % items.length];
        next?.focus();
      }
      if (role === "menu" && runMenuKey(node, event)) event.stopPropagation();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      popoverStack.splice(popoverStack.indexOf(node), 1);
    };
  }, [open, anchor, role, clickThrough]);

  if (!mounted) return null;
  return createPortal(
    <>
      {asSheet && <div className="pop-scrim" aria-hidden="true" data-state={state} />}
      <div ref={ref} id={id} className={`pop popover${asSheet ? " pop-sheet" : ""}`} style={style} role={role} aria-label={label}
        aria-modal={asSheet || undefined} data-state={state} {...exitingProps(state)}>
        {asSheet && <div className="pop-sheet-head" aria-hidden="true">{label}</div>}
        {asSheet ? <PopoverSheet.Provider value={{ close: onClose, label, panel: ref }}>{content}</PopoverSheet.Provider> : content}
      </div>
    </>,
    document.body,
  );
}

export type MenuChoice = { label: string; icon: ReactNode; active?: boolean; className?: string } & (
  | { onSelect: () => void }
  /** Abre um popover ancorado na opção, por cima do menu, que continua aberto. `close` fecha os dois. */
  | { popover: (close: () => void) => ReactNode }
);

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  /** Atalho global mostrado como dica (não é acionado pelo menu). */
  shortcut?: string;
  /** Tecla que aciona o item com o menu aberto; veja a tabela em client/menu-keys.ts. */
  accelerator?: MenuKey;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
} | "separator" | {
  /** Grupo com título e uma fileira de opções em ícone (ex.: datas rápidas, prioridades). */
  kind: "choices";
  label: string;
  options: MenuChoice[];
};

/** Aciona o item do menu com a tecla de acesso do evento. Itens desativados consomem a tecla sem agir. */
function runMenuKey(menu: HTMLElement, event: KeyboardEvent) {
  if (!(event.target instanceof Node) || (!menu.contains(event.target) && event.target !== document.body)) return false;
  const key = menuKeyOf(event);
  const item = key && menu.querySelector<HTMLButtonElement>(`[role="menuitem"][data-accelerator="${key}"]`);
  if (!item) return false;
  event.preventDefault();
  if (!item.disabled) item.click();
  return true;
}

function MenuEntries({ items, onClose, large }: { items: MenuItem[]; onClose: () => void; large?: boolean }) {
  const [sub, setSub] = useState<{ label: string; anchor: HTMLElement } | null>(null);
  const closeSub = useCallback(() => setSub(null), []);
  const subOption = sub && items.flatMap((item) => (item !== "separator" && "kind" in item ? item.options : []))
    .find((option) => option.label === sub.label);
  return (
    <>
      {items.map((item, index) => {
        if (item === "separator") return <div key={`s${index}`} className="msep" role="separator" />;
        if ("kind" in item) {
          return (
            <div key={`c${item.label}`} role="group" aria-label={item.label} className={`mgroup${large ? " large" : ""}`}>
              <div className="mgroup-h" aria-hidden="true">{item.label}</div>
              <div className="mchoices">
                {item.options.map((option) => (
                  <button key={option.label} type="button" role="menuitemradio" aria-checked={!!option.active}
                    aria-label={option.label} data-tooltip={option.label} className={`mchoice ${option.className ?? ""}`}
                    aria-haspopup={"popover" in option ? "dialog" : undefined}
                    aria-expanded={"popover" in option ? sub?.label === option.label : undefined}
                    onClick={(event) => {
                      if ("popover" in option) {
                        const anchor = event.currentTarget;
                        setSub((current) => (current?.label === option.label ? null : { label: option.label, anchor }));
                        return;
                      }
                      onClose();
                      option.onSelect();
                    }}>
                    {option.icon}
                  </button>
                ))}
              </div>
            </div>
          );
        }
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={`mi${item.danger ? " danger" : ""}`}
            style={large ? { minHeight: 48, fontSize: 15 } : undefined}
            disabled={item.disabled}
            data-accelerator={item.accelerator}
            aria-keyshortcuts={item.accelerator && menuKeyShortcuts(item.accelerator)}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            {item.icon}
            <span style={{ flex: 1 }}>{item.label}</span>
            {!large && item.shortcut && <span className="kbd">{item.shortcut}</span>}
            {!large && item.accelerator && <span className="mkey" aria-hidden="true">{menuKeyLabel(item.accelerator)}</span>}
          </button>
        );
      })}
      <Popover anchor={sub?.anchor ?? null} open={!!subOption && "popover" in subOption} onClose={closeSub}
        label={sub?.label ?? ""} align="end">
        {subOption && "popover" in subOption && subOption.popover(() => { closeSub(); onClose(); })}
      </Popover>
    </>
  );
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return <div className="menu"><MenuEntries items={items} onClose={onClose} /></div>;
}

const ContextMenus = createContext(false);
export const ContextMenusProvider = ContextMenus.Provider;

export function useContextMenu(enabled = true) {
  const supported = useContext(ContextMenus);
  const [activation, setActivation] = useState<{ point?: MenuPoint } | null>(null);
  const close = useCallback(() => setActivation(null), []);
  const handle: MouseEventHandler<HTMLElement> = (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target)
      || target.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    const point = event.button === 2 || event.ctrlKey ? { x: event.clientX, y: event.clientY } : undefined;
    setActivation({ point });
  };
  /** Abre o menu sem evento de mouse (toque prolongado no celular). */
  const open = useCallback(() => {
    if (supported && enabled) setActivation({});
  }, [supported, enabled]);
  return { activation, close, open, onContextMenu: supported && enabled ? handle : undefined };
}

/** Botão que abre um menu de ações (popover no desktop, folha no celular). */
export function MenuButton({
  label, items, children, className = "icon-btn", title, tooltip, contextMenu, note, dragHandle,
}: {
  label: string;
  /** Observação abaixo das opções. */
  note?: string;
  /** Dica nativa do botão no hover. */
  tooltip?: string;
  items: () => MenuItem[];
  children: ReactNode;
  className?: string;
  title?: string;
  contextMenu?: ReturnType<typeof useContextMenu>;
  dragHandle?: {
    ref: (node: HTMLButtonElement | null) => void;
    onMouseDown?: MouseEventHandler<HTMLButtonElement>;
    onTouchStart?: TouchEventHandler<HTMLButtonElement>;
  };
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const dragRef = dragHandle?.ref;
  const setButtonRef = useCallback((node: HTMLButtonElement | null) => {
    setAnchor(node);
    dragRef?.(node);
  }, [dragRef]);
  const [buttonOpen, setButtonOpen] = useState(false);
  const mobile = useIsMobile();
  const closeContextMenu = contextMenu?.close;
  const close = useCallback(() => {
    // Um diálogo aberto pela ação deve registrar o botão como retorno, não o item temporário do menu.
    moveFocus(anchor);
    setButtonOpen(false);
    closeContextMenu?.();
  }, [anchor, closeContextMenu]);
  const open = buttonOpen || !!contextMenu?.activation;
  const point = contextMenu?.activation?.point;
  const list = open ? items() : [];
  return (
    <>
      <button
        ref={setButtonRef}
        type="button"
        className={className}
        aria-label={label}
        data-tooltip={tooltip}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close();
          else setButtonOpen(true);
        }}
        onContextMenu={contextMenu?.onContextMenu}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={dragHandle?.onMouseDown}
        onTouchStart={dragHandle?.onTouchStart}
      >
        {children}
      </button>
      {mobile ? (
        <Dialog open={open} onClose={close} title={title ?? label}
          onKeyDown={(event) => { if (runMenuKey(event.currentTarget, event.nativeEvent)) event.stopPropagation(); }}>
          <div style={{ padding: "4px 10px 18px" }}>
            <div className="menu" role="menu" aria-label={title ?? label}>
              <MenuEntries items={list} onClose={close} large />
            </div>
            {note && <p className="menu-note">{note}</p>}
          </div>
        </Dialog>
      ) : (
        <Popover anchor={anchor} point={point} open={open} onClose={close} label={title ?? label} role="menu" align={point ? "start" : "end"}>
          <MenuList items={list} onClose={close} />
          {note && <p className="menu-note">{note}</p>}
        </Popover>
      )}
    </>
  );
}

// ---------- Avisos ----------

export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = { bad?: boolean; action?: ToastAction };
type Toast = { id: number; message: string; bad: boolean; action?: ToastAction; leaving: boolean };
const TOAST_MS = 3200;
const TOAST_LIMIT = 3;
const ToastContext = createContext<(message: string, options?: ToastOptions) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const stack = useRef<HTMLDivElement>(null);
  const timers = useRef(new Map<number, number>());
  const swipeable = useIsMobile();
  useFlip(stack);
  const hold = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);
  // Saída em duas etapas: marca `leaving` (fade pelo CSS) e só remove depois da duração de saída.
  const dismiss = useCallback((ids: number[], exit = motionMs("base")) => {
    if (!ids.length) return;
    ids.forEach(hold);
    setToasts((current) => current.map((toast) => (ids.includes(toast.id) ? { ...toast, leaving: true } : toast)));
    window.setTimeout(() => setToasts((current) => current.filter((toast) => !ids.includes(toast.id))), exit);
  }, [hold]);
  const arm = useCallback((id: number) => {
    hold(id);
    timers.current.set(id, window.setTimeout(() => dismiss([id]), TOAST_MS));
  }, [dismiss, hold]);
  const show = useCallback((message: string, options: ToastOptions = {}) => {
    const id = ++next.current;
    setToasts((current) => {
      const visible = current.filter((toast) => !toast.leaving);
      const overflow = visible.slice(0, Math.max(0, visible.length - (TOAST_LIMIT - 1))).map((toast) => toast.id);
      if (overflow.length) queueMicrotask(() => dismiss(overflow));
      return [...current, { id, message, bad: !!options.bad, action: options.action, leaving: false }];
    });
    arm(id);
  }, [arm, dismiss]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div ref={stack} className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} swipeable={swipeable} onDismiss={(exit) => dismiss([toast.id], exit)}
            onHold={() => hold(toast.id)} onRelease={() => { if (!toast.leaving) arm(toast.id); }} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** No celular, o aviso pode ser descartado arrastando para baixo. */
function ToastItem({ toast, swipeable, onDismiss, onHold, onRelease }: {
  toast: Toast; swipeable: boolean; onDismiss: (exit?: number) => void; onHold: () => void; onRelease: () => void;
}) {
  const state = toast.leaving ? "exiting" : "entered";
  const swipe = useSwipeDown({ enabled: swipeable && !toast.leaving, onHold, onRelease, onDismiss });
  return (
    <div className={`toast${toast.bad ? " bad" : ""}`} style={{ paddingRight: toast.action ? 8 : 14 }} {...swipe}
      data-flip={`toast:${toast.id}`} data-state={state} {...exitingProps(state)}>
      {toast.bad ? null : <IconCheck aria-hidden="true" />}
      {toast.message}
      {toast.action && <button type="button" className="btn" onClick={() => {
        onDismiss();
        toast.action?.onClick();
      }}>{toast.action.label}</button>}
    </div>
  );
}

export const useToast = () => useContext(ToastContext);

export function ReadFallback({ error, loading, onRetry, skeleton }: { error: unknown; loading: boolean; onRetry: () => void; skeleton?: ReactNode }) {
  const t = useT();
  if (!error) return skeleton ?? <ListSkeleton />;
  return (
    <div className="empty read-error" aria-busy={loading || undefined}>
      <span className="read-error-ic" aria-hidden="true">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>
      </span>
      <strong role="alert">{errorMessage(error)}</strong>
      <button type="button" className="btn" disabled={loading} onClick={onRetry}>{t("Tentar de novo")}</button>
    </div>
  );
}

/** Faz um textarea crescer com o texto: a altura acompanha o conteúdo, sem alça de redimensionar. */
export function useAutoGrow(value: string) {
  const node = useRef<HTMLTextAreaElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const resizeFrame = useRef<number | null>(null);
  const fit = useCallback(() => {
    const element = node.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, []);
  useLayoutEffect(fit, [value, fit]);
  // Ref de callback: o campo pode montar depois do diálogo (após carregar a tarefa).
  return useCallback((element: HTMLTextAreaElement | null) => {
    observer.current?.disconnect();
    if (resizeFrame.current !== null) cancelAnimationFrame(resizeFrame.current);
    resizeFrame.current = null;
    node.current = element;
    if (!element) return;
    fit();
    if (typeof ResizeObserver === "undefined") return;
    let width = element.clientWidth;
    observer.current = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      if (resizeFrame.current !== null) return;
      resizeFrame.current = requestAnimationFrame(() => {
        resizeFrame.current = null;
        fit();
      });
    });
    observer.current.observe(element);
  }, [fit]);
}
