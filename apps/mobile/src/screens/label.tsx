import { useLayoutEffect } from "react";
import { ActivityIndicator } from "react-native";
import type { LabelTasks } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../routes";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { confirm, prompt } from "../ui/prompt";
import { TaskGroup } from "../ui/task-group";
import { useColors } from "../ui/theme";
import { refreshProjects } from "./project";

const refreshLabels = (key: string) => key === "nav" || key === "labels" || refreshProjects(key);

/** Open tasks with one label, with the label's rename and delete in the navigation bar menu. */
export function LabelScreen({ route }: { route: { params: { id: string; name: string } } }) {
  const { id } = route.params;
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const open = useOpenTask();
  const query = useQuery<LabelTasks>(`label:${id}`, () => api.labels.tasks(id));
  const label = app.nav?.labels.find((item) => item.id === id);

  useLayoutEffect(() => {
    if (!label) return;
    stack.setOptions({
      unstable_headerRightItems: () => [{
        type: "menu", label: t("Ações da etiqueta"), icon: { type: "sfSymbol", name: "ellipsis" },
        menu: {
          items: [
            { type: "action", label: t("Renomear etiqueta"), icon: { type: "sfSymbol", name: "pencil" }, onPress: async () => {
              const name = await prompt(t("Renomear etiqueta"), t("Salvar"), label.name);
              if (!name || name === label.name) return;
              const saved = await app.run(() => api.labels.rename(label.id, label.revision, name), { success: t("Etiqueta renomeada"), revalidate: refreshLabels });
              if (saved) stack.setParams({ name: saved.name } as never);
            } },
            { type: "action", label: t("Excluir etiqueta…"), icon: { type: "sfSymbol", name: "trash" }, destructive: true, onPress: async () => {
              const ok = await confirm(t("Excluir a etiqueta “{0}”?", [label.name]), t("As tarefas continuam, só perdem esta etiqueta."), t("Excluir"), true);
              if (ok && await app.run(() => api.labels.remove(label.id, label.revision).then(() => true), { success: t("Etiqueta excluída"), revalidate: refreshLabels })) {
                stack.goBack();
              }
            } },
          ],
        },
      }],
    });
  }, [stack, label, app, t]);

  const data = query.data;
  return (
    <Page refreshing={query.loading && !!data} onRefresh={() => void query.reload()}>
      {!data ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : data.tasks.length === 0
          ? <EmptyState image="label" title={t("Nenhuma tarefa ativa")}>{t("Associe esta etiqueta a tarefas pelo detalhe.")}</EmptyState>
          : <TaskGroup tasks={data.tasks} reference={data.referenceDate} showOrigin onOpen={open} />}
    </Page>
  );
}
