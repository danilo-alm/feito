"use client";
import { ScheduleSkeleton, ScreenSkeleton } from "../screens/skeletons";
import { useT } from "./language";
import { inSentence } from "../client/locale";

import {
  DndContext, DragOverlay, MeasuringStrategy, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable,
  useSensor, useSensors, type CollisionDetection, type DragCancelEvent, type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { flushSync } from "react-dom";
import { useRouter } from "../navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { api, ApiFailure } from "../client/api";
import { tagColor } from "../client/colors";
import { applySavedProject, restyleProject } from "../client/project-mutations";
import { editKey, insertKey, useEditorOpen } from "../client/editor-store";
import { sidewaysScroll } from "../client/sideways-scroll";
import { getQueryData, setQueryData, useQuery } from "../client/store";
import {
  boardColumns, keyboardPlan, maxOverviewDepth, menuActions, originSlot, resolveSlot, sectionName, slotRows, taskBranch, taskMap,
  unnamedColumnTitle, type KeyAction, type Plan, type Slot,
} from "../client/tree";
import { isTemporaryTask, moveTask } from "../client/task-mutations";
import { expandTasks, toggleCollapsed, useCollapsedTasks } from "../client/collapsed-tasks";
import type { NamedDetails, ProjectDetails, ProjectPage, ProjectStyle, Section, TaskItem } from "@feito/core/types";
import { PROJECT_DESCRIPTION_LIMIT, projectDescription } from "@feito/core/validation/product";
import { filterProjectPage } from "../client/page-filter";
import { taskAncestors } from "@feito/core/domain/task-tree";
import { refreshProjects, useApp } from "./app";
import { PageHeader, useTitleAboveView } from "./chrome";
import { attachCarry, inSidebar, onCarryMove, registerLanding, releaseCarry, useTaskCarry } from "./task-carry";
import { carrySteps, withCarriedTask } from "../client/task-carry";
import { dragPointer, groupKey, LONG_PRESS_TOLERANCE, listenPointer, openTaskMenu, pointerX, pointerY, startX, startY, swallowReleaseClick, useTaskGroupDrop, useTouchScrollGuard } from "./drag-pointer";
import { isColumnBody, markColumnScroll, revealInColumn, useColumnAutoScroll } from "./column-scroll";
import { BoardFrame } from "./board-frame";
import { Collapse, flipFrom, motionMs, refreshFlip, useReadReveal } from "./motion";
import { IconArchive, IconBan, IconEdit, IconGlobe, IconGrip, IconInbox, IconMore, IconPlus, IconDownload, IconTrash, IconUpload } from "./icons";
import { useExportDialog, useImportDialog } from "./import-export-dialogs";
import { useDeleteProject } from "./project-delete";
import { NamedDetailsForm, useProjectDetailsDialog } from "./named-details";
import { usePageFilter } from "./page-filter";
import { ProjectEmptyState } from "./project-empty-state";
import { colorValue, Glyph, ProjectStyleButton } from "./project-style";
import { SectionCollapseButton, SectionContents } from "./section-disclosure";
import { SectionDropGap, SectionGrip, SectionOrderProvider, useDraggedSection, useLandingSection, useSectionOrder } from "./section-order";
import { useTaskActions } from "./task-actions";
import { AddTaskSlot, CreateSlot, useStartCreate } from "./task-editor";
import { TaskRow, type ArrangeItem, type InsertSide, type SubtaskToggle } from "./task-row";
import { Dialog, MenuButton, ReadFallback, useAutoGrow, useContextMenu, useIsMobile, useIsPhone, useToast, type MenuItem } from "./ui";
import { MENU_KEYS } from "../client/menu-keys";
import { ShareMenu, useProjectShare, type ProjectSharing } from "./share-menu";
import { SORT_LABEL, ViewMenu } from "./view-menu";
import { ProjectCalendar } from "./calendar";
import { TableLayout } from "./project-table";
import { useViewToolsSlot, ViewToolsProvider } from "./view-tools";

const groupNode = (sectionId: string | null) => document.querySelector<HTMLElement>(`[data-drop-group="${groupKey(sectionId)}"]`);
const noCollapsedTasks: ReadonlySet<string> = new Set();
const noCollapsedSections: ReadonlySet<string> = new Set();

const INDENT_STEP = 40;
const MOUSE_NEST_THRESHOLD = 40;
const TOUCH_NEST_THRESHOLD = 60;

const collision: CollisionDetection = (args) => {
  if (args.active.data.current?.sectionId) return [];
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

type DragState = {
  activeId: string;
  /** Nível da tarefa quando o arraste começou. */
  depth: number;
  /** Distância do ponteiro até a borda esquerda da seção de origem, no início. */
  offset: number;
  /** Altura do ponteiro no início do gesto: a rolagem das colunas só vale no sentido em que ele andar. */
  startY: number;
  /** Altura do espaço aberto onde a tarefa vai cair. */
  gap: number;
  slot: Slot | null;
  plan: Plan | null;
  /**
   * Falso até o primeiro movimento: a biblioteca mede a linha de origem ao começar o arraste (é dali que a prévia parte),
   * então ela só sai do fluxo, trocada pelo espaço aberto, depois dessa medida.
   */
  live: boolean;
  /** Distância vertical entre o centro da tarefa e o ponto em que ela foi pega. */
  grabY: number;
  /** Trazida de outra tela no meio do gesto: entra sempre como tarefa principal, e quem acompanha o ponteiro é o `task-carry`. */
  carried?: boolean;
};

export function ProjectView({ projectId, sharing }: { projectId: string; sharing?: ProjectSharing }) {
  const t = useT();
  const app = useApp();
  const projectDetails = useProjectDetailsDialog();
  const [sectionToEdit, setSectionToEdit] = useState<Section | null>(null);
  const toast = useToast();
  const router = useRouter();
  const mobile = useIsMobile();
  const phone = useIsPhone();
  const actions = useTaskActions();
  const startCreate = useStartCreate();
  const key = `project:${projectId}`;
  const query = useQuery<ProjectPage>(key, () => api.projects.get(projectId));
  const fullPage = query.data?.project.id === projectId ? query.data : undefined;
  const filter = usePageFilter({ projectId });
  // O Calendário não mostra a hierarquia: as tarefas acima das encontradas só entram nos outros layouts.
  const page = useMemo(() => fullPage && filter.active
    ? filterProjectPage(fullPage, filter.matches, fullPage.project.view.layout !== "calendar") : fullPage,
  [fullPage, filter.active, filter.matches]);
  const contextMenu = useContextMenu(!!page && !page.project.isInbox);
  const projectContent = useReadReveal<HTMLDivElement>(fullPage ? true : query.error ? undefined : false, { key });
  const projectTitle = useRef<HTMLDivElement>(null);
  const viewTools = useViewToolsSlot(!mobile);
  const showCompactTitle = !!page && !page.project.isInbox;
  const titleAboveView = useTitleAboveView(projectTitle, projectContent, {
    enabled: showCompactTitle, mobile, resetKey: `${projectId}:${page?.project.status}`,
  });
  const [drag, setDrag] = useState<DragState | null>(null);
  const board = page?.project.view.layout === "board" && !page.project.isInbox;
  const sectionOrder = useSectionOrder(page, projectContent, board, filter.active);
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<string>>(() => new Set());
  const collapsedTasks = useCollapsedTasks();
  // Filtrando, uma subtarefa encontrada aparece mesmo sob uma tarefa recolhida.
  const collapsed = filter.active ? noCollapsedTasks : collapsedTasks;
  // O mesmo vale para as seções, que enquanto isso ficam sem o botão de recolher.
  const shownCollapsedSections = filter.active ? noCollapsedSections : collapsedSections;
  const focusAfter = useRef<string | null>(null);
  const lastMove = useRef<DragMoveEvent | null>(null);
  const moveRef = useRef<() => void>(() => undefined);
  const landRef = useRef<() => boolean>(() => false);
  const carry = useTaskCarry();
  // Projeto aberto com a tarefa ainda na mão. No Calendário não há seções: soltar nele vale como soltar no menu lateral.
  const carried = carry?.detached && carry.opened === projectId && page && page.project.status !== "archived"
    && page.project.view.layout !== "calendar" ? carry.task : undefined;
  const dragPage = useMemo(() => page && carried ? withCarriedTask(page, carried) : page, [page, carried]);
  const [importDialog, openImport] = useImportDialog();
  const [exportDialog, openExport] = useExportDialog();
  const deleteProject = useDeleteProject();

  useEffect(() => {
    // A transição de altura move as linhas sem alterar o DOM que o FLIP observa.
    const timer = window.setTimeout(refreshFlip, motionMs("base") + 16);
    return () => window.clearTimeout(timer);
  }, [shownCollapsedSections]);

  useEffect(() => {
    if (query.error instanceof ApiFailure && query.error.code === "NOT_FOUND") router.replace("/today");
  }, [query.error, router]);

  useEffect(() => {
    const id = focusAfter.current;
    if (!id || !page) return;
    const tasks = taskMap(page);
    const moved = tasks.get(id);
    if (!moved) return;
    for (const task of [moved, ...taskAncestors(moved, tasks)]) {
      const target = document.querySelector<HTMLElement>(`[data-task-id="${task.id}"] .t-click`);
      if (!target) continue;
      target.focus();
      revealInColumn(target.closest<HTMLElement>("[data-task-id]")!);
      focusAfter.current = null;
      break;
    }
  }, [page]);

  useTouchScrollGuard();
  useColumnAutoScroll(drag?.startY ?? null);
  const dragging = !!drag || !!sectionOrder.context.drag;
  const carriedId = carried?.id;
  useEffect(() => {
    if (!carriedId) return;
    setDrag({
      activeId: carriedId, depth: 0, offset: 0, startY: dragPointer()?.y ?? 0, grabY: 0, slot: null, plan: null, carried: true,
      // O projeto já se mostra como durante o arraste: nada muda de lugar quando o ponteiro chega às seções.
      live: true,
      // A linha mais baixa: a de uma tarefa só com título.
      gap: Math.min(...Array.from(projectContent.current?.querySelectorAll<HTMLElement>("[data-task-id]") ?? [], (node) => node.offsetHeight || 44), 84),
    });
    const leave = registerLanding(projectId, () => landRef.current());
    return () => {
      leave();
      setDrag((current) => current?.carried ? null : current);
    };
  }, [carriedId, projectId]);
  const gapMotion = useRef({ timer: 0, changedAt: 0 });
  // Quando as linhas passam mais rápido que a animação, o espaço troca de lugar na hora.
  const skipGapMotion = useCallback(() => {
    const content = projectContent.current;
    content?.setAttribute("data-drag-fast", "");
    window.clearTimeout(gapMotion.current.timer);
    gapMotion.current.timer = window.setTimeout(() => content?.removeAttribute("data-drag-fast"), 120);
  }, []);
  // A rolagem muda as posições sem o ponteiro andar, inclusive quando a Lista rola no documento.
  useEffect(() => {
    if (!dragging) return;
    const content = projectContent.current;
    const update = () => flushSync(() => moveRef.current());
    const follow = () => {
      skipGapMotion();
      update();
    };
    const onScroll = (event: Event) => {
      if (event.target === document || (event.target instanceof Element && content?.contains(event.target))) follow();
    };
    // O navegador pode desenhar a rolagem da roda ou do trackpad antes de avisar a página, e o espaço ficaria para trás.
    // Durante o arraste, a própria página rola, para as linhas e o espaço andarem no mesmo quadro.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || !event.cancelable || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (!target || !content?.contains(target)) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerHeight : 1;
      for (let node: Element | null = target; node; node = node.parentElement) {
        const root = node === document.scrollingElement;
        if (!root && !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
        const before = node.scrollTop;
        node.scrollTop += event.deltaY * unit;
        if (node.scrollTop === before) continue;
        event.preventDefault();
        follow();
        return;
      }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("wheel", onWheel, { passive: false });
    const stopCarry = carriedId ? onCarryMove(update) : undefined;
    // A biblioteca só avisa do movimento depois de desenhar a prévia; aqui o espaço muda junto com ela.
    if (!carriedId) document.addEventListener("pointermove", update, { capture: true, passive: true });
    if (!carriedId) document.addEventListener("touchmove", update, { capture: true, passive: true });
    return () => {
      stopCarry?.();
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("wheel", onWheel);
      document.removeEventListener("pointermove", update, { capture: true });
      document.removeEventListener("touchmove", update, { capture: true });
      window.clearTimeout(gapMotion.current.timer);
      content?.removeAttribute("data-drag-fast");
    };
  }, [dragging, carriedId, skipGapMotion]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 400, tolerance: 8 } }),
  );

  const execute = useCallback((taskId: string, plan: Plan, focus = false) => {
    if (!plan.valid) {
      toast(plan.message, { bad: true });
      return;
    }
    const task = page?.tasks.find((item) => item.id === taskId);
    if (!task || isTemporaryTask(task.id)) return;
    if (plan.steps.some((step) => step.type === "position"
      && [step.parentId, step.beforeId, step.afterId].some((id) => id && isTemporaryTask(id)))) return;
    if (focus) focusAfter.current = taskId;
    // A tarefa que vira subtarefa de uma recolhida continua à vista.
    expandTasks(plan.steps.flatMap((step) => step.type === "position" && step.parentId ? [step.parentId] : []));
    return app.run(() => moveTask(app.taskContext, task, plan.steps));
  }, [app, page, toast]);

  const arrange = useCallback((taskId: string, action: KeyAction) => {
    if (!page) return;
    const plan = keyboardPlan(page, taskId, action);
    if (plan) void execute(taskId, plan, true);
  }, [page, execute]);

  const onKeyArrange = useCallback((task: TaskItem) => (event: KeyboardEvent<HTMLElement>) => {
    if (!event.altKey || !page) return;
    const board = page.project.view.layout === "board";
    let action: KeyAction | null = null;
    if (event.key === "ArrowUp") action = "up";
    else if (event.key === "ArrowDown") action = "down";
    else if (event.key === "ArrowRight") action = board && event.shiftKey ? "right" : "nest";
    else if (event.key === "ArrowLeft") action = board && event.shiftKey ? "left" : "promote";
    if (!action) return;
    event.preventDefault();
    arrange(task.id, action);
  }, [page, arrange]);

  const changeView = async (patch: Parameters<typeof api.projects.setView>[1]) => {
    if (!page) return;
    query.mutate((current) => current && { ...current, project: { ...current.project, view: { ...current.project.view, ...patch } } });
    await app.run(() => api.projects.setView(projectId, patch), {
      revalidate: (cached) => cached === key,
      // A troca de layout já é visível na tela: só a ordenação avisa.
      success: patch.sortMode ? (patch.sortMode === "manual" ? t("Ordem manual recuperada") : t("Ordenado por {0}", [inSentence(t(SORT_LABEL[patch.sortMode]))]))
        : undefined,
    });
  };

  if (!page) {
    const summary = app.nav?.projects.find((project) => project.id === projectId);
    const name = projectId === app.me.inboxProjectId ? t("Entrada") : summary?.name;
    return <>
      <PageHeader mobileTitle={name} title={name} />
      {name ? <div className="project-content">
        <div className="project-head sk-wide-head"><div className="col">
          <div className="page-h"><h1 className="title">{name}</h1></div>
          <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout="list" />} />
        </div></div>
      </div> : <ScreenSkeleton header={false}>
        <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout="list" />} />
      </ScreenSkeleton>}
    </>;
  }

  const { project } = page;
  const view = project.view;
  const calendar = view.layout === "calendar";
  // No celular a Tabela vira Lista, como no Todoist: as colunas não cabem na largura.
  const table = view.layout === "table" && !phone;
  const wide = board || calendar || table;
  const manual = view.sortMode === "manual";
  // A escolha do projeto vale sobre o padrão deste dispositivo, definido em Ajustes.
  const canDrag = manual || board;
  const tasks = taskMap(page);
  const archived = project.status === "archived";
  const dragActive = drag ? tasks.get(drag.activeId) : undefined;
  const collapsedDuringDrag = table ? noCollapsedTasks : collapsed;
  const toggleSection = (sectionId: string | null) => setCollapsedSections((current) => {
    const next = new Set(current);
    const key = groupKey(sectionId);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const onDragStart = (event: DragStartEvent) => {
    listenPointer(true);
    lastMove.current = null;
    if (event.active.data.current?.sectionId) {
      sectionOrder.start(event);
      return;
    }
    const id = String(event.active.id);
    const task = tasks.get(id);
    const origin = originSlot(page, id, tasks, collapsedDuringDrag);
    if (!task || !origin) return;
    const node = groupNode(task.sectionId)?.querySelector<HTMLElement>(`[data-task-id="${id}"]`);
    const box = node?.getBoundingClientRect();
    const height = node && box ? box.height + (parseFloat(getComputedStyle(node).marginBottom) || 0) : 0;
    const left = groupNode(task.sectionId)?.getBoundingClientRect().left ?? 0;
    const result = resolveSlot(page, id, origin.sectionId, origin.index, origin.depth, collapsedDuringDrag);
    setDrag({
      activeId: id, depth: origin.depth, offset: startX(event) - left, startY: startY(event), gap: height,
      grabY: box ? startY(event) - (box.top + box.height / 2) : 0,
      slot: result?.slot ?? null, plan: result?.plan ?? null, live: false,
    });
    attachCarry(task, event.activatorEvent, () => setDrag(null));
  };
  const showPlace = (result: Pick<DragState, "slot" | "plan">) => setDrag((current) => {
    if (!current) return current;
    if (current.live && JSON.stringify([current.slot, current.plan]) === JSON.stringify([result.slot, result.plan])) return current;
    return { ...current, slot: result.slot, plan: result.plan, live: true };
  });
  const onDragMove = (event: DragMoveEvent) => {
    lastMove.current = event;
    if (event.active.data.current?.sectionId) {
      sectionOrder.update(event);
      return;
    }
    const overId = event.over ? String(event.over.id) : "";
    placeAt(pointerX(event), pointerY(event), event.activatorEvent.type === "touchstart", overId.startsWith("group:") ? overId.slice(6) : undefined);
  };
  /** Escolhe o lugar da tarefa sob o ponteiro; `over` é a seção que a biblioteca aponta quando ele está fora de todas. */
  const placeAt = (x: number, y: number, touch: boolean, over?: string) => {
    if (!drag || !dragPage) return;
    const source = dragPage;
    const tasks = taskMap(source);
    // Sobre o menu lateral, a tarefa não cai em seção nenhuma daqui: o espaço volta para a origem.
    if (inSidebar(x, y)) {
      const origin = drag.carried ? null : originSlot(source, drag.activeId, tasks, collapsedDuringDrag);
      showPlace({ slot: origin && resolveSlot(source, drag.activeId, origin.sectionId, origin.index, origin.depth, collapsedDuringDrag)?.slot || null, plan: null });
      return;
    }
    // Durante a rolagem, o evento da biblioteca ainda pode apontar para a seção anterior.
    const underPointer = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-group]");
    const group = underPointer && projectContent.current?.contains(underPointer) ? underPointer
      : over !== undefined ? document.querySelector<HTMLElement>(`[data-drop-group="${over}"]`) : null;
    if (!group) return;
    const raw = group.dataset.dropGroup!;
    const sectionId = raw === "none" ? null : raw;
    // Mede como se nenhum espaço estivesse aberto: as posições não dependem da animação nem do destino anterior,
    // e o espaço escolhido é o que fica centrado na prévia, por onde quer que ela tenha sido pega.
    const flow = board ? group : projectContent.current ?? group;
    const spacers = (drag.live ? Array.from(flow.querySelectorAll(".drop-gap"))
      : dragActive ? Array.from(taskBranch(dragActive, tasks), ({ task }) => flow.querySelector(`[data-task-id="${task.id}"]`)) : [])
      .flatMap((node) => node?.getBoundingClientRect() ?? []).filter((rect) => rect.height > 0);
    const nodes = new Map(Array.from(group.querySelectorAll<HTMLElement>("[data-task-id]"))
      .filter((node) => !node.closest("[inert]")).map((node) => [node.dataset.taskId, node]));
    const rows = slotRows(source, sectionId, drag.activeId, tasks, collapsedDuringDrag);
    let index = 0;
    for (const row of rows) {
      const rect = nodes.get(row.id)?.getBoundingClientRect();
      if (!rect) continue;
      const opened = spacers.reduce((sum, spacer) => spacer.top < rect.top ? sum + spacer.height : sum, 0);
      if (rect.top - opened + (rect.height + drag.gap) / 2 < y - drag.grabY) index++;
    }
    // Entre as subtarefas de outra, a tarefa trazida de fora passa para depois delas.
    if (drag.carried) while (rows[index]?.depth) index++;
    // Entrar no primeiro nível exige um movimento mais claro, especialmente por toque.
    const deltaX = x - group.getBoundingClientRect().left - drag.offset;
    const nestThreshold = touch ? TOUCH_NEST_THRESHOLD : MOUSE_NEST_THRESHOLD;
    const shift = deltaX >= nestThreshold
      ? 1 + Math.floor((deltaX - nestThreshold) / INDENT_STEP)
      : Math.min(0, Math.round(deltaX / INDENT_STEP));
    const result = resolveSlot(source, drag.activeId, sectionId, index, drag.carried ? 0 : drag.depth + shift, collapsedDuringDrag);
    if (!result) return;
    if (drag.slot?.sectionId !== result.slot.sectionId || drag.slot?.afterId !== result.slot.afterId) {
      const now = performance.now();
      if (now - gapMotion.current.changedAt < motionMs("base")) skipGapMotion();
      gapMotion.current.changedAt = now;
    }
    showPlace(result);
  };
  moveRef.current = () => {
    const point = dragPointer();
    if (drag?.carried) {
      if (point) placeAt(point.x, point.y, !!carry?.touch);
    } else if (lastMove.current) onDragMove(lastMove.current);
  };
  landRef.current = () => {
    if (!drag?.carried || !drag.slot || !carried) return false;
    const { plan } = drag;
    if (plan?.valid) void app.run(() => moveTask(app.taskContext, carried, carrySteps(carried, plan.steps)));
    else if (plan) toast(t("Destino inválido: {0}. A tarefa voltou ao lugar.", [plan.message.toLowerCase()]), { bad: true });
    return true;
  };
  const settle = () => {
    listenPointer(false);
    // Os vizinhos estão afastados para abrir espaço: a animação depois de soltar parte daí.
    refreshFlip();
    if (drag) flipFrom(drag.activeId, document.querySelector<HTMLElement>(".drag-overlay"));
  };
  const onDragEnd = (event: DragEndEvent) => {
    if (event.active.data.current?.sectionId) {
      sectionOrder.finish(event);
      listenPointer(false);
      return;
    }
    const taken = releaseCarry(event.activatorEvent);
    settle();
    const state = drag;
    setDrag(null);
    if (!state || taken) return;
    // Toque prolongado solto sem mover: abre o menu da tarefa em vez de arrastar.
    if (event.activatorEvent.type.startsWith("touch") && Math.hypot(event.delta.x, event.delta.y) <= LONG_PRESS_TOLERANCE) {
      swallowReleaseClick();
      openTaskMenu(state.activeId);
      return;
    }
    if (!state.slot) {
      toast(t("Arraste cancelado — a tarefa voltou ao lugar"));
      return;
    }
    if (!state.plan) return;
    if (!state.plan.valid) {
      toast(t("Destino inválido: {0}. A tarefa voltou ao lugar.", [state.plan.message.toLowerCase()]), { bad: true });
      return;
    }
    void execute(state.activeId, state.plan);
  };
  const onDragCancel = (event: DragCancelEvent) => {
    if (event.active.data.current?.sectionId) {
      sectionOrder.finish();
      listenPointer(false);
      return;
    }
    const taken = releaseCarry(event.activatorEvent, false);
    settle();
    setDrag(null);
    if (taken) return;
    toast(t("Arraste cancelado — a tarefa voltou ao lugar"));
  };

  const indicator = drag?.plan?.indicator;
  const moving = new Set(dragActive && drag?.live ? Array.from(taskBranch(dragActive, tasks), ({ task }) => task.id) : []);
  const movingSection = dragActive?.sectionId;
  // Seção destacada: para onde a tarefa vai quando sai da seção em que está.
  const step = drag?.plan?.valid ? drag.plan.steps[0] : undefined;
  const targetSection = step?.type === "position" && step.sectionId !== movingSection ? step.sectionId : undefined;
  const dropGap = (sectionId: string | null, afterId: string | null) => drag?.live && (
    <DropGap key={`gap:${afterId ?? groupKey(sectionId)}`} height={drag.gap} depth={drag.slot?.depth ?? 0}
      open={!!drag.slot && drag.slot.sectionId === sectionId && drag.slot.afterId === afterId}
      message={drag.plan && !drag.plan.valid ? drag.plan.message : undefined} />
  );
  const renameSection = async (sectionId: string | null, name: string | null) => {
    await app.run(async () => {
      if (sectionId === null) {
        const saved = await api.projects.edit(project.id, project.revision, { defaultSectionName: name });
        query.mutate((current) => current && current.project.revision <= saved.revision
          ? { ...current, project: { ...current.project, ...saved } }
          : current);
      } else {
        const section = page.sections.find((item) => item.id === sectionId);
        if (!section || !name) return;
        const saved = await api.sections.edit(section.id, section.revision, { name });
        query.mutate((current) => current && {
          ...current,
          sections: current.sections.map((item) => item.id === saved.id && item.revision <= saved.revision
            ? { ...item, name: saved.name, revision: saved.revision }
            : item),
        });
      }
    }, { revalidate: refreshProjects });
  };
  const sectionMenu = (sectionId: string): MenuItem[] => {
    const section = page.sections.find((item) => item.id === sectionId)!;
    return [
      { label: t("Editar seção"), icon: <IconEdit />, accelerator: MENU_KEYS.edit, onSelect: () => setSectionToEdit(section) },
      ...sectionOrder.context.items(sectionId),
      "separator",
      { label: t("Excluir seção…"), icon: <IconTrash />, danger: true, accelerator: MENU_KEYS.remove, onSelect: async () => {
        const ok = await app.confirm({
          title: t("Excluir a seção “{0}”?", [section.name]),
          body: section.taskCount
            ? t("{0} {1} para o fim de “{2}”, com subtarefas, etiquetas e estados preservados.", [section.taskCount, section.taskCount === 1 ? t("tarefa vai") : t("tarefas vão"), sectionName(page, null)])
            : t("A seção está vazia."),
          confirmLabel: t("Excluir seção"), danger: true,
        });
        if (ok) await app.run(() => api.sections.remove(section.id, section.revision), { success: t("Seção excluída"), revalidate: refreshProjects });
      } },
    ];
  };

  const projectMenu = (): MenuItem[] => [
    ...(archived ? [] : [{ label: t("Editar projeto"), icon: <IconEdit />, accelerator: MENU_KEYS.edit, onSelect: () => projectDetails.edit(project) }]),
    ...(archived ? [] : [{ label: t("Importar…"), icon: <IconUpload />, accelerator: MENU_KEYS.import, onSelect: () => openImport({ id: project.id, name: project.name }) }]),
    { label: t("Exportar…"), icon: <IconDownload />, accelerator: MENU_KEYS.export, onSelect: () => openExport({ id: project.id, name: project.name, activeCount: project.activeCount }) },
    archived
      ? { label: t("Reativar projeto"), icon: <IconArchive />, accelerator: MENU_KEYS.reopen, onSelect: () => void app.run(() => api.projects.unarchive(project.id, project.revision), { success: t("Projeto reativado"), revalidate: refreshProjects }) }
      : { label: t("Arquivar projeto"), icon: <IconArchive />, accelerator: MENU_KEYS.archive, onSelect: async () => {
        const ok = await app.confirm({
          title: t("Arquivar “{0}”?", [project.name]),
          body: t("O projeto sai das listas, da busca e da agenda, com tarefas e estados guardados. Você pode reativar em Ajustes."),
          confirmLabel: t("Arquivar"),
        });
        if (ok && await app.run(() => api.projects.archive(project.id, project.revision), { success: t("Projeto arquivado"), revalidate: refreshProjects })) router.push("/today");
      } },
    "separator",
    { label: t("Excluir projeto…"), icon: <IconTrash />, danger: true, accelerator: MENU_KEYS.remove,
      onSelect: () => deleteProject(project, { leave: true }) },
  ];

  const renderTask = (task: TaskItem, variant: "row" | "card", depth: number) => (
    <DraggableTask
      key={task.id}
      task={task}
      variant={variant}
      depth={depth}
      disabled={!canDrag || archived || task.status !== "active"}
      portable={!canDrag && !archived}
      hidden={moving.has(task.id)}
      source={drag?.activeId === task.id}
      after={moving.has(task.id) ? null : dropGap(task.sectionId, task.id)}
      actions={actions}
      arrange={archived ? [] : menuActions(page, task.id, tasks)}
      onArrange={(action) => arrange(task.id, action)}
      onKeyArrange={onKeyArrange(task)}
      insert={manual && !archived ? (side) => startCreate(insertKey(side, task.id), insertDefaults(task, side)) : undefined}
      grip={canDrag && !archived && task.status === "active"}
      subtasks={!filter.active && depth < maxOverviewDepth && task.childIds.some((id) => tasks.has(id))
        ? { collapsed: collapsed.has(task.id), toggle: () => toggleCollapsed(task.id) } : undefined}
    />
  );

  const crumb = project.isInbox ? t("Captura e triagem") : <>{t("Meus projetos")}{" "}<span aria-hidden="true">/</span></>;
  const compactTitle = showCompactTitle && (
    <span className="compact-title" aria-hidden={!titleAboveView} data-tooltip={project.isInbox ? t("Entrada") : project.name} onContextMenu={contextMenu.onContextMenu}>
      <Glyph icon={project.icon} style={{ color: project.color ? colorValue(project.color) : tagColor(project.id) }} />
      <span>{project.isInbox ? t("Entrada") : project.name}</span>
    </span>
  );
  const tools = (visible: boolean) => (
    <>
      {visible && viewTools.target}
      {!project.isInbox && <ShareMenu projectId={project.id} archived={archived} sharing={sharing} />}
      {!archived && <ViewMenu view={view} scope={project.isInbox ? "inbox" : "project"} onChange={(patch) => void changeView(patch)} />}
      {!project.isInbox && (
        <MenuButton label={t("Mais ações")} tooltip={t("Mais ações")} title={project.isInbox ? t("Entrada") : project.name} items={projectMenu} contextMenu={visible ? contextMenu : undefined}><IconMore /></MenuButton>
      )}
    </>
  );

  return (
    <>
      <PageHeader crumb={crumb} tools={tools(!mobile)} mobileTools={tools(mobile)} compactTitle={compactTitle}
        mobileTitle={project.isInbox ? t("Entrada") : undefined} back={project.isInbox ? undefined : "/browse"} />
      {importDialog}
      {exportDialog}
      {filter.field(page.tasks.filter(filter.matches).length)}
      {projectDetails.dialog}
      <Dialog open={sectionToEdit !== null} onClose={() => setSectionToEdit(null)} title={t("Editar seção")}>
        {sectionToEdit && <div className="dialog-b">
          <NamedDetailsForm key={sectionToEdit.id} kind="seção" initial={sectionToEdit} inDialog submitLabel={t("Salvar")}
            onCancel={() => setSectionToEdit(null)} onSave={async (details) => {
              if (details.name === sectionToEdit.name && details.description === sectionToEdit.description
                || await app.run(() => api.sections.edit(sectionToEdit.id, sectionToEdit.revision, details), { success: t("Seção atualizada"), revalidate: refreshProjects })) {
                setSectionToEdit(null);
              }
            }} />
        </div>}
      </Dialog>
      <ViewToolsProvider value={viewTools.slot}>
      <div className="project-content" ref={projectContent} data-section-drag={sectionOrder.context.drag || sectionOrder.context.landing ? "" : undefined}>
        <div style={{ padding: "4px 32px 0" }} className="project-head">
          <div className={wide ? "" : "col"}>
            <div className="page-h" onContextMenu={contextMenu.onContextMenu}>
              <ProjectHeading key={project.id} project={project} titleRef={projectTitle} />
              {!project.isInbox && !archived && !sharing?.unavailable && <PublicBadge projectId={project.id} origin={sharing?.origin} />}
            </div>
            <Collapse open={archived} appear={false}>
              <div className="banner warn">
                {t("Projeto arquivado: só leitura. Reative para editar.")}<button type="button" className="btn ghost" style={{ marginLeft: "auto", height: 30, color: "var(--accent-text)" }}
                  onClick={() => void app.run(() => api.projects.unarchive(project.id, project.revision), { success: t("Projeto reativado"), revalidate: refreshProjects })}>{t("Reativar")}</button>
              </div>
            </Collapse>
            <Collapse open={!manual && !archived && !calendar} appear={false}>
              <div className="banner warn">
                <IconBan style={{ width: 16, height: 16, color: "var(--p2)" }} />
                <span style={{ flex: 1 }}>
                  {t("Ordenação por")}{" "}{inSentence(t(SORT_LABEL[view.sortMode]))}{t(": reordenar por posição está desativado para tarefas.")}{board ? t(" Ainda dá para arrastar entre colunas e criar subtarefas.") : t(" Use o menu ⋯ para mudar de seção.")}
                </span>
                <button type="button" className="btn ghost" style={{ height: 30, color: "var(--accent-text)" }} onClick={() => void changeView({ sortMode: "manual" })}>
                  {t("Voltar a Manual")}</button>
              </div>
            </Collapse>
          </div>
        </div>
        {calendar && <ProjectCalendar page={page} actions={actions} archived={archived} mobile={mobile} />}
        {!calendar && <SectionOrderProvider value={sectionOrder.context}>
        <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove}
          onDragOver={(event) => { if (lastMove.current) onDragMove(event); }}
          autoScroll={{ threshold: { x: 0.1, y: 0.1 }, acceleration: 8, layoutShiftCompensation: false,
            canScroll: (element) => !isColumnBody(element) }}
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          onDragEnd={onDragEnd} onDragCancel={onDragCancel}
          accessibility={{ screenReaderInstructions: { draggable: t("Para mover sem arrastar, use Alt e as setas ou o menu de ações da tarefa.") } }}>
          {table ? (
            <TableLayout page={page} filtering={filter.active} filterEmpty={filter.active && filter.empty} actions={actions} archived={archived}
              collapsedSections={shownCollapsedSections} onToggleSection={filter.active ? undefined : toggleSection} arrangement={manual && !archived ? {
              sourceId: drag?.activeId, dragging: drag?.live ?? false, moving, dropGap, onKeyArrange, onArrange: arrange,
              menuItems: (task) => menuActions(page, task.id, tasks),
            } : undefined} />
          ) : board
            ? <BoardLayout page={page} collapsed={collapsed} tasks={tasks} renderTask={renderTask} indicator={indicator} targetSection={targetSection}
              dropGap={dropGap} mobile={mobile} sectionMenu={sectionMenu} renameSection={renameSection} archived={archived}
              filtering={filter.active} filterEmpty={filter.active && filter.empty} />
            : <ListLayout page={page} collapsed={collapsed} collapsedSections={shownCollapsedSections} onToggleSection={filter.active ? undefined : toggleSection}
              filtering={filter.active} filterEmpty={filter.active && filter.empty} tasks={tasks} renderTask={renderTask} indicator={indicator} targetSection={targetSection}
              dropGap={dropGap} dragging={drag?.live ?? false} sectionMenu={sectionMenu} renameSection={renameSection} archived={archived} />}
          <DragOverlay dropAnimation={null} style={{ pointerEvents: "none" }}>
            {sectionOrder.preview ? (
              <div className="drag-overlay section-preview" aria-hidden="true"><IconGrip /><span>{sectionOrder.preview.name}</span></div>
            ) : dragActive && (
              <div className="drag-overlay" style={{ width: board ? 280 : table ? 320 : undefined }}>
                <TaskRow task={dragActive} actions={actions} variant={board ? "card" : "row"} noMenu extraClass="is-dragging" style={{ paddingLeft: 10 }} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
        </SectionOrderProvider>}
      </div>
      </ViewToolsProvider>
      {actions.moveDialog}
    </>
  );
}

/** Selo "Público" ao lado da contagem enquanto o link de compartilhamento está ativo. */
function PublicBadge({ projectId, origin }: { projectId: string; origin?: string }) {
  const t = useT();
  const share = useProjectShare(projectId, true, origin);
  if (!share.data?.enabled) return null;
  return <span className="pub-badge"><IconGlobe />{t("Público")}</span>;
}

/** Onde a tarefa criada por "Adicionar tarefa acima/abaixo" entra: mesmo grupo, ao lado da tarefa. */
function insertDefaults(task: TaskItem, side: InsertSide) {
  return {
    projectId: task.projectId, sectionId: task.sectionId, parentId: task.parentId,
    ...(side === "above" ? { beforeId: task.id } : { afterId: task.id }),
  };
}

/** Editor de "Adicionar tarefa abaixo"; numa tarefa com subtarefas na lista, aparece depois delas. */
function BelowSlot({ task, depth }: { task: TaskItem; depth: number }) {
  return <CreateSlot slot={insertKey("below", task.id)} defaults={insertDefaults(task, "below")} depth={depth} />;
}

function DraggableTask({
  task, variant, depth, disabled, portable, hidden, source, after, actions, arrange, onArrange, onKeyArrange, insert, grip, subtasks,
}: {
  task: TaskItem;
  variant: "row" | "card";
  depth: number;
  disabled: boolean;
  /** Sem arraste na ordenação automática, a tarefa ainda pode ir para o menu lateral. */
  portable: boolean;
  /** Linha do ramo em arraste: sai do fluxo enquanto o espaço aberto mostra onde vai cair. */
  hidden: boolean;
  /** Linha que começou o arraste: esmaecida até sair do fluxo no primeiro movimento. */
  source: boolean;
  /** Espaço que se abre logo depois desta linha durante o arraste. */
  after: ReactNode;
  actions: ReturnType<typeof useTaskActions>;
  arrange: ArrangeItem[];
  onArrange: (action: ArrangeItem["action"]) => void;
  onKeyArrange: (event: KeyboardEvent<HTMLDivElement>) => void;
  insert?: (side: InsertSide) => void;
  grip: boolean;
  subtasks?: SubtaskToggle;
}) {
  // Em edição a linha vira formulário: arrastar a partir dos campos selecionaria texto e moveria a tarefa.
  const editing = useEditorOpen(editKey(task));
  const temporary = isTemporaryTask(task.id);
  const draggable = useDraggable({ id: task.id, disabled: disabled || editing || temporary });
  return (
    <Fragment>
      <CreateSlot slot={insertKey("above", task.id)} defaults={insertDefaults(task, "above")} depth={depth} />
      <TaskRow
        ref={draggable.setNodeRef}
        task={task}
        actions={actions}
        variant={variant}
        depth={depth}
        showMoreSubtasks={depth === maxOverviewDepth && task.childIds.length > 0}
        extraClass={hidden ? "drag-hidden" : source ? "drag-src" : ""}
        arrange={arrange}
        onArrange={onArrange}
        onKeyArrange={onKeyArrange}
        insert={insert}
        grip={grip && !editing}
        subtasks={subtasks}
        longPressMenu={disabled || editing || temporary}
        carry={portable && !editing}
        {...draggable.attributes}
        {...draggable.listeners}
        role={undefined}
        tabIndex={undefined}
        aria-disabled={undefined}
        aria-pressed={undefined}
        aria-roledescription={undefined}
        aria-describedby={undefined}
        style={{ touchAction: disabled ? undefined : "manipulation" }}
      />
      {after}
    </Fragment>
  );
}

/** Espaço entre linhas que se abre, com animação, onde a tarefa arrastada vai cair; a barra mostra o nível. */
function DropGap({ open, height, depth, message }: { open: boolean; height: number; depth: number; message?: string }) {
  return (
    <div className="drop-gap" data-open={open ? "" : undefined} style={{ "--drop-gap": `${height}px` } as CSSProperties} aria-hidden="true">
      <div className={`ins task-tree-inset${message ? " bad" : ""}`} style={{ "--task-depth": depth } as CSSProperties} />
      {open && message && <span className="bad-tag"><IconBan />{message}</span>}
    </div>
  );
}

function GroupDrop({ sectionId, className, children, label, board = false, id, hidden }: {
  sectionId: string | null; className: string; children: ReactNode; label: string; board?: boolean; id?: string; hidden?: boolean;
}) {
  const drop = useTaskGroupDrop(sectionId);
  const source = useDraggedSection() === sectionId;
  const landing = useLandingSection() === sectionId;
  return (
    <section {...drop} id={id} hidden={hidden} className={className} data-section-source={source || undefined} data-section-landing={landing || undefined}
      aria-label={label} inert={source} aria-hidden={source || undefined}>
      {!board && sectionId !== null ? <SectionContents collapsed={source}>{children}</SectionContents> : children}
    </section>
  );
}

type LayoutProps = {
  page: ProjectPage;
  collapsed: ReadonlySet<string>;
  tasks: Map<string, TaskItem>;
  renderTask: (task: TaskItem, variant: "row" | "card", depth: number) => ReactNode;
  indicator: Plan["indicator"] | undefined;
  /** Seção que recebe a tarefa arrastada de outra seção. */
  targetSection: string | null | undefined;
  /** Espaço do arraste logo depois de `afterId` (ou no topo da seção, com `null`). */
  dropGap: (sectionId: string | null, afterId: string | null) => ReactNode;
  sectionMenu: (sectionId: string) => MenuItem[];
  renameSection: (sectionId: string | null, name: string | null) => Promise<void>;
  archived: boolean;
};

function rowsOf(page: ProjectPage, tasks: Map<string, TaskItem>, sectionId: string | null) {
  const roots = (page.groups.find((group) => group.sectionId === sectionId)?.rootIds ?? [])
    .map((id) => tasks.get(id)).filter((task): task is TaskItem => !!task);
  return { active: roots.filter((task) => task.status === "active"), done: roots.filter((task) => task.status === "completed") };
}

function renderTaskBlock(
  task: TaskItem, variant: "row" | "card", tasks: LayoutProps["tasks"], renderTask: LayoutProps["renderTask"],
  collapsed: ReadonlySet<string>, depth = 0,
): ReactNode[] {
  return [
    renderTask(task, variant, depth),
    ...(depth < maxOverviewDepth && !collapsed.has(task.id) ? task.childIds.flatMap((id) => {
      const child = tasks.get(id);
      return child ? renderTaskBlock(child, variant, tasks, renderTask, collapsed, depth + 1) : [];
    }) : []),
    <BelowSlot key={`below:${task.id}`} task={task} depth={depth} />,
  ];
}

type ProjectHeadingField = keyof NamedDetails;

function ProjectHeading({ project, titleRef }: { project: ProjectPage["project"]; titleRef: Ref<HTMLDivElement> }) {
  const t = useT();
  const app = useApp();
  const [editing, setEditing] = useState<{ field: ProjectHeadingField; initial: string; value: string } | null>(null);
  const descriptionInput = useAutoGrow(editing?.field === "description" ? editing.value : "");
  const invalidDescription = editing?.field === "description" && editing.value !== editing.initial
    && !projectDescription.safeParse(editing.value).success;
  const [pending, setPending] = useState<Partial<Record<ProjectHeadingField, { value: string }>>>({});
  const queue = useRef(Promise.resolve(project.revision));
  const titleButton = useRef<HTMLButtonElement>(null);
  const descriptionButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<ProjectHeadingField | null>(null);
  useEffect(() => {
    if (editing || !returnFocus.current) return;
    (returnFocus.current === "name" ? titleButton : descriptionButton).current?.focus();
    returnFocus.current = null;
  }, [editing]);

  if (project.isInbox || project.status === "archived") {
    return <>
      <div ref={titleRef}>{project.isInbox
        ? <h1 className="title nav-title"><IconInbox />{t("Entrada")}</h1>
        : <h1 className="title nav-title project-title-static">
          <Glyph icon={project.icon} style={{ color: project.color ? colorValue(project.color) : tagColor(project.id) }} />{project.name}
        </h1>}</div>
      {!project.isInbox && project.description && <p className="project-description">{project.description}</p>}
    </>;
  }

  const displayValue = (field: ProjectHeadingField) => pending[field]?.value ?? project[field];
  const openEditor = (field: ProjectHeadingField) => {
    const value = displayValue(field);
    setEditing({ field, initial: value, value });
  };
  /** Título, descrição, ícone e cor são gravados em fila, cada um com a revisão deixada pelo anterior. */
  const save = (patch: Partial<ProjectDetails>) => {
    const key = `project:${project.id}`;
    queue.current = queue.current.then(async (lastRevision) => {
      const revision = Math.max(lastRevision, getQueryData<ProjectPage>(key)?.project.revision ?? project.revision);
      const saved = await app.run(async () => {
        const saved = await api.projects.edit(project.id, revision, patch);
        applySavedProject(saved);
        return saved;
      }, { revalidate: refreshProjects });
      return saved?.revision ?? revision;
    });
    return queue.current;
  };
  const commit = () => {
    if (!editing || invalidDescription) return;
    setEditing(null);
    const { field, initial } = editing;
    const value = field === "name" ? editing.value.trim() : editing.value;
    if (value === initial || (field === "name" && !value)) return;

    const change = { value };
    setPending((current) => ({ ...current, [field]: change }));
    void save({ [field]: value }).then(() => {
      setPending((current) => current[field] === change ? { ...current, [field]: undefined } : current);
    });
  };
  const restyle = (style: Partial<ProjectStyle>) => void restyleProject(project.id, style, () => save(style));
  const editorProps = editing && {
    value: editing.value,
    autoFocus: true,
    onBlur: commit,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setEditing({ ...editing, value: event.target.value });
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        returnFocus.current = editing.field;
        setEditing(null);
      } else if (event.key === "Enter" && (editing.field === "name" || !event.shiftKey)) {
        event.preventDefault();
        if (invalidDescription) return;
        returnFocus.current = editing.field;
        event.currentTarget.blur();
      }
    },
  };
  const name = displayValue("name");
  const description = displayValue("description");
  return (
    <div className="project-heading-fields">
      <div ref={titleRef} className="project-title-row">
        <ProjectStyleButton projectId={project.id} color={project.color} icon={project.icon} onChange={restyle} />
        <div className="project-title-text">
          <h1 className={editing?.field === "name" ? "sr-only" : "title"}>
            {editing?.field === "name" ? name : (
              <button type="button" className="project-heading-field" ref={titleButton} onClick={() => openEditor("name")}
                aria-description={t("Editar título do projeto")}>
                {name}
              </button>
            )}
          </h1>
          {editing?.field === "name" && <input {...editorProps} ref={sidewaysScroll} className="project-heading-field project-heading-input title"
            aria-label={t("Nome do projeto")} maxLength={120} />}
        </div>
      </div>
      {editing?.field === "description" ? (
        <>
          <textarea {...editorProps} ref={descriptionInput} className="project-heading-field project-heading-input project-description"
            aria-label={t("Descrição do projeto")} aria-invalid={invalidDescription || undefined}
            placeholder={t("Adicionar uma descrição")} enterKeyHint="done" rows={1} />
          {invalidDescription && <p className="hint" role="status">{t("A descrição atingiu o limite de {0} caracteres.", [PROJECT_DESCRIPTION_LIMIT])}</p>}
        </>
      ) : (
        <button type="button" className="project-heading-field project-description" ref={descriptionButton}
          onClick={() => openEditor("description")} aria-label={description ? t("Editar descrição do projeto") : undefined}>
          {description || t("Adicionar uma descrição")}
        </button>
      )}
    </div>
  );
}

function SectionTitle({ sectionId, name, archived, renameSection }: {
  sectionId: string | null; name: string | null; archived: boolean; renameSection: LayoutProps["renameSection"];
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const title = name ?? t(unnamedColumnTitle);

  useEffect(() => {
    if (draft !== null || !returnFocus.current) return;
    button.current?.focus();
    returnFocus.current = false;
  }, [draft]);

  if (archived) return <span>{title}</span>;
  if (draft === null) {
    return <button type="button" className="section-title" ref={button} onClick={() => setDraft(name ?? "")}
      aria-description={t("Editar nome da seção")}>{title}</button>;
  }

  const commit = async () => {
    if (saving) return;
    const next = draft.trim() || (sectionId === null ? null : name);
    if (next !== name) {
      setSaving(true);
      await renameSection(sectionId, next);
      setSaving(false);
    }
    setDraft(null);
  };

  return <input ref={sidewaysScroll} className="section-title section-title-input" aria-label={t("Nome da seção")} autoFocus
    maxLength={120} value={draft} readOnly={saving} placeholder={name === null ? t(unnamedColumnTitle) : undefined}
    onChange={(event) => setDraft(event.target.value)} onBlur={() => {
      returnFocus.current = false;
      void commit();
    }} onKeyDown={(event) => {
      if (saving || event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        returnFocus.current = true;
        setDraft(null);
      } else if (event.key === "Enter") {
        event.preventDefault();
        returnFocus.current = true;
        void commit();
      }
    }} />;
}

function SectionHeader({ sectionId, name, count, archived, renameSection, sectionMenu, board, collapsed = false, onToggle }:
  Pick<LayoutProps, "archived" | "renameSection" | "sectionMenu"> & {
    sectionId: string | null; name: string | null; count: number; board?: boolean;
    collapsed?: boolean; onToggle?: () => void;
  }) {
  const t = useT();
  const showMenu = sectionId !== null && !archived;
  const contextMenu = useContextMenu(showMenu);
  const title = name ?? t(unnamedColumnTitle);
  return (
    <div className={board ? "col-h" : "sec-h"} data-flip={`sec:${sectionId ?? "none"}`}
      style={name === null ? { color: "var(--text-2)" } : undefined} onContextMenu={contextMenu.onContextMenu}>
      <span className="sec-pill">
        <SectionGrip id={sectionId} title={title} />
        {onToggle && <SectionCollapseButton collapsed={collapsed} onToggle={onToggle} />}
        <SectionTitle sectionId={sectionId} name={name} archived={archived} renameSection={renameSection} />
        <span className="count">{count}</span>
      </span>
      {showMenu && (
        <MenuButton label={t("Ações da seção {0}", [title])} title={title} items={() => sectionMenu(sectionId)} contextMenu={contextMenu}><IconMore /></MenuButton>
      )}
    </div>
  );
}

function ListLayout({ page, collapsed, collapsedSections, onToggleSection, filtering, filterEmpty, tasks, renderTask, targetSection, dropGap, dragging, sectionMenu, renameSection, archived }: LayoutProps & {
  collapsedSections: ReadonlySet<string>;
  onToggleSection?: (sectionId: string | null) => void;
  dragging: boolean;
  /** Com o filtro da tela em uso, as seções sem tarefas somem. */
  filtering: boolean;
  /** Com o filtro da tela em uso: o aviso de que nada foi encontrado. */
  filterEmpty: ReactNode;
}) {
  const t = useT();
  const app = useApp();
  const [adding, setAdding] = useState<string | null | undefined>(undefined);
  const { project } = page;
  const block = (task: TaskItem) => renderTaskBlock(task, "row", tasks, renderTask, collapsed);
  const activeCounts = new Map<string | null, number>();
  for (const task of tasks.values()) {
    if (task.status === "active") activeCounts.set(task.sectionId, (activeCounts.get(task.sectionId) ?? 0) + 1);
  }

  const createSection = async (afterSectionId: string | null, details: NamedDetails) => {
    const anchor = afterSectionId ? { afterSectionId } : page.sections[0] ? { beforeSectionId: page.sections[0].id } : {};
    if (await app.run(() => api.sections.create(project.id, details, anchor), { success: t("Seção “{0}” criada", [details.name]), revalidate: (cached) => cached === `project:${project.id}` })) {
      setAdding(undefined);
    }
  };

  return (
    <div className="content">
      <div className="col">
        {page.groups.map((group) => {
          const { active, done } = rowsOf(page, tasks, group.sectionId);
          const over = targetSection === group.sectionId;
          const section = page.sections.find((item) => item.id === group.sectionId);
          const title = section?.name ?? project.defaultSectionName;
          const hasHeader = !project.isInbox && !!title;
          const sectionCollapsed = hasHeader && collapsedSections.has(groupKey(group.sectionId));
          // Só abre a seção vazia depois que a prévia mediu a linha de origem.
          if (group.sectionId === null && !title && !project.isInbox && !dragging && page.sections.length
            && !active.length && !done.length) {
            return <GroupDrop key="none" sectionId={null} className="list-group" label={t("Tarefas do projeto")}><span /></GroupDrop>;
          }
          const content = (
            <>
              {section?.description && <p className="section-description">{section.description}</p>}
              <div className="task-card">
                {!sectionCollapsed && dropGap(group.sectionId, null)}
                {active.flatMap(block)}
                {!archived && (
                  <AddTaskSlot slot={`add:${project.id}:${group.sectionId ?? "none"}`} defaults={{ projectId: project.id, sectionId: group.sectionId }}>
                    {(start) => (
                      <button type="button" className="add-task" data-flip={`add:${group.sectionId ?? "none"}`} onClick={start}>
                        <span className="plus"><IconPlus /></span>{t("Adicionar tarefa")}</button>
                    )}
                  </AddTaskSlot>
                )}
              </div>
              {done.length > 0 && (
                <>
                  <div className="sec-h" data-flip={`done:${group.sectionId ?? "none"}`} style={{ color: "var(--text-2)", fontSize: ".8125rem", paddingTop: 12 }}>{t("Concluídas")}<span className="count">{done.length}</span></div>
                  <div className="task-card">{done.flatMap(block)}</div>
                </>
              )}
              {!project.isInbox && !archived && (
                adding === group.sectionId
                  ? <NamedDetailsForm kind="seção" submitLabel={t("Adicionar seção")} onCancel={() => setAdding(undefined)}
                    onSave={(details) => createSection(group.sectionId, details)} />
                  : (
                    <div className="add-sec-zone desktop-only" data-flip={`add-sec:${group.sectionId ?? "none"}`}>
                      <button type="button" className="add-sec" onClick={() => setAdding(group.sectionId)}>{t("Adicionar seção")}</button>
                    </div>
                  )
              )}
            </>
          );
          return (
            <Fragment key={group.sectionId ?? "none"}>
              {group.sectionId !== null && (!filtering || active.length > 0 || done.length > 0) && <SectionDropGap before={group.sectionId} />}
              <GroupDrop sectionId={group.sectionId} label={title ?? (project.isInbox ? t("Entrada") : t("Tarefas do projeto"))}
                className={`list-group${over ? " over" : ""}`} hidden={filtering && !active.length && !done.length}>
                {hasHeader ? (
                  <SectionHeader sectionId={group.sectionId} name={title} count={activeCounts.get(group.sectionId) ?? 0}
                    archived={archived} renameSection={renameSection} sectionMenu={sectionMenu}
                    collapsed={sectionCollapsed} onToggle={onToggleSection && (() => onToggleSection(group.sectionId))} />
                ) : <div style={{ height: 10 }} />}
                {sectionCollapsed && dropGap(group.sectionId, null)}
                {hasHeader ? <SectionContents collapsed={sectionCollapsed}>{content}</SectionContents> : content}
              </GroupDrop>
            </Fragment>
          );
        })}
        <SectionDropGap before={null} />
        {!project.isInbox && !archived && (
          <div className="mobile-only" style={{ paddingTop: 12 }}>
            {adding === "end"
              ? <NamedDetailsForm kind="seção" submitLabel={t("Adicionar seção")} onCancel={() => setAdding(undefined)}
                onSave={(details) => createSection(page.sections.at(-1)?.id ?? null, details)} />
              : <button type="button" className="add-sec-m" onClick={() => setAdding("end")}><IconPlus className="plus" />{t("Adicionar seção")}</button>}
          </div>
        )}
        {page.tasks.length === 0 && (filterEmpty ||
          <ProjectEmptyState projectId={project.id} isInbox={project.isInbox} />
        )}
      </div>
    </div>
  );
}

function BoardLayout({ page, collapsed, tasks, renderTask, indicator, targetSection, dropGap, sectionMenu, renameSection, archived, mobile, filtering, filterEmpty }: LayoutProps & {
  mobile: boolean;
  /** Com o filtro da tela em uso, as colunas sem tarefas somem. */
  filtering: boolean;
  /** Com o filtro da tela em uso: o aviso de que nada foi encontrado. */
  filterEmpty: ReactNode;
}) {
  const t = useT();
  const app = useApp();
  const [adding, setAdding] = useState(false);
  const { project } = page;
  const block = (task: TaskItem) => renderTaskBlock(task, "card", tasks, renderTask, collapsed);
  const columnName = (sectionId: string | null) =>
    sectionId === null ? project.defaultSectionName : sectionName(page, sectionId);
  const scrollTo = (sectionId: string | null) => {
    const column = document.getElementById(`col-${sectionId ?? "none"}`);
    const board = column?.parentElement;
    if (!column || !board) return;
    const padding = Number.parseFloat(getComputedStyle(board).scrollPaddingInlineStart) || 0;
    board.scrollTo({
      left: board.scrollLeft + column.getBoundingClientRect().left - board.getBoundingClientRect().left - padding,
      behavior: motionMs("base") ? "smooth" : "instant",
    });
  };
  const createSection = async (details: NamedDetails) => {
    if (await app.run(() => api.sections.create(project.id, details), { success: t("Seção “{0}” criada", [details.name]), revalidate: (cached) => cached === `project:${project.id}` })) {
      setAdding(false);
    }
  };
  const shown = new Set(boardColumns(page, filtering));
  return (
    <>
      {mobile && (
        <div className="col-tabs" role="tablist" aria-label={t("Colunas")}>
          {page.groups.filter((group) => shown.has(group.sectionId)).map((group) => {
            const { active } = rowsOf(page, tasks, group.sectionId);
            return (
              <button key={group.sectionId ?? "none"} type="button" role="tab" aria-selected={false} className="pill" onClick={() => scrollTo(group.sectionId)}>
                {columnName(group.sectionId) ?? t(unnamedColumnTitle)} · {active.length}
              </button>
            );
          })}
        </div>
      )}
      <BoardFrame>
        {page.groups.map((group) => {
          const { active, done } = rowsOf(page, tasks, group.sectionId);
          const name = columnName(group.sectionId);
          const title = name ?? t(unnamedColumnTitle);
          const description = page.sections.find((section) => section.id === group.sectionId)?.description;
          const target = targetSection === group.sectionId;
          // Na ordenação automática não há posição para mostrar: o aviso diz só a coluna.
          const columnDrop = target && indicator?.type === "group";
          return (
            <Fragment key={group.sectionId ?? "none"}>
              {group.sectionId !== null && shown.has(group.sectionId) && <SectionDropGap before={group.sectionId} horizontal />}
              <GroupDrop sectionId={group.sectionId} board label={t("Coluna {0}", [title])} id={`col-${group.sectionId ?? "none"}`}
                className={`column${target ? " target" : ""}`} hidden={!shown.has(group.sectionId)}>
                <SectionHeader board sectionId={group.sectionId} name={name} count={active.length}
                  archived={archived} renameSection={renameSection} sectionMenu={sectionMenu} />
                <div className="col-body" onScroll={markColumnScroll}>
                  {description && <p className="section-description">{description}</p>}
                  {dropGap(group.sectionId, null)}
                  {active.flatMap(block)}
                  {columnDrop && <div className="slot column-drop">{t("Soltar aqui muda para")}{" "}{title}</div>}
                  {!archived && (
                    <AddTaskSlot slot={`add:${project.id}:${group.sectionId ?? "none"}`} defaults={{ projectId: project.id, sectionId: group.sectionId }}>
                      {(start) => (
                        <button type="button" className="col-add" data-flip={`col-add:${group.sectionId ?? "none"}`} onClick={start}>
                          <IconPlus className="plus" />{t("Adicionar tarefa")}</button>
                      )}
                    </AddTaskSlot>
                  )}
                  {done.length > 0 && (
                    <>
                      <div className="sub" data-flip={`col-done:${group.sectionId ?? "none"}`} style={{ padding: "10px 6px 6px", fontWeight: 600 }}>{t("Concluídas ·")}{" "}{done.length}</div>
                      {done.flatMap(block)}
                    </>
                  )}
                </div>
              </GroupDrop>
            </Fragment>
          );
        })}
        <SectionDropGap before={null} horizontal />
        {filterEmpty && !shown.size && <div className="board-empty">{filterEmpty}</div>}
        {!archived && !filtering && (adding ? (
          <div className="col-new-editor">
            <NamedDetailsForm kind="seção" submitLabel={t("Adicionar seção")} onCancel={() => setAdding(false)} onSave={createSection} />
          </div>
        ) : (
          <button type="button" className="col-new" onClick={() => setAdding(true)}>
            <IconPlus style={{ color: "var(--accent-text)" }} />{t("Adicionar seção")}</button>
        ))}
      </BoardFrame>
    </>
  );
}
