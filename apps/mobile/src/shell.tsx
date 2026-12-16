import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { createNavigationContainerRef, StackActions, type InitialState, type NavigationState } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CreateTask, Me, Navigation, TaskItem } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { dateInSentence, dateLabel } from "@feito/ui/client/dates";
import { setLocale } from "@feito/ui/client/locale";
import { invalidate, useQuery } from "@feito/ui/client/store";
import {
  completeTask, createTask, duplicateTask, editTask, removeTask, reopenTask, undoTask,
} from "@feito/ui/client/task-mutations";
import { AppContext, type AppContextValue, type RunOptions } from "./app-context";
import { useAmbience } from "./data/ambience";
import { reactToTask } from "./data/ambience-events";
import { useDailySummary } from "./data/daily-summary";
import { readLastPlace, saveLastPlace } from "./data/last-place";
import { setSidebarState, useSidebarState } from "./data/sidebar-state";
import { TabStack, type TabScreen } from "./navigation";
import type { Routes } from "./routes";
import { useFocusAlerts } from "./screens/focus";
import { Onboarding } from "./screens/onboarding";
import { deviceOnboarded, markDeviceOnboarded } from "./data/onboarding";
import { useT } from "./ui/i18n";
import { MascotWalk } from "./ui/mascot-walk";
import { useWide } from "./ui/layout";
import { confirm } from "./ui/prompt";
import { Sidebar, SidebarFrame, type SidebarPlace } from "./ui/sidebar";
import { AddButton, TabBar, type Tab } from "./ui/tab-bar";
import { TaskSheet, type SheetRequest } from "./ui/task-sheet";
import { useColors } from "./ui/theme";
import { ToastView, useToasts } from "./ui/toast";

// Top edge of the floating system tab bar above the bottom safe area: the mascot walks on it, as on the web.
const TAB_BAR_TOP = 48.5;

export function Shell({ fallback }: { fallback: (retry: () => void, detail?: string) => React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const ambience = useAmbience();
  const t = useT();
  const me = useQuery<Me>("me", api.me);
  const nav = useQuery<Navigation>("nav", api.navigation);
  const [tab, setTab] = useState<Tab>("today");
  const [screens, setScreens] = useState<Partial<Record<Tab, TabScreen>>>({});
  const mascotActivity = useRef<(() => void) | null>(null);
  const lastScreens = useRef<Partial<Record<Tab, TabScreen>>>({});
  const wide = useWide();
  const sidebar = useSidebarState();
  // Each tab's stack and its history, kept here so a stack that remounts when the layout switches
  // between tabs and sidebar comes back on the same screen.
  const stacks = useMemo(() => Object.fromEntries(TABS.map((id) => [id, createNavigationContainerRef<Routes>()])) as
    Record<Tab, ReturnType<typeof createNavigationContainerRef<Routes>>>, []);
  const histories = useRef<Partial<Record<Tab, InitialState>>>({});
  // The app opens where it was left, in this workspace: the tab and the pages of each tab's stack.
  const workspaceId = me.data?.inboxProjectId;
  const restored = useRef<string | null>(null);
  if (workspaceId && restored.current !== workspaceId) {
    restored.current = workspaceId;
    const place = readLastPlace(workspaceId);
    histories.current = place?.stacks ?? {};
    if (place && place.tab !== tab) setTab(place.tab);
  }
  const remember = useCallback(() => {
    if (restored.current) saveLastPlace(restored.current, tabRef.current, histories.current);
  }, []);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => { remember(); }, [tab, remember]);
  const onState = useCallback((id: Tab, state: NavigationState | undefined, screen: TabScreen) => {
    if (state) histories.current[id] = state;
    remember();
    setScreens((current) => {
      const was = current[id];
      return was?.name === screen.name && was.id === screen.id ? current : { ...current, [id]: screen };
    });
  }, [remember]);
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const toasts = useToasts();
  // First launch on this device: the introduction, unless the account already has a name (another device went through it).
  const [onboarding, setOnboarding] = useState(() => !deviceOnboarded());
  const finishOnboarding = useCallback(() => {
    markDeviceOnboarded();
    setOnboarding(false);
  }, []);
  const onboardingOpened = useRef(false);
  const skipOnboarding = onboarding && !onboardingOpened.current && !!me.data?.preferences.displayName?.trim();
  useEffect(() => { if (skipOnboarding) finishOnboarding(); }, [skipOnboarding, finishOnboarding]);
  const language = me.data?.preferences.locale;
  useEffect(() => { if (language) void setLocale(language); }, [language]);
  useDailySummary(me.data && nav.data, t, me.data?.preferences.timeFormat ?? "24h");
  useFocusAlerts();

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
          reactToTask("complete");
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
      openTab: setTab,
    };
  }, [me.data, nav.data, run, toast, t]);
  latest.current = value;

  if (!value) return me.error ? fallback(() => void me.reload(), errorMessage(me.error)) : fallback(() => {});
  if (onboarding && !skipOnboarding) onboardingOpened.current = true;
  if (onboardingOpened.current && onboarding) {
    return (
      <AppContext.Provider value={value}>
        <Onboarding onDone={finishOnboarding} />
        <ToastView toast={toasts.toast} onDismiss={toasts.dismiss} />
      </AppContext.Provider>
    );
  }
  // Under the Ajustes sheet the mascot stays where it was, so it does not vanish and come back with the sheet.
  const shown = screens[tab]?.name === "Settings" ? lastScreens.current[tab] : screens[tab];
  if (screens[tab]?.name !== "Settings") lastScreens.current[tab] = screens[tab];
  // The search, which on the wide layout is Navegar's root, keeps its field and results clear of it.
  const searching = shown?.name === "Search" || (tab === "browse" && wide && (!shown || shown.name === "Root"));
  const showMascot = !searching && (shown?.name !== "Project" || ambience.mascotInProjects);
  const stack = (id: Tab) => (
    <TabStack tab={id} wide={wide} navigation={stacks[id]} initialState={histories.current[id]} onState={onState}
      sidebar={wide ? sidebar.collapsed ? "collapsed" : "open" : undefined} />
  );
  // As on the web, the + adds where the person is: in the open project, with the open label, or for today.
  const defaults: SheetRequest["defaults"] = shown?.name === "Project" && shown.id ? { projectId: shown.id }
    : shown?.name === "Label" && shown.id ? { labelIds: [shown.id] }
    : tab === "today" && (!shown || shown.name === "Root") ? { dueDate: value.reference }
    : {};
  const openSheet = () => setSheet({ mode: "create", defaults });
  const mascot = ambience.mascot !== "none" && (
    <MascotWalk species={ambience.mascot} reacts={ambience.mascotReacts}
      sleeps={ambience.mascotSleeps} timezone={value.me.preferences.timezone} bottom={wide ? 0 : insets.bottom + TAB_BAR_TOP}
      rightInset={insets.right} activity={mascotActivity} visible={showMascot} />
  );

  return (
    <AppContext.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: colors.bg }} onTouchStart={() => mascotActivity.current?.()}>
        {wide ? (
          <SidebarFrame width={sidebar.width} collapsed={sidebar.collapsed} onResize={(width) => setSidebarState({ width })}
            sidebar={<WideSidebar tab={tab} screen={screens.browse} stacks={stacks} onTab={setTab} onAdd={openSheet} />}>
            {/* Every stack stays mounted, as under the tab bar; only the chosen one shows. */}
            {TABS.map((id) => (
              <View key={id} style={[StyleSheet.absoluteFill, id !== tab && styles.hidden]}>{stack(id)}</View>
            ))}
            {mascot}
          </SidebarFrame>
        ) : (
          <>
            <TabBar tab={tab} onTab={setTab}>{stack}</TabBar>
            {mascot}
            <AddButton onPress={openSheet} />
          </>
        )}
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

const TABS: Tab[] = ["inbox", "today", "upcoming", "browse"];

type Stacks = Record<Tab, ReturnType<typeof createNavigationContainerRef<Routes>>>;

/**
 * The sidebar of the wide layout, driving the same stacks as the tabs: Entrada, Hoje and Em breve are
 * their tabs' roots, and the rest opens in Navegar's stack, so it stays there when the window narrows.
 */
function WideSidebar({ tab, screen, stacks, onTab, onAdd }: {
  tab: Tab; screen: TabScreen | undefined; stacks: Stacks; onTab: (tab: Tab) => void; onAdd: () => void;
}) {
  const browse = stacks.browse;
  const place: SidebarPlace | null = tab !== "browse" ? { kind: "tab", tab }
    : !screen || screen.name === "Root" ? { kind: "search" }
      : screen.name === "Completed" ? { kind: "completed" }
        : screen.name === "Focus" || screen.name === "FocusSession" ? { kind: "focus" }
        : screen.name === "Project" && screen.id ? { kind: "project", id: screen.id }
          : screen.name === "Label" && screen.id ? { kind: "label", id: screen.id }
            : null;
  const inBrowse = (route?: { name: "Project" | "Label"; params: { id: string; name: string } } | { name: "Completed" | "Focus"; params?: undefined }) => {
    onTab("browse");
    if (!browse.isReady()) return;
    browse.resetRoot(route ? { index: 1, routes: [{ name: "Root" }, route] } : { index: 0, routes: [{ name: "Root" }] });
  };
  return (
    <Sidebar place={place}
      onTab={(id) => {
        onTab(id);
        const target = stacks[id];
        if (target.isReady() && target.canGoBack()) target.dispatch(StackActions.popToTop());
      }}
      onSearch={() => inBrowse()}
      onCompleted={() => inBrowse({ name: "Completed" })}
      onFocus={() => inBrowse({ name: "Focus" })}
      onProject={(id, name) => inBrowse({ name: "Project", params: { id, name } })}
      onLabel={(id, name) => inBrowse({ name: "Label", params: { id, name } })}
      onAdd={onAdd}
      onSettings={() => { if (stacks[tab].isReady()) stacks[tab].navigate("Settings"); }} />
  );
}

const styles = StyleSheet.create({
  hidden: { display: "none" },
});
