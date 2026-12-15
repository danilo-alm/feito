import type { QueueAction, QueueEntry, QueueTarget } from "@feito/core/product/queue-entries";
import { inSentence, intlLocale, translate as t } from "./locale";

// O que a fila de sincronização diz de cada alteração, no web, no desktop e no celular.

export const targetLabels: Record<QueueTarget, string> = {
  task: "Tarefa", comment: "Comentário", project: "Projeto", section: "Seção", label: "Etiqueta", preferences: "Preferências",
};
const actionLabels: Record<Exclude<QueueAction, "edit">, string> = {
  create: "Criação", delete: "Exclusão", complete: "Conclusão", reopen: "Reabertura", move: "Posição", duplicate: "Cópia",
  archive: "Arquivamento", unarchive: "Reativação", recurrence: "Repetição", view: "Visualização",
};
const fieldLabels: Record<string, string> = {
  title: "Título", name: "Nome", description: "Descrição", priority: "Prioridade", dueDate: "Data", dueTime: "Horário",
  labelIds: "Etiquetas", recurrence: "Repetição", destination: "Posição", parentId: "Posição", color: "Cor", icon: "Ícone",
  defaultSectionName: "Seção", body: "Texto", timezone: "Fuso horário", timeFormat: "Formato de hora", locale: "Idioma",
  todayLayout: "Visualização", upcomingLayout: "Visualização", todayTimeline: "Visualização",
  theme: "Aparência", lightTheme: "Aparência", darkTheme: "Aparência", accent: "Aparência",
  displayName: "Perfil", nickname: "Perfil", avatar: "Perfil",
};
export function pendingLabel(count: number) {
  return count === 1 ? t("1 alteração pendente") : t("{0} alterações pendentes", [count]);
}

export function changeLabel({ target, action, fields }: QueueEntry) {
  const changes = action === "edit"
    ? [...new Set(fields.flatMap((field) => fieldLabels[field] ?? []))] : [actionLabels[action]];
  const list = new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(changes.map((label) => inSentence(t(label))));
  return list ? t("{0}: {1}", [t(targetLabels[target]), list]) : t(targetLabels[target]);
}
