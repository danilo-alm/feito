import { Button, Menu } from "@expo/ui/swift-ui";
import type { NativeStackHeaderItem } from "@react-navigation/native-stack";
import { useLayoutEffect } from "react";
import { ActivityIndicator, Dimensions, Platform, ScrollView, StyleSheet, View } from "react-native";
import type { ProjectPage, ProjectView, Section, SortMode } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { boardColumns, sectionName, taskMap } from "@feito/ui/client/tree";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../navigation";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { confirm, prompt } from "../ui/prompt";
import { TaskGroup } from "../ui/task-group";
import { useColors } from "../ui/theme";

const taskLists = /^(project|task|today|upcoming|label|search|history):/;
export const refreshProjects = (key: string) => key === "nav" || key === "archived" || key === "labels" || taskLists.test(key);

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
  const colors = useColors();
  const stack = useStack();
  const open = useOpenTask();
  const key = `project:${id}`;
  const query = useQuery<ProjectPage>(key, () => api.projects.get(id));
  const page = query.data?.project.id === id ? query.data : undefined;
  const project = page?.project;
  const archived = project?.status === "archived";
  const board = project?.view.layout === "board";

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
    // As in the web's project header: the view menu, then the project's own actions under ⋯.
    const viewMenu: NativeStackHeaderItem = {
      type: "menu", label: t("Visualização"), icon: { type: "sfSymbol", name: board ? "rectangle.split.3x1" : "list.bullet" },
      menu: {
        items: [
          ...project.isInbox ? [] : [{
            type: "submenu" as const, label: t("Layout"), inline: true, items: [
              { type: "action" as const, label: t("Lista"), icon: { type: "sfSymbol" as const, name: "list.bullet" as const }, state: board ? "off" as const : "on" as const, onPress: () => void changeView({ layout: "list" }) },
              { type: "action" as const, label: t("Quadro"), icon: { type: "sfSymbol" as const, name: "rectangle.split.3x1" as const }, state: board ? "on" as const : "off" as const, onPress: () => void changeView({ layout: "board" }) },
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
          ...archived ? [] : [{ type: "action" as const, label: t("Nova seção"), icon: { type: "sfSymbol" as const, name: "rectangle.stack.badge.plus" as const }, onPress: () => void addSection() }],
          { type: "action", label: t("Renomear projeto"), icon: { type: "sfSymbol", name: "pencil" }, onPress: () => void rename() },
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
          ? <EmptyState title={t("Não foi possível carregar.")}>{t("Puxe para tentar de novo.")}</EmptyState>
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

  const renderGroup = ({ sectionId, section, roots }: (typeof groups)[number], index: number) => (
    <TaskGroup key={sectionId ?? "none"} reference={page.referenceDate} tasks={roots}
      title={section ? section.name : board || page.sections.length ? sectionName(page, null) : undefined}
      aside={section && !archived ? <SectionMenu section={section} page={page} /> : undefined}
      onAdd={section || index === 0 || board ? add(sectionId) : undefined} onOpen={open} />
  );

  const refresh = () => void query.reload();
  if (board) {
    const width = Math.min(Dimensions.get("window").width - 56, 340);
    return (
      <Page bleed refreshing={query.loading} onRefresh={refresh}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast"
          snapToInterval={width + 12} snapToAlignment="start" contentContainerStyle={styles.board}>
          {groups.map((group, index) => <View key={group.sectionId ?? "none"} style={{ width }}>{renderGroup(group, index)}</View>)}
        </ScrollView>
      </Page>
    );
  }
  return (
    <Page refreshing={query.loading} onRefresh={refresh}>
      {page.tasks.length === 0 && !page.sections.length && (
        <EmptyState title={page.project.isInbox ? t("Entrada vazia") : t("Projeto vazio")} />
      )}
      {groups.map(renderGroup)}
    </Page>
  );
}

/** The ⋯ menu of a section: rename and delete, as a system menu. */
function SectionMenu({ section, page }: { section: Section; page: ProjectPage }) {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  if (Platform.OS !== "ios") return null;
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
    <NativeHost matchContents style={styles.sectionMenu} seedColor={colors.text2}>
      <Menu label="" systemImage="ellipsis">
        <Button label={t("Renomear seção")} systemImage="pencil" onPress={() => void rename()} />
        <Button label={t("Excluir seção")} systemImage="trash" role="destructive" onPress={() => void remove()} />
      </Menu>
    </NativeHost>
  );
}

const styles = StyleSheet.create({
  board: { paddingHorizontal: 16, gap: 12, alignItems: "flex-start" },
  sectionMenu: { marginBottom: 8, marginRight: 4, padding: 6 },
});
