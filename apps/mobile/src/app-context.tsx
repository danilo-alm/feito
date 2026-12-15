import { createContext, useContext } from "react";
import type { Me, Navigation, Priority, TaskItem, TimeFormat } from "@feito/core/types";
import type { MutationContext } from "@feito/ui/client/task-mutations";
import type { Tab } from "./ui/tab-bar";
import type { ToastAction } from "./ui/toast";
import type { SheetRequest } from "./ui/task-sheet";

export type Notice = string | { message: string; action?: ToastAction };
export type RunOptions<T> = {
  success?: Notice | ((value: T) => Notice);
  /** Cached reads to read again once the action settles. */
  revalidate?: (key: string) => boolean;
};

export type AppContextValue = {
  me: Me;
  nav: Navigation | undefined;
  /** Today in the account's time zone, as the last read reported it. */
  reference: string;
  timeFormat: TimeFormat;
  taskContext: MutationContext;
  openSheet: (request: SheetRequest) => void;
  toast: (message: string, options?: { action?: ToastAction; bad?: boolean }) => void;
  /** Runs a write and reports its outcome in a toast, as `app.run` does on the web. */
  run: <T>(action: () => Promise<T>, options?: RunOptions<T>) => Promise<T | undefined>;
  complete: (task: TaskItem) => void;
  reopen: (task: TaskItem) => void;
  remove: (task: TaskItem) => Promise<boolean>;
  reschedule: (task: TaskItem, dueDate: string | null, dueTime?: string | null) => void;
  setPriority: (task: TaskItem, priority: Priority) => void;
  duplicate: (task: TaskItem) => void;
  /** Shows one of the tab bar's places (the sidebar's, in the wide layout). */
  openTab: (tab: Tab) => void;
};

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp outside the app");
  return value;
}
