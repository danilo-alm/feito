"use client";

import type { Activity } from "@feito/core/types";
import { api } from "../client/api";
import { useQuery } from "../client/store";
import { EmptyState } from "./empty-state";
import { useT } from "./language";

/** Projeto sem tarefas abertas: distingue o projeto novo do que já teve tudo concluído. */
export function ProjectEmptyState({ projectId, isInbox }: { projectId: string; isInbox: boolean }) {
  const t = useT();
  const activity = useQuery<Activity>("history:activity", () => api.views.activity());
  if (isInbox) {
    return <EmptyState image="inbox" title={t("Entrada vazia")}>{t("Capture qualquer coisa com Q ou com o botão +.")}</EmptyState>;
  }
  const done = activity.data?.days.some((day) => day.projectId === projectId && day.count > 0);
  return done
    ? <EmptyState image="completed" title={t("Tudo concluído")}>{t("Todas as tarefas deste projeto foram concluídas.")}</EmptyState>
    : <EmptyState image="project" title={t("Nenhuma tarefa ainda")}>{t("Adicione tarefas e organize em seções.")}</EmptyState>;
}
