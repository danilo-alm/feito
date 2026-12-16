import { Button } from "@expo/ui/swift-ui";
import type { NativeStackHeaderItem } from "@react-navigation/native-stack";
import { Children, Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Reanimated, { cancelAnimation, Easing, FadeOut, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import type { Activity, ProjectPage, ProjectView, Section, SortMode } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { boardColumns, sectionName, taskMap } from "@feito/ui/client/tree";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../routes";
import { GlassMenuButton } from "../ui/glass";
import { useManualOrder } from "../ui/manual-order";
import { ProjectCalendar } from "../ui/project-calendar";
import { ShareSheet } from "../ui/share-sheet";
import { useT } from "../ui/i18n";
import { EmptyState, Page, usePageScroll } from "../ui/page";
import { confirm, prompt } from "../ui/prompt";
import { TaskDragProvider } from "../ui/task-drag";
import { TaskGroup } from "../ui/task-group";
import { TaskRowPreview } from "../ui/task-row";
import { Text } from "../ui/text";
import { fonts, useColors } from "../ui/theme";

const taskLists = /^(project|task|today|upcoming|label|search|history):/;
export const refreshProjects = (key: string) => key === "nav" || key === "archived" || key === "labels" || taskLists.test(key);

const LAYOUTS: { layout: ProjectView["layout"]; label: string; icon: "list.bullet" | "rectangle.split.3x1" | "calendar" }[] = [
  { layout: "list", label: "Lista", icon: "list.bullet" },
  { layout: "board", label: "Painel", icon: "rectangle.split.3x1" },
  { layout: "calendar", label: "Calendário", icon: "calendar" },
];

const SORTS: { mode: SortMode; label: string; icon: "hand.draw" | "calendar" | "flag" }[] = [
  { mode: "manual", label: "Manual", icon: "hand.draw" },
  { mode: "date", label: "Data", icon: "calendar" },
  { mode: "priority", label: "Prioridade", icon: "flag" },
];

/** A project in List or Board, with its sections. The Inbox is a project too. */
export function ProjectScreen({ route }: { route: { params: { id: string } } }) {
  return <ProjectContent id={route.params.id} />;
}

export function ProjectContent({ id }: { id: string }) {
  const app = useApp();
  const t = useT();
  const order = useManualOrder();
  const colors = useColors();
  const stack = useStack();
  const open = useOpenTask();
  const key = `project:${id}`;
  const query = useQuery<ProjectPage>(key, () => api.projects.get(id));
  const page = query.data?.project.id === id ? query.data : undefined;
  const project = page?.project;
  const archived = project?.status === "archived";
  const board = project?.view.layout === "board";
  const calendar = project?.view.layout === "calendar";
  const [dragging, setDragging] = useState(false);
  const [sharing, setSharing] = useState(false);

  async function changeView(patch: Partial<ProjectView>) {
    query.mutate((current) => current && { ...current, project: { ...current.project, view: { ...current.project.view, ...patch } } });
    await app.run(() => api.projects.setView(id, patch), { revalidate: (cached) => cached === key });
  }

  async function addSection() {
    if (!project) return;
    const name = await prompt(t("Nova seção"), t("Adicionar"));
    if (name) await app.run(() => api.sections.create(project.id, { name, description: "" }),
      { success: t("Seção “{0}” criada", [name]), revalidate: (cached) => cached === key });
  }

  async function rename() {
    if (!project) return;
    const name = await prompt(t("Renomear projeto"), t("Salvar"), project.name);
    if (!name || name === project.name) return;
    const saved = await app.run(() => api.projects.edit(project.id, project.revision, { name }),
      { success: t("Projeto atualizado"), revalidate: refreshProjects });
    if (saved) stack.setParams({ name: saved.name } as never);
  }

  /** The description under the title, as the web's `.project-heading-field`: one tap edits it. */
  async function editDescription() {
    if (!project) return;
    const value = await prompt(t("Descrição do projeto"), t("Salvar"), project.description);
    const description = value ?? "";
    if (value === null && !project.description) return;
    if (description === project.description) return;
    await app.run(() => api.projects.edit(project.id, project.revision, { description }),
      { success: t("Projeto atualizado"), revalidate: refreshProjects });
  }

  async function archive() {
    if (!project) return;
    const ok = await confirm(t("Arquivar “{0}”?", [project.name]), t("O projeto sai da navegação, mas as tarefas ficam guardadas."), t("Arquivar"));
    if (ok && await app.run(() => api.projects.archive(project.id, project.revision), { success: t("Projeto arquivado"), revalidate: refreshProjects })) {
      stack.goBack();
    }
  }

  async function remove() {
    if (!project) return;
    const open = project.activeCount;
    const ok = await confirm(t("Excluir “{0}”?", [project.name]), open === 0
      ? t("As tarefas concluídas vão junto, com comentários e anexos, e os subprojetos sobem para o topo. Não dá para desfazer.")
      : open === 1
        ? t("A tarefa aberta do projeto vai junto, com as concluídas, comentários e anexos. Não dá para desfazer. Para guardar as tarefas, arquive o projeto.")
        : t("As {0} tarefas abertas do projeto vão junto, com as concluídas, comentários e anexos. Não dá para desfazer. Para guardar as tarefas, arquive o projeto.", [String(open)]),
      t("Excluir projeto"), true);
    if (ok && await app.run(() => api.projects.remove(project.id, project.revision, open > 0).then(() => true),
      { success: t("Projeto excluído"), revalidate: refreshProjects })) stack.goBack();
  }

  useLayoutEffect(() => {
    if (!project) return;
    const view = project.view;
    const parentName = app.nav?.projects.find((item) => item.id === app.nav?.projects.find((own) => own.id === project.id)?.parentId)?.name;
    // As in the web's project header: the view menu, then the project's own actions under ⋯.
    const viewMenu: NativeStackHeaderItem = {
      type: "menu", label: t("Visualização"), icon: { type: "sfSymbol", name: board ? "rectangle.split.3x1" : calendar ? "calendar" : "list.bullet" },
      menu: {
        items: [
          ...project.isInbox ? [] : [{
            type: "submenu" as const, label: t("Layout"), inline: true, items: [
              // Tabela stays off the phone, as on the web.
              ...LAYOUTS.map(({ layout, label, icon }) => ({
                type: "action" as const, label: t(label), icon: { type: "sfSymbol" as const, name: icon },
                state: view.layout === layout ? "on" as const : "off" as const, onPress: () => void changeView({ layout }),
              })),
            ],
          }],
          {
            type: "submenu", label: t("Ordenar por"), icon: { type: "sfSymbol", name: "arrow.up.arrow.down" }, items: SORTS.map(({ mode, label, icon }) => ({
              type: "action" as const, label: t(label), icon: { type: "sfSymbol" as const, name: icon },
              state: view.sortMode === mode ? "on" as const : "off" as const, onPress: () => void changeView({ sortMode: mode }),
            })),
          },
          {
            type: "action", label: t("Mostrar concluídas"), icon: { type: "sfSymbol", name: "checkmark.circle" },
            state: view.showCompleted ? "on" : "off", onPress: () => void changeView({ showCompleted: !view.showCompleted }),
          },
        ],
      },
    };
    const moreMenu: NativeStackHeaderItem = {
      type: "menu", label: t("Mais ações"), icon: { type: "sfSymbol", name: "ellipsis" },
      menu: {
        items: [
          ...archived ? [] : [
            { type: "action" as const, label: t("Compartilhar"), icon: { type: "sfSymbol" as const, name: "square.and.arrow.up" as const }, onPress: () => setSharing(true) },
            { type: "action" as const, label: t("Nova seção"), icon: { type: "sfSymbol" as const, name: "rectangle.stack.badge.plus" as const }, onPress: () => void addSection() },
          ],
          { type: "action", label: t("Renomear projeto"), icon: { type: "sfSymbol", name: "pencil" }, onPress: () => void rename() },
          // Moving without dragging, as the web's project menu: Navegar also takes a hold and a drag.
          ...archived ? [] : [{
            type: "submenu" as const, label: t("Mover"), icon: { type: "sfSymbol" as const, name: "arrow.up.arrow.down" as const },
            items: ([
              ["up", t("Mover para cima"), "arrow.up"], ["down", t("Mover para baixo"), "arrow.down"],
              ["in", t("Tornar subprojeto do anterior"), "arrow.turn.down.right"],
              ...parentName ? [["out", t("Tirar de “{0}”", [parentName]), "arrow.turn.up.left"] as const] : [],
            ] as const).map(([step, label, icon]) => {
              const move = order.projectStep(project.id, step);
              return { type: "action" as const, label, icon: { type: "sfSymbol" as const, name: icon }, disabled: !move, onPress: () => move?.() };
            }),
          }],
          archived
            ? { type: "action", label: t("Reativar projeto"), icon: { type: "sfSymbol", name: "archivebox" },
              onPress: () => void app.run(() => api.projects.unarchive(project.id, project.revision), { success: t("Projeto reativado"), revalidate: refreshProjects }) }
            : { type: "action", label: t("Arquivar projeto"), icon: { type: "sfSymbol", name: "archivebox" }, onPress: () => void archive() },
          { type: "action", label: t("Excluir projeto"), icon: { type: "sfSymbol", name: "trash" }, destructive: true, onPress: () => void remove() },
        ],
      },
    };
    // The inbox's ⋯ has only the new section, as the web shows no project actions there.
    const inboxMore: NativeStackHeaderItem = {
      type: "menu", label: t("Mais ações"), icon: { type: "sfSymbol", name: "ellipsis" },
      menu: { items: [{ type: "action", label: t("Nova seção"), icon: { type: "sfSymbol", name: "rectangle.stack.badge.plus" }, onPress: () => void addSection() }] },
    };
    const items: NativeStackHeaderItem[] = project.isInbox ? [viewMenu, inboxMore] : archived ? [moreMenu] : [viewMenu, moreMenu];
    stack.setOptions({ unstable_headerRightItems: () => items });
  });

  if (!page) {
    return (
      <Page>
        {query.error
          ? <EmptyState image="connection" title={t("Não foi possível carregar.")}>{t("Puxe para tentar de novo.")}</EmptyState>
          : <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />}
      </Page>
    );
  }

  const tasks = taskMap(page);
  const add = (sectionId: string | null) => archived ? undefined
    : () => app.openSheet({ mode: "create", defaults: { projectId: page.project.id, sectionId } });
  const groups = (board ? boardColumns(page, false) : page.groups.map((group) => group.sectionId))
    .flatMap((sectionId) => {
      const group = page.groups.find((item) => item.sectionId === sectionId);
      const section = sectionId ? page.sections.find((item) => item.id === sectionId) : undefined;
      if (sectionId && !section) return [];
      const roots = (group?.rootIds ?? []).flatMap((rootId) => tasks.get(rootId) ?? []);
      return [{ sectionId, section, roots }];
    });

  const renderGroup = ({ sectionId, section, roots }: (typeof groups)[number], index: number, column?: Column) => (
    <TaskGroup key={sectionId ?? "none"} board={board} reference={page.referenceDate} tasks={roots} sectionId={sectionId}
      title={section ? section.name : board || page.sections.length ? sectionName(page, null) : undefined}
      aside={section && !archived ? <SectionMenu section={section} page={page} /> : undefined}
      onAdd={section || index === 0 || board ? add(sectionId) : undefined} onOpen={open} tree={tasks} column={column} />
  );

  const refresh = query.reload;
  const share = !page.project.isInbox && (
    <ShareSheet projectId={page.project.id} archived={archived} open={sharing} onClose={() => setSharing(false)} />
  );
  if (calendar && !page.project.isInbox) {
    return (
      <Page onRefresh={refresh}>
        <ProjectCalendar page={page} archived={archived} onOpen={open} />
        {share}
      </Page>
    );
  }
  // Holding a task drags it where the order is the user's own, as on the web: in Manual order or across the board.
  const drag = (content: ReactNode) => (
    <TaskDragProvider page={page} enabled={!archived && (board || page.project.view.sortMode === "manual")} horizontal={board}
      onActiveChange={setDragging}
      renderPreview={(task, width) => <TaskRowPreview task={task} reference={page.referenceDate} width={width} />}>
      {content}
    </TaskDragProvider>
  );
  if (board) {
    return (
      <Page bleed fixed>
        {drag(
          <Board dragging={dragging} count={groups.length}>
            {(column) => groups.map((group, index) => <Fragment key={group.sectionId ?? "none"}>{renderGroup(group, index, column)}</Fragment>)}
          </Board>,
        )}
        {share}
      </Page>
    );
  }
  return (
    <Page spaced={page.project.isInbox} onRefresh={refresh}>
      {!page.project.isInbox && (page.project.description || !archived) && (
        <Pressable onPress={() => void editDescription()} disabled={archived} accessibilityRole="button"
          accessibilityLabel={page.project.description ? `${t("Descrição do projeto")}: ${page.project.description}` : t("Adicionar uma descrição")} style={styles.description}>
          <Text style={[styles.descriptionText, { color: page.project.description ? colors.text2 : colors.text3 }]}>
            {page.project.description || t("Adicionar uma descrição")}
          </Text>
        </Pressable>
      )}
      {/* When a section goes, the ones below glide up to their place instead of jumping, as the web's FLIP. */}
      {drag(groups.map((group, index) => (
        <Reanimated.View key={group.sectionId ?? "none"} layout={SECTION_MOTION} exiting={SECTION_EXIT}>{renderGroup(group, index)}</Reanimated.View>
      )))}
      {page.tasks.length === 0 && !page.sections.length && (
        <ProjectEmpty projectId={page.project.id} isInbox={page.project.isInbox} />
      )}
      {share}
    </Page>
  );
}

/** A project with no open tasks, as `ProjectEmptyState` on the web: a new project apart from one all done. */
function ProjectEmpty({ projectId, isInbox }: { projectId: string; isInbox: boolean }) {
  const t = useT();
  const activity = useQuery<Activity>("history:activity", () => api.views.activity());
  if (isInbox) return <EmptyState image="inbox" title={t("Entrada vazia")}>{t("Capture qualquer coisa com o botão +.")}</EmptyState>;
  const done = activity.data?.days.some((day) => day.projectId === projectId && day.count > 0);
  return done
    ? <EmptyState image="completed" title={t("Tudo concluído")}>{t("Todas as tarefas deste projeto foram concluídas.")}</EmptyState>
    : <EmptyState image="project" title={t("Nenhuma tarefa ainda")}>{t("Adicione tarefas e organize em seções.")}</EmptyState>;
}

type Column = { height: number; bottom: number; scrollEnabled: boolean };

const BOARD_PAD = 16;
const BOARD_GAP = 12;
// --dur-slow and --ease-out: a column settles quickly, so the next touch finds the board still.
const SETTLE = { duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };

/**
 * The board's columns side by side. The page stays still and each column scrolls on its own, down to the
 * bottom of the screen, with its heading in place. A sideways swipe moves one column at a time; the swipe takes
 * over only once the finger goes sideways, so a vertical swipe right after one scrolls the column even while the
 * board is still settling, which a horizontal scroll view would keep for itself until it stops.
 */
function Board({ dragging, count, children }: { dragging: boolean; count: number; children: (column: Column) => ReactNode }) {
  const scroll = usePageScroll();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { width: screen } = useWindowDimensions();
  const row = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState(0);
  const width = Math.min(screen - 56, 340);
  const step = width + BOARD_GAP;
  const max = Math.max(0, BOARD_PAD * 2 + count * width + (count - 1) * BOARD_GAP - screen);
  const offset = useSharedValue(0);
  const start = useSharedValue(0);
  // A column removed, or the screen turned, can leave the board past its end.
  useEffect(() => { if (offset.value > max) offset.value = max; }, [max, offset]);
  // The columns reach the bottom of the screen. The page sets the room for the bars some frames after the first
  // layout, moving the board down: measured once, the columns would run past the screen and their last tasks would
  // stay out of reach. So it is measured each frame until it holds still.
  const measuring = useRef(0);
  const measure = () => {
    cancelAnimationFrame(measuring.current);
    let last = -1;
    let still = 0;
    let frames = 0;
    const step = () => {
      void scroll?.measure().then((frame) => {
        row.current?.measureInWindow((_x, top) => {
          const next = Math.max(0, Math.round(frame.y + frame.height - top));
          if (next === last) still += 1;
          else { last = next; still = 0; setHeight(next); }
          frames += 1;
          if (still < 5 && frames < 90) measuring.current = requestAnimationFrame(step);
        });
      });
    };
    measuring.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(measuring.current), []);
  const swipe = usePanGesture({
    enabled: !dragging && max > 0,
    activeOffsetX: [-10, 10],
    failOffsetY: [-10, 10],
    onActivate: () => {
      cancelAnimation(offset);
      start.value = offset.value;
    },
    onUpdate: ({ translationX }) => {
      const next = start.value - translationX;
      // Past either end the board follows the finger at a third of its pace, as a scroll view bounces.
      offset.value = next < 0 ? next / 3 : next > max ? max + (next - max) / 3 : next;
    },
    onDeactivate: ({ velocityX }) => {
      // One column per swipe, as the snapping scroll view had: a flick goes on to the next one.
      const from = Math.round(start.value / step);
      const aim = Math.round((offset.value - velocityX * 0.2) / step);
      const index = Math.max(from - 1, Math.min(from + 1, aim));
      const target = Math.max(0, Math.min(max, index * step));
      offset.value = reduceMotion ? target : withTiming(target, SETTLE);
    },
  });
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: -offset.value }] }));
  return (
    <GestureHandlerRootView style={styles.boardFrame} onLayout={measure}>
      <GestureDetector gesture={swipe}>
        <Reanimated.View ref={row} onLayout={measure} style={[styles.columns, moving]}>
          {Children.map(children({ height, bottom: insets.bottom + 96, scrollEnabled: !dragging }), (column) => (
            <View style={{ width }}>{column}</View>
          ))}
        </Reanimated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

/** The ⋯ menu of a section: rename and delete, as a system menu. */
function SectionMenu({ section, page }: { section: Section; page: ProjectPage }) {
  const app = useApp();
  const t = useT();
  const key = `project:${page.project.id}`;

  async function rename() {
    const name = await prompt(t("Renomear seção"), t("Salvar"), section.name);
    if (name && name !== section.name) {
      await app.run(() => api.sections.edit(section.id, section.revision, { name }), { success: t("Seção atualizada"), revalidate: (cached) => cached === key });
    }
  }

  async function remove() {
    const ok = await confirm(t("Excluir a seção “{0}”?", [section.name]), section.taskCount
      ? t("{0} {1} para o fim de “{2}”, com subtarefas, etiquetas e estados preservados.",
        [section.taskCount, section.taskCount === 1 ? t("tarefa vai") : t("tarefas vão"), sectionName(page, null)])
      : t("A seção está vazia."), t("Excluir seção"), true);
    if (ok) await app.run(() => api.sections.remove(section.id, section.revision), { success: t("Seção excluída"), revalidate: refreshProjects });
  }

  return (
    <GlassMenuButton label={t("Ações da seção {0}", [section.name])}>
      <Button label={t("Renomear seção")} systemImage="pencil" onPress={() => void rename()} />
      <Button label={t("Excluir seção")} systemImage="trash" role="destructive" onPress={() => void remove()} />
    </GlassMenuButton>
  );
}

/** `--dur-base` and `--ease-out`, the web's reordering motion; the system's reduce-motion setting turns it off. */
const SECTION_MOTION = LinearTransition.duration(220).easing(Easing.bezier(0.2, 0.8, 0.2, 1));
const SECTION_EXIT = FadeOut.duration(160);

const styles = StyleSheet.create({
  description: { paddingHorizontal: 4, paddingTop: 2, paddingBottom: 6 },
  descriptionText: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  boardFrame: { overflow: "hidden" },
  columns: { flexDirection: "row", gap: BOARD_GAP, alignItems: "flex-start", paddingHorizontal: BOARD_PAD, alignSelf: "flex-start" },
});
