"use client";

import { useDraggable, type DragMoveEvent, type DragStartEvent } from "@dnd-kit/core";
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { ProjectPage } from "@feito/core/types";
import { moveProjectSection } from "../client/project-mutations";
import { cacheScope, invalidate } from "../client/store";
import { useApp } from "./app";
import { LONG_PRESS_TOLERANCE, pointerX, pointerY, startX, startY } from "./drag-pointer";
import { IconArrowDown, IconArrowUp, IconChevronLeft, IconChevronRight, IconGrip } from "./icons";
import { useT } from "./language";
import { motionMs, refreshFlip } from "./motion";
import { MenuButton, type MenuItem } from "./ui";

type Drag = { id: string; before: string | null; width: number; height: number; grab: number; live: boolean };
type Anchor = Parameters<typeof moveProjectSection>[2];
const sectionNodes = (root: HTMLElement | null) => Array.from(root?.querySelectorAll<HTMLElement>("[data-drop-group]:not([data-drop-group='none'])") ?? []);
const sectionId = (node: HTMLElement) => node.dataset.dropGroup!;

export function useSectionOrder(page: ProjectPage | undefined, content: RefObject<HTMLElement | null>, board: boolean, filtering: boolean) {
  const app = useApp();
  const t = useT();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [settling, setSettling] = useState<Drag | null>(null);
  const currentDrag = useRef<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const shown = filtering ? new Set(page?.tasks.map((task) => task.sectionId)) : null;
  const enabled = page?.project.status === "active" && !page.project.isInbox
    && page.sections.filter((item) => !shown || shown.has(item.id)).length > 1;
  useLayoutEffect(() => {
    if (!settling) return;
    // A seção e o espaço trocam de tamanho pelo CSS, sem deslizes individuais das tarefas.
    refreshFlip();
    const timer = window.setTimeout(() => {
      refreshFlip();
      setSettling(null);
    }, motionMs("base") + 16);
    return () => window.clearTimeout(timer);
  }, [settling]);
  const updateDrag = (next: Drag | null) => {
    currentDrag.current = next;
    setDrag(next);
  };
  const move = async (id: string, anchor: Anchor) => {
    if (!page || writing.current) return;
    const scope = cacheScope();
    const projectId = page.project.id;
    const focus = document.activeElement;
    writing.current = true;
    setSaving(true);
    try {
      const save = app.run(() => moveProjectSection(projectId, id, anchor), { success: t("Seção reordenada") });
      // Mover um grupo no DOM pode tirar o foco do botão que abriu o menu.
      if (focus instanceof HTMLElement && focus.closest("[data-drop-group]")?.getAttribute("data-drop-group") === id) {
        requestAnimationFrame(() => {
          if (focus.isConnected && document.activeElement === document.body) focus.focus({ preventScroll: true });
        });
      }
      await save;
      // O movimento pode mudar a revisão de várias seções. A resposta traz os IDs em ordem.
      if (scope === cacheScope()) await invalidate((key) => key === `project:${projectId}`);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };
  const items = (id: string): MenuItem[] => {
    const sections = page?.sections ?? [];
    const index = sections.findIndex((item) => item.id === id);
    const previous = sections[index - 1];
    const next = sections[index + 1];
    return [
      { label: board ? t("Mover para a esquerda") : t("Mover para cima"), icon: board ? <IconChevronLeft /> : <IconArrowUp />,
        disabled: saving || !previous, onSelect: () => { if (previous) void move(id, { beforeSectionId: previous.id }); } },
      { label: board ? t("Mover para a direita") : t("Mover para baixo"), icon: board ? <IconChevronRight /> : <IconArrowDown />,
        disabled: saving || !next, onSelect: () => { if (next) void move(id, { afterSectionId: next.id }); } },
    ];
  };

  const position = (rect: DOMRect) => board ? rect.left : rect.top;
  const length = (rect: DOMRect) => board ? rect.width : rect.height;
  const start = (event: DragStartEvent) => {
    const id = event.active.data.current?.sectionId;
    const source = sectionNodes(content.current).find((node) => sectionId(node) === id);
    if (!source) return;
    const rect = source.getBoundingClientRect();
    setSettling(null);
    updateDrag({ id, before: null, width: 0, height: 0,
      grab: (board ? startX(event) : startY(event)) - position(rect), live: false });
  };
  const update = (event: DragMoveEvent) => {
    const state = currentDrag.current;
    if (!state) return;
    const root = content.current;
    const preview = root?.querySelector(".section-preview")?.getBoundingClientRect();
    const width = preview?.width ?? state.width;
    const height = preview?.height ?? state.height;
    const nodes = sectionNodes(root).filter((node) => node.getClientRects().length);
    const spaces = Array.from(root?.querySelectorAll("[data-section-gap]") ?? [], (node) => node.getBoundingClientRect())
      .filter((rect) => length(rect) > 0);
    const sourceNode = nodes.find((node) => sectionId(node) === state.id);
    const source = sourceNode?.getBoundingClientRect();
    const gutter = board && sourceNode?.parentElement
      ? parseFloat(getComputedStyle(sourceNode.parentElement).columnGap) + parseFloat(getComputedStyle(sourceNode).marginInlineEnd) : 0;
    const sourceSize = source ? length(source) + gutter : 0;
    const pointer = (board ? pointerX(event) : pointerY(event)) - state.grab;
    // Mede as seções como se a origem e os espaços animados estivessem fora do fluxo.
    const before = nodes.find((node) => {
      if (sectionId(node) === state.id) return false;
      const rect = node.getBoundingClientRect();
      const at = position(rect);
      const opened = spaces.reduce((sum, space) => sum + (position(space) < at ? length(space) : 0), 0);
      return pointer < at - opened - (source && position(source) < at ? sourceSize : 0) + length(rect) / 2;
    });
    const next = before ? sectionId(before) : null;
    if (!state.live || state.before !== next || state.width !== width || state.height !== height) {
      updateDrag({ ...state, before: next, width, height, live: true });
    }
  };
  const finish = (event?: DragMoveEvent) => {
    const release = event && (event.activatorEvent.type !== "touchstart"
      || Math.hypot(event.delta.x, event.delta.y) > LONG_PRESS_TOLERANCE) ? event : undefined;
    if (release) update(release);
    const state = currentDrag.current;
    if (!state) return;
    const root = content.current;
    const nodes = sectionNodes(root);
    const source = nodes.find((node) => sectionId(node) === state.id);
    const grip = source?.querySelector<HTMLButtonElement>(".section-grip");
    const area = (board ? source?.parentElement : root)?.getBoundingClientRect();
    const x = release && pointerX(release);
    const y = release && pointerY(release);
    const inside = area && x !== undefined && y !== undefined && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
    const visible = nodes.filter((node) => node === source || node.getClientRects().length);
    const from = visible.findIndex((node) => node === source);
    const others = visible.filter((node) => node !== source);
    const to = state.before === null ? others.length : others.findIndex((node) => sectionId(node) === state.before);
    if (motionMs("base")) setSettling(state);
    updateDrag(null);
    if (inside && from >= 0 && to >= 0 && from !== to && others.length) {
      void move(state.id, to < from ? { beforeSectionId: sectionId(others[to]) } : { afterSectionId: sectionId(others[to - 1]) });
    }
    if (grip) requestAnimationFrame(() => {
      if (grip.isConnected && document.activeElement === document.body) grip.focus({ preventScroll: true });
    });
  };
  const preview = drag && page?.sections.find((section) => section.id === drag.id);
  return { context: { enabled, saving, drag, settling, items }, preview, start, update, finish };
}

const SectionOrder = createContext<ReturnType<typeof useSectionOrder>["context"] | null>(null);
export const SectionOrderProvider = SectionOrder.Provider;

export function useDraggedSection() {
  return useContext(SectionOrder)?.drag?.id;
}

export function SectionGrip({ id, title }: { id: string | null; title: string }) {
  const order = useContext(SectionOrder);
  if (!order?.enabled || id === null) return null;
  return <DraggableSectionGrip id={id} title={title} disabled={order.saving} items={() => order.items(id)} />;
}

function DraggableSectionGrip({ id, title, disabled, items }: { id: string; title: string; disabled: boolean; items: () => MenuItem[] }) {
  const t = useT();
  const { setNodeRef, listeners } = useDraggable({ id: `section:${id}`, data: { sectionId: id }, disabled });
  return <MenuButton label={t("Mover seção {0}", [title])} title={title} className="section-grip" items={items}
    dragHandle={{ ref: setNodeRef, ...listeners }}><IconGrip /></MenuButton>;
}

/** Durante o arraste, só a prévia do título ocupa espaço no destino. */
export function SectionDropGap({ before, horizontal, columns }: { before: string | null; horizontal?: boolean; columns?: number }) {
  const order = useContext(SectionOrder);
  const drag = order?.drag ?? order?.settling;
  if (!drag) return null;
  const space = <div className={`drop-gap${horizontal ? " section-column-gap" : ""}`} data-section-gap=""
    data-open={order?.drag?.live && drag.before === before ? "" : undefined}
    style={{ "--drop-gap": `${horizontal ? drag.width : drag.height}px`, "--section-preview-height": `${drag.height}px` } as CSSProperties} aria-hidden="true">
    <div className="ins" />
  </div>;
  return columns === undefined ? space : <tbody className="ptable-gap" aria-hidden="true"><tr><td colSpan={columns}>{space}</td></tr></tbody>;
}
