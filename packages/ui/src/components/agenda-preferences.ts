"use client";
import type { Layout, Me, Preferences } from "@feito/core/types";
import { api } from "../client/api";
import { setQueryData } from "../client/store";
import { useApp } from "./app";
import { useIsPhone } from "./ui";

type AgendaKey = "todayLayout" | "upcomingLayout";

/** Layout de uma agenda; Hoje também tem a Agenda por horário. */
export type AgendaView = Layout | "timeline";

/**
 * Layout de Hoje ou Em breve, guardado nas preferências da conta e aplicado na hora. Sem escolha, Hoje abre na Agenda; no
 * celular, abre na Lista, como no app nativo.
 */
export function useAgendaLayout(key: AgendaKey) {
  const app = useApp();
  const phone = useIsPhone();
  const preferences = app.me.preferences;
  const timeline = key === "todayLayout" && (preferences.todayTimeline ?? !phone);
  const savedLayout = preferences[key] ?? "list";
  const layout: AgendaView = timeline ? "timeline" : key === "todayLayout" && savedLayout === "calendar" ? "list" : savedLayout;
  const setLayout = (next: AgendaView) => {
    if (next === layout) return;
    const patch: Partial<Preferences> = next === "timeline" ? { todayTimeline: true }
      : key === "todayLayout" ? { todayLayout: next, todayTimeline: false } : { [key]: next };
    const previous: Partial<Preferences> = { [key]: preferences[key], todayTimeline: preferences.todayTimeline };
    const apply = (values: Partial<Preferences>) =>
      setQueryData<Me>("me", (me) => me && { ...me, preferences: { ...me.preferences, ...values } });
    apply(patch);
    void app.run(() => api.preferences(patch)).then((saved) => {
      if (saved) setQueryData<Me>("me", (me) => me && { ...me, preferences: saved });
      else apply(previous);
    });
  };
  return [layout, setLayout] as const;
}

/** Layouts que ocupam a largura toda; a Lista é a própria tela, e no celular a Tabela vira Lista, como nos projetos. */
export function isWideAgenda(layout: AgendaView, phone: boolean): layout is Layout {
  return layout === "board" || layout === "calendar" || (layout === "table" && !phone);
}
