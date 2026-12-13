import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import type { CreateTask, Me, Navigation, TaskItem } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { dateInSentence, dateLabel } from "@feito/ui/client/dates";
import { setLocale } from "@feito/ui/client/locale";
import { invalidate, useQuery } from "@feito/ui/client/store";
import {
  completeTask, createTask, duplicateTask, editTask, removeTask, reopenTask, undoTask,
} from "@feito/ui/client/task-mutations";
import { AppContext, type AppContextValue, type RunOptions } from "./app-context";
import { TabStack } from "./navigation";
import { useT } from "./ui/i18n";
import { confirm } from "./ui/prompt";
import { AddButton, TabBar, useTopRoute, type Tab } from "./ui/tab-bar";
import { TaskSheet, type SheetRequest } from "./ui/task-sheet";
import { useColors } from "./ui/theme";
import { ToastView, useToasts } from "./ui/toast";

export function Shell({ fallback }: { fallback: (retry: () => void, detail?: string) => React.ReactNode }) {
  const colors = useColors();
  const t = useT();
  const me = useQuery<Me>("me", api.me);
  const nav = useQuery<Navigation>("nav", api.navigation);
  const [tab, setTab] = useState<Tab>("today");
  // Ajustes have nothing to add a task to, as on the web, where the settings page has no add button.
  const inSettings = useTopRoute(tab) === "Settings";
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const toasts = useToasts();
  const language = me.data?.preferences.locale;
  useEffect(() => { if (language) void setLocale(language); }, [language]);

  const toast = toasts.show;
  const run = useCallback(async <T,>(action: () => Promise<T>, options: RunOptions<T> = {}) => {
    try {
      const value = await action();
      const notice = typeof options.success === "function" ? options.success(value) : options.success;
      if (typeof notice === "string") { if (notice) toast(notice); }
      else if (notice?.message) toast(notice.message, { action: notice.action });
      return value;
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "REVISION_CONFLICT") {
        toast(t("Este item mudou em outra aba. A tela foi atualizada."), { bad: true });
      } else toast(errorMessage(error), { bad: true });
      return undefined;
    } finally {
      if (options.revalidate) void invalidate(options.revalidate);
    }
  }, [toast, t]);

  // Keeps the latest context for callbacks that outlive a render, such as Undo in a toast.
  const latest = useRef<AppContextValue | null>(null);

  const value = useMemo<AppContextValue | null>(() => {
    if (!me.data) return null;
    const reference = nav.data?.referenceDate ?? me.data.referenceDate;
    const taskContext = { reference, inboxId: me.data.inboxProjectId };
    const sentence = (date: string) => dateInSentence(dateLabel(date, reference));

    const complete = (task: TaskItem) => {
      const attempt = (includeChildren?: boolean) => completeTask(taskContext, task, includeChildren);
      void run(async () => {
        try {
          return await attempt();
        } catch (error) {
          if (!(error instanceof ApiFailure) || error.code !== "HAS_ACTIVE_CHILDREN") throw error;
          const count = Number(error.details?.activeChildCount ?? 0);
          const ok = await confirm(t("Concluir também as subtarefas?"),
            t("“{0}” tem {1} {2}. Elas serão concluídas juntas.", [task.title, count, count === 1 ? t("subtarefa aberta") : t("subtarefas abertas")]),
            t("Concluir tudo"));
          return ok ? await attempt(true) : undefined;
        }
      }, {
        success: (result) => {
          if (!result) return "";
          const message = result.previous.recurrence && result.task.status === "active" && result.task.dueDate
            ? t("Concluída · próxima em {0}", [sentence(result.task.dueDate)])
            : result.completedChildIds.length ? t("Concluída com {0} subtarefa(s)", [result.completedChildIds.length]) : t("Concluída");
          if (result.alreadyProcessed) return message;
          return {
            message,
            action: {
              label: t("Desfazer"),
              onPress: () => void latest.current?.run(() => undoTask(taskContext, result.previous, {
                revision: result.task.revision,
                occurrenceId: result.previous.occurrenceId ?? undefined,
                completedChildIds: result.completedChildIds,
              }), { success: t("Conclusão desfeita") }),
            },
          };
        },
      });
    };

    return {
      me: me.data, nav: nav.data, reference, taskContext,
      timeFormat: me.data.preferences.timeFormat ?? "24h",
      openSheet: setSheet, toast, run, complete,
      reopen: (task) => void run(() => reopenTask(taskContext, task), {
        success: (result) => result.reopenedParentId ? t("Tarefa e tarefas-pai reabertas") : t("Tarefa reaberta"),
      }),
      remove: async (task) => {
        const ok = await confirm(t("Excluir “{0}”?", [task.title]), task.subtasks.total
          ? t("Também apaga todas as subtarefas desta tarefa, em todos os níveis. Não dá para desfazer.")
          : t("A exclusão é permanente e não dá para desfazer."), t("Excluir"), true);
        if (!ok) return false;
        return !!await run(() => removeTask(taskContext, task).then(() => true));
      },
      reschedule: (task, dueDate, dueTime) => {
        if (task.recurrence && dueDate === null) {
          toast(t("Para tirar a data de uma recorrente, remova a repetição no detalhe."), { bad: true });
          return;
        }
        void run(() => editTask(taskContext, task, { dueDate, ...(dueTime !== undefined ? { dueTime } : {}) }),
          { success: dueDate ? t("Agendada para {0}", [sentence(dueDate)]) : t("Data removida") });
      },
      setPriority: (task, priority) => {
        if (priority === task.priority) return;
        void run(() => editTask(taskContext, task, { priority }),
          { success: priority < 4 ? t("Prioridade {0}", [priority]) : t("Prioridade removida") });
      },
      duplicate: (task) => void run(() => duplicateTask(taskContext, task), { success: t("Tarefa duplicada") }),
    };
  }, [me.data, nav.data, run, toast, t]);
  latest.current = value;

  if (!value) return me.error ? fallback(() => void me.reload(), errorMessage(me.error)) : fallback(() => {});
  const defaults = tab === "today" ? { dueDate: value.reference } : {};

  return (
    <AppContext.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <TabBar tab={tab} onTab={setTab}>
          {(screen) => <TabStack tab={screen} />}
        </TabBar>
        {!inSettings && <AddButton onPress={() => setSheet({ mode: "create", defaults })} />}
        <TaskSheet request={sheet} onClose={() => setSheet(null)}
          onCreate={(input: CreateTask) => createTask(value.taskContext, input)} />
        <ToastView toast={toasts.toast} onDismiss={toasts.dismiss} />
      </View>
    </AppContext.Provider>
  );
}
