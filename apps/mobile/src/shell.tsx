import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CreateTask, Me, Navigation } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { setLocale } from "@feito/ui/client/locale";
import { invalidate, useQuery } from "@feito/ui/client/store";
import { taskActions } from "@feito/ui/client/task-actions";
import { createTask } from "@feito/ui/client/task-mutations";
import { AppContext, type AppContextValue, type RunOptions } from "./app-context";
import { useAmbience } from "@feito/ui/client/ambience";
import { reactToTask } from "@feito/ui/client/ambience-events";
import { TabStack, type Routes } from "./navigation";
import { useT } from "./ui/i18n";
import { MascotWalk } from "./ui/mascot-walk";
import { confirm } from "./ui/prompt";
import { AddButton, TabBar, type Tab } from "./ui/tab-bar";
import { TaskSheet, type SheetRequest } from "./ui/task-sheet";
import { useColors } from "./ui/theme";
import { ToastView, useToasts } from "./ui/toast";

export function Shell({ fallback }: { fallback: (retry: () => void, detail?: string) => React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const ambience = useAmbience();
  const t = useT();
  const me = useQuery<Me>("me", api.me);
  const nav = useQuery<Navigation>("nav", api.navigation);
  const [tab, setTab] = useState<Tab>("today");
  const [screens, setScreens] = useState<Partial<Record<Tab, keyof Routes>>>({});
  const mascotActivity = useRef<(() => void) | null>(null);
  const onScreenChange = useCallback((id: Tab, screen: keyof Routes) => {
    setScreens((current) => (current[id] ?? "Root") === screen ? current : { ...current, [id]: screen });
  }, []);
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

  const value = useMemo<AppContextValue | null>(() => {
    if (!me.data) return null;
    const reference = nav.data?.referenceDate ?? me.data.referenceDate;
    const taskContext = { reference, inboxId: me.data.inboxProjectId };
    // The same actions, notices and Undo as the web's task menu, with the system alert to ask.
    const actions = taskActions({
      t, taskContext, run, toast,
      confirm: ({ title, body, confirmLabel, danger }) => confirm(title, body, confirmLabel, danger),
    });
    return {
      me: me.data, nav: nav.data, reference, taskContext,
      timeFormat: me.data.preferences.timeFormat ?? "24h",
      openSheet: setSheet, toast, run,
      complete: (task) => void actions.complete(task),
      reopen: (task) => void actions.reopen(task),
      remove: actions.remove,
      reschedule: (task, dueDate, dueTime) => void actions.reschedule(task, dueDate, dueTime),
      setPriority: (task, priority) => void actions.setPriority(task, priority),
      duplicate: (task) => void actions.duplicate(task),
    };
  }, [me.data, nav.data, run, toast, t]);

  if (!value) return me.error ? fallback(() => void me.reload(), errorMessage(me.error)) : fallback(() => {});
  const defaults = tab === "today" ? { dueDate: value.reference } : {};
  const screen = screens[tab];
  const showMascot = screen !== "Settings" && (screen !== "Project" || ambience.mascotInProjects);

  return (
    <AppContext.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: colors.bg }} onTouchStart={() => mascotActivity.current?.()}>
        <TabBar tab={tab} onTab={setTab}>
          {(id) => <TabStack tab={id} onScreenChange={onScreenChange} />}
        </TabBar>
        {ambience.mascot !== "none" && (
          <MascotWalk species={ambience.mascot} reacts={ambience.mascotReacts}
            sleeps={ambience.mascotSleeps} timezone={value.me.preferences.timezone} bottom={insets.bottom + 52}
            rightInset={insets.right} activity={mascotActivity} visible={showMascot} />
        )}
        <AddButton onPress={() => setSheet({ mode: "create", defaults })} />
        <TaskSheet request={sheet} onClose={() => setSheet(null)}
          onCreate={async (input: CreateTask) => {
            const task = await createTask(value.taskContext, input);
            reactToTask("create");
            return task;
          }} />
        <ToastView toast={toasts.toast} onDismiss={toasts.dismiss} />
      </View>
    </AppContext.Provider>
  );
}
