import * as SecureStore from "expo-secure-store";
import type { InitialState, NavigationState, PartialState } from "@react-navigation/native";
import type { Routes } from "../routes";
import type { Tab } from "../ui/tab-bar";

/**
 * Where the person left the app on this device: the tab and the pages open in each tab's stack, so the app
 * opens there again after it is closed. The sheets over a page (a task, Ajustes) are not kept. Each workspace
 * keeps its own, by its Entrada, so switching workspaces does not open a project of the other one.
 */
export type LastPlace = { tab: Tab; stacks: Partial<Record<Tab, PartialState<NavigationState>>> };

const KEY = "feito.last-place";
const TABS: Tab[] = ["inbox", "today", "upcoming", "browse"];
/** The pages that are kept; the rest are sheets or need the moment they were opened in. */
const PAGES = new Set<keyof Routes>(["Root", "Project", "Label", "Completed", "Search", "Focus"]);

type Saved = { workspace: string; tab: Tab; stacks: Partial<Record<Tab, { name: keyof Routes; params?: object }[]>> };

export function readLastPlace(workspace: string): LastPlace | null {
  try {
    const saved = JSON.parse(SecureStore.getItem(KEY) ?? "null") as Saved | null;
    if (!saved || saved.workspace !== workspace || !TABS.includes(saved.tab)) return null;
    const stacks: LastPlace["stacks"] = {};
    for (const tab of TABS) {
      const routes = (saved.stacks[tab] ?? []).filter((route) => PAGES.has(route.name));
      if (routes.length < 2 || routes[0]!.name !== "Root") continue;
      stacks[tab] = { index: routes.length - 1, routes } as PartialState<NavigationState>;
    }
    return { tab: saved.tab, stacks };
  } catch {
    return null;
  }
}

export function saveLastPlace(workspace: string, tab: Tab, states: Partial<Record<Tab, InitialState>>) {
  const stacks: Saved["stacks"] = {};
  for (const id of TABS) {
    const state = states[id];
    if (!state) continue;
    const routes: { name: keyof Routes; params?: object }[] = [];
    for (const route of state.routes.slice(0, (state.index ?? state.routes.length - 1) + 1)) {
      if (!PAGES.has(route.name as keyof Routes)) break;
      routes.push({ name: route.name as keyof Routes, ...route.params ? { params: route.params } : {} });
    }
    if (routes.length > 1) stacks[id] = routes;
  }
  try {
    SecureStore.setItem(KEY, JSON.stringify({ workspace, tab, stacks } satisfies Saved));
  } catch {
    // Without storage the app opens on Hoje, as before.
  }
}
