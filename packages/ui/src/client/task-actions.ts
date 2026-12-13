// As ações de uma tarefa com as mensagens, confirmações e o Desfazer que as acompanham. As regras ficam aqui uma vez:
// o web e o app nativo dão só a forma de perguntar, de avisar e de rodar a escrita (`TaskActionHost`).
import type { Priority, TaskItem } from "@feito/core/types";
import { reactToTask } from "./ambience-events";
import { ApiFailure } from "./api";
import { dateInSentence, dateLabel } from "./dates";
import { completeTask, duplicateTask, editTask, removeTask, reopenTask, undoTask, type MutationContext } from "./task-mutations";

type Translate = (message: string, values?: readonly (string | number | null | undefined)[]) => string;

export type TaskActionNotice = string | { message: string; action?: { label: string; onClick: () => void } };

export type TaskActionHost = {
  t: Translate;
  taskContext: MutationContext;
  /** Roda a escrita e mostra o aviso de sucesso ou o erro. */
  run: <T>(action: () => Promise<T>, options?: { success?: string | ((value: T) => TaskActionNotice) }) => Promise<T | undefined>;
  confirm: (options: { title: string; body: string; confirmLabel: string; danger?: boolean }) => Promise<boolean>;
  toast: (message: string, options: { bad: true }) => void;
};

export function taskActions({ t, taskContext, run, confirm, toast }: TaskActionHost) {
  const sentence = (date: string) => dateInSentence(dateLabel(date, taskContext.reference));

  const complete = async (task: TaskItem) => {
    const attempt = (includeChildren?: boolean) => completeTask(taskContext, task, includeChildren);
    await run(async () => {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof ApiFailure) || error.code !== "HAS_ACTIVE_CHILDREN") throw error;
        const count = Number(error.details?.activeChildCount ?? 0);
        const ok = await confirm({
          title: t("Concluir também as subtarefas?"),
          body: t("“{0}” tem {1} {2}. Elas serão concluídas juntas.", [task.title, count, count === 1 ? t("subtarefa aberta") : t("subtarefas abertas")]),
          confirmLabel: t("Concluir tudo"),
        });
        return ok ? await attempt(true) : undefined;
      }
    }, {
      success: (result) => {
        if (!result) return "";
        const message = result.previous.recurrence && result.task.status === "active" && result.task.dueDate
          ? t("Concluída · próxima em {0}", [sentence(result.task.dueDate)])
          : result.completedChildIds.length
            ? t("Concluída com {0} subtarefa(s)", [result.completedChildIds.length])
            : t("Concluída");
        if (result.alreadyProcessed) return message;
        reactToTask("complete");
        return {
          message,
          action: {
            label: t("Desfazer"),
            onClick: () => void run(() => undoTask(taskContext, result.previous, {
              revision: result.task.revision,
              occurrenceId: result.previous.occurrenceId ?? undefined,
              completedChildIds: result.completedChildIds,
            }), { success: t("Conclusão desfeita") }),
          },
        };
      },
    });
  };

  const reopen = async (task: TaskItem) => {
    await run(() => reopenTask(taskContext, task), {
      success: (result) => (result.reopenedParentId ? t("Tarefa e tarefas-pai reabertas") : t("Tarefa reaberta")),
    });
  };

  const toggle = (task: TaskItem) => (task.status === "completed" ? reopen(task) : complete(task));

  /** Pergunta antes e resolve com true quando a tarefa foi excluída. */
  const remove = async (task: TaskItem) => {
    const ok = await confirm({
      title: t("Excluir “{0}”?", [task.title]),
      body: task.subtasks.total
        ? t("Também apaga todas as subtarefas desta tarefa, em todos os níveis. Não dá para desfazer.")
        : t("A exclusão é permanente e não dá para desfazer."),
      confirmLabel: t("Excluir"),
      danger: true,
    });
    if (!ok) return false;
    return !!await run(() => removeTask(taskContext, task).then(() => true));
  };

  const reschedule = async (task: TaskItem, dueDate: string | null, dueTime?: string | null) => {
    if (task.recurrence && dueDate === null) {
      toast(t("Para tirar a data de uma recorrente, remova a repetição no detalhe."), { bad: true });
      return;
    }
    await run(() => editTask(taskContext, task, { dueDate, ...(dueTime !== undefined ? { dueTime } : {}) }),
      { success: dueDate ? t("Agendada para {0}", [sentence(dueDate)]) : t("Data removida") });
  };

  const rescheduleMany = async (tasks: TaskItem[], dueDate: string) => {
    if (!tasks.length) return;
    await run(async () => {
      const results = await Promise.allSettled(tasks.map((task) => editTask(taskContext, task, { dueDate })));
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
      return results;
    }, { success: t("{0} tarefas reagendadas para {1}", [tasks.length, sentence(dueDate)]) });
  };

  const setPriority = async (task: TaskItem, priority: Priority) => {
    if (priority === task.priority) return;
    await run(() => editTask(taskContext, task, { priority }), {
      success: priority < 4 ? t("Prioridade {0}", [priority]) : t("Prioridade removida"),
    });
  };

  /** Cria uma cópia (sem subtarefas) logo abaixo da original. */
  const duplicate = async (task: TaskItem) => {
    await run(() => duplicateTask(taskContext, task), { success: t("Tarefa duplicada") });
  };

  return { complete, reopen, toggle, remove, reschedule, rescheduleMany, setPriority, duplicate };
}

export type TaskActions = ReturnType<typeof taskActions>;
