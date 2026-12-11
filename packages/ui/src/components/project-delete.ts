import type { ProjectSummary } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "../client/api";
import { invalidate } from "../client/store";
import { useRouter } from "../navigation";
import { refreshProjects, useApp } from "./app";
import { useT } from "./language";
import { useToast } from "./ui";

type DeletableProject = Pick<ProjectSummary, "id" | "name" | "revision" | "activeCount">;

/**
 * Deletes a project after confirmation. Completed tasks always go along; with open tasks the warning
 * counts them and offers archiving instead. `leave` sends the user to Today afterwards.
 */
export function useDeleteProject() {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const router = useRouter();

  const archive = (project: DeletableProject, leave: boolean) => void (async () => {
    const done = await app.run(() => api.projects.archive(project.id, project.revision),
      { success: t("Projeto arquivado"), revalidate: refreshProjects });
    if (done && leave) router.push("/today");
  })();

  const confirm = (project: DeletableProject, openCount: number, leave: boolean) => openCount
    ? app.confirm({
      title: t("Excluir “{0}”?", [project.name]),
      body: openCount === 1
        ? t("A tarefa aberta do projeto vai junto, com as concluídas, comentários e anexos. Não dá para desfazer. Para guardar as tarefas, arquive o projeto.")
        : t("As {0} tarefas abertas do projeto vão junto, com as concluídas, comentários e anexos. Não dá para desfazer. Para guardar as tarefas, arquive o projeto.", [String(openCount)]),
      alternative: { label: t("Arquivar"), onSelect: () => archive(project, leave) },
      confirmLabel: t("Excluir projeto"), danger: true,
    })
    : app.confirm({
      title: t("Excluir “{0}”?", [project.name]),
      body: t("As tarefas concluídas vão junto, com comentários e anexos, e os subprojetos sobem para o topo. Não dá para desfazer."),
      confirmLabel: t("Excluir projeto"), danger: true,
    });

  return async (project: DeletableProject, { leave }: { leave: boolean }) => {
    let openCount = project.activeCount;
    for (;;) {
      if (!await confirm(project, openCount, leave)) return;
      try {
        await api.projects.remove(project.id, project.revision, openCount > 0);
      } catch (error) {
        // An open task arrived since the count was read: warn again with the new count.
        const counted = error instanceof ApiFailure && error.code === "PROJECT_NOT_EMPTY" ? Number(error.details?.activeCount) : 0;
        if (counted > 0 && !openCount) {
          openCount = counted;
          continue;
        }
        toast(errorMessage(error), { bad: true });
        return;
      }
      toast(t("Projeto excluído"));
      await invalidate(refreshProjects);
      if (leave) router.push("/today");
      return;
    }
  };
}
