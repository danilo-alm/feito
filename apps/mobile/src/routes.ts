import { useNavigation, type NavigatorScreenParams } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback } from "react";
import type { TaskItem } from "@feito/core/types";
import { isTemporaryTask } from "@feito/ui/client/task-mutations";

/*
 * The routes and the hooks that move between them, apart from `navigation.tsx` so that the screens it
 * mounts can use them without importing it back.
 */

/** Screens each tab can push on top of its own root. */
export type Routes = {
  Root: undefined;
  Project: { id: string; name: string };
  Label: { id: string; name: string };
  Task: { id: string; title: string };
  Completed: undefined;
  Search: undefined;
  Focus: { projectId?: string } | undefined;
  FocusSession: { id: string };
  /** Ajustes. A section opens over the list with `{ screen: "Section", params, initial: false }`. */
  Settings: NavigatorScreenParams<SettingsRoutes> | undefined;
};

/** The pages inside the Ajustes sheet: the list of sections and each section. */
export type SettingsRoutes = {
  Index: undefined;
  Section: { section: SettingsSection };
};

/** The pages of Ajustes, as the web's settings sections, and the theme lists Aparência opens. */
export type SettingsSection = "perfil" | "geral" | "aparencia" | "tema-claro" | "tema-escuro" | "tema" | "ambiente"
  | "arquivados" | "dados" | "armazenamento" | "assistentes" | "sincronizacao" | "licencas";

export type StackNavigation = NativeStackNavigationProp<Routes>;
export const useStack = () => useNavigation<StackNavigation>();
export const useSettingsStack = () => useNavigation<NativeStackNavigationProp<SettingsRoutes>>();

/** Opens a task's detail in the system sheet. Tasks still being created have no detail yet. */
export function useOpenTask() {
  const stack = useStack();
  return useCallback((task: Pick<TaskItem, "id" | "title">) => {
    if (!isTemporaryTask(task.id)) stack.navigate("Task", { id: task.id, title: task.title });
  }, [stack]);
}
