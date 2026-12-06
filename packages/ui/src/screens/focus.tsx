"use client";

import { useReadReveal } from "../components/motion";
import { FocusSkeleton, HistorySkeleton } from "./skeletons";
import { useState } from "react";
import { focusState } from "@feito/core/domain/focus";
import type { FocusHistory, FocusSessionSummary } from "@feito/core/types";
import { api } from "../client/api";
import { addDays, formatInstantTime, rangeLabel, shortDate, weekday, weekdayShort } from "../client/dates";
import { useNow } from "../client/focus";
import { useQuery } from "../client/store";
import { useApp } from "../components/app";
import { PageHeader } from "../components/chrome";
import {
  FocusCompletions, FocusEmpty, FocusPlan, FocusSummaryDialog, FocusTimer, focusMinutes, PHASE_NAMES,
  useCurrentFocus,
} from "../components/focus";
import { IconChevronLeft, IconChevronRight, IconFocus } from "../components/icons";
import { useT } from "../components/language";
import { ReadFallback } from "../components/ui";

const weekOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

export default function FocusScreen() {
  const t = useT();
  const current = useCurrentFocus();
  const [summary, setSummary] = useState<string | null>(null);
  const view = current.data;
  const reveal = useReadReveal<HTMLDivElement>(view ? true : current.error ? undefined : false);
  const session = view?.session;
  const scope = session?.scope;
  const project = scope?.kind === "project" ? view?.projects.find(({ id }) => id === scope.projectId) : undefined;

  return (
    <>
      <PageHeader crumb={t("Sessões de foco")} title={t("Foco")} mobileTitle={t("Foco")} back="/browse" />
      <div className="content">
        <div className="col">
          <div className="page-h"><h1 className="title nav-title"><IconFocus />{t("Foco")}</h1></div>
          <div ref={reveal}>
            {!view ? <ReadFallback error={current.error} loading={current.loading} onRetry={current.reload} skeleton={<FocusSkeleton />} />
              : !session ? <FocusEmpty /> : (
                <div className="focus-now">
                  <FocusTimer session={session} onEnded={(ended) => setSummary(ended.id)} />
                  <section className="focus-side" aria-label={t("Plano e conclusões")}>
                    <h2 className="sec-h">{scope?.kind === "tasks" ? t("Plano") : scope?.kind === "project"
                      ? (project?.isInbox ? t("Entrada") : project?.name ?? t("Projeto")) : t("Sessão livre")}</h2>
                    <FocusPlan view={view} />
                    <FocusCompletions view={view} />
                  </section>
                </div>
              )}
          </div>
          <History onOpen={setSummary} />
        </div>
      </div>
      <FocusSummaryDialog sessionId={summary} onClose={() => setSummary(null)} />
    </>
  );
}

function History({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const app = useApp();
  const today = app.reference;
  const [from, setFrom] = useState(() => weekOf(today));
  const to = addDays(from, 6);
  const last = to < today ? to : today;
  const query = useQuery<FocusHistory>(`focus:history:${from}:${last}`, () => api.focus.history(from, last));
  const now = useNow(30_000);
  const sessions = query.data?.sessions;
  const reveal = useReadReveal<HTMLElement>(sessions ? true : query.error ? undefined : false, {
    key: `${from}:${last}`, selector: ":scope > :not(.focus-history-head)",
  });
  const states = new Map(sessions?.map((session) => [session.id, focusState(session, now)]));
  const byDay = new Map<string, number>();
  const civil = (instant: string) => new Intl.DateTimeFormat("en-CA", { timeZone: query.data?.timezone ?? app.timezone })
    .format(new Date(instant));
  for (const session of sessions ?? []) {
    const date = civil(session.startedAt);
    byDay.set(date, (byDay.get(date) ?? 0) + states.get(session.id)!.focusedMs);
  }
  const dates = Array.from({ length: 7 }, (_, index) => addDays(from, index));
  const largest = Math.max(60_000, ...byDay.values());
  const total = [...byDay.values()].reduce((sum, value) => sum + value, 0);
  const pomodoros = [...states.values()].reduce((sum, state) => sum + state.pomodoros, 0);

  return (
    <section ref={reveal} className="focus-history" aria-labelledby="focus-history-title">
      <div className="focus-history-head">
        <h2 id="focus-history-title">{t("Histórico")}</h2>
        <div className="done-period">
          <button type="button" className="icon-btn" aria-label={t("Semana anterior")} onClick={() => setFrom(addDays(from, -7))}><IconChevronLeft /></button>
          <span aria-live="polite">{rangeLabel(from, to)}</span>
          <button type="button" className="icon-btn" aria-label={t("Próxima semana")} disabled={to >= today}
            onClick={() => setFrom(addDays(from, 7))}><IconChevronRight /></button>
        </div>
      </div>
      {!sessions ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} skeleton={<HistorySkeleton />} /> : <>
        <p className="focus-week">
          <strong>{focusMinutes(total)}</strong> {t("de foco")} · {pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [pomodoros])}
        </p>
        <div className="done-bars" data-mode="week" role="list" aria-label={t("Foco por dia")}>
          {dates.map((date) => {
            const value = byDay.get(date) ?? 0;
            return (
              <div key={date} role="listitem" className="focus-bar" aria-label={`${shortDate(date)} · ${focusMinutes(value)}`}>
                <span className="done-bar-value">{date > today ? "" : Math.floor(value / 60_000)}</span>
                <i style={{ height: `${value / largest * 68}px` }} />
                <span className="done-bar-label">{weekdayShort(date)}</span>
              </div>
            );
          })}
        </div>
        {!sessions.length ? <div className="empty">{t("Nenhuma sessão nesta semana.")}</div> : (
          <ul className="focus-sessions">
            {sessions.map((session) => (
              <SessionRow key={session.id} session={session} timezone={query.data!.timezone} date={civil(session.startedAt)}
                state={states.get(session.id)!} onOpen={() => onOpen(session.id)} />
            ))}
          </ul>
        )}
      </>}
    </section>
  );
}

function SessionRow({ session, timezone, date, state, onOpen }: {
  session: FocusSessionSummary; timezone: string; date: string; state: ReturnType<typeof focusState>; onOpen: () => void;
}) {
  const t = useT();
  const { timeFormat } = useApp();
  const planned = session.completions.filter(({ planned }) => planned).length;
  const done = session.completions.length;
  return (
    <li>
      <button type="button" className="focus-session" onClick={onOpen}>
        <span className="focus-session-when">
          {shortDate(date)} · {formatInstantTime(session.startedAt, timezone, timeFormat)}–{session.endedAt ? formatInstantTime(session.endedAt, timezone, timeFormat) : t(PHASE_NAMES[state.phase])}
        </span>
        <span className="focus-session-numbers">
          {focusMinutes(state.focusedMs)} · {state.pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [state.pomodoros])}
          {" · "}{done === 1 ? t("1 concluída") : t("{0} concluídas", [done])}
          {session.scope.kind !== "free" && done > 0 && ` (${t("{0} do plano", [planned])})`}
        </span>
        {session.note && <span className="focus-session-note">{session.note}</span>}
      </button>
    </li>
  );
}
