"use client";

import { useReadReveal } from "./motion";
import { Skeleton, SkeletonBlock, SkeletonRows } from "./skeleton";
import { useRef, useState, type KeyboardEvent } from "react";
import type { Frequency, HistorySlot, TaskHistory as History } from "@feito/core/types";
import { api, errorMessage } from "../client/api";
import { addDays, monthShort, monthStart, shortDate, weekday } from "../client/dates";
import { useQuery } from "../client/store";
import { ActivityLegend, ActivityMap, type ActivityLevel } from "./activity-map";
import { useT } from "./language";

type Translate = ReturnType<typeof useT>;

const DONE_LEVELS = [1, 1, 1, 1] as const;
const LEVEL: Record<HistorySlot["state"], ActivityLevel> = { done: 4, late: 2, missed: 0, pending: 0 };
const MONTHS = 12;
const RECENT: Record<Frequency, { slots: number; text: string }> = {
  daily: { slots: 30, text: "Feita em {0} dos últimos {1} dias" },
  weekdays: { slots: 30, text: "Feita em {0} dos últimos {1} dias úteis" },
  weekly: { slots: 12, text: "Feita em {0} das últimas {1} semanas" },
  monthly: { slots: 12, text: "Feita em {0} dos últimos {1} meses" },
  yearly: { slots: 12, text: "Feita em {0} dos últimos {1} anos" },
};
/** A task done on work days shows each day, like a daily one. */
const byDay = (frequency: Frequency) => frequency === "daily" || frequency === "weekdays";

/** Histórico de uma tarefa recorrente, no detalhe. */
export function TaskHistory({ taskId, frequency, variant }: {
  taskId: string; frequency: Frequency; variant: "desktop" | "mobile";
}) {
  const t = useT();
  const { data, error, loading, reload } = useQuery<History>(`history:task:${taskId}`, () => api.tasks.history(taskId));
  const reveal = useReadReveal<HTMLElement>(data ? true : error && !loading ? undefined : false, {
    selector: ":scope > :not(.th-h)",
  });
  return (
    <section ref={reveal} className={`th th-${variant}`} aria-label={t("Histórico")}>
      <h3 className="th-h">{t("Histórico")}</h3>
      {data ? <Content history={data} /> : error && !loading ? (
        <div className="th-error">
          <span role="alert">{errorMessage(error)}</span>
          <button type="button" className="btn" onClick={reload}>{t("Tentar de novo")}</button>
        </div>
      ) : <div className={`th-loading ${byDay(frequency) ? "daily" : frequency}`}><Skeleton>
        <SkeletonRows kind="text" rows={2} />
        <div className={`sk-activity-cells sk-${byDay(frequency) ? "daily" : frequency}`}>
          {Array.from({ length: byDay(frequency) ? 28 : 12 }, (_, index) => <SkeletonBlock key={index} width="100%" height={18} />)}
        </div>
      </Skeleton></div>}
    </section>
  );
}

function Content({ history }: { history: History }) {
  const t = useT();
  const { frequency, slots } = history;
  // A ocorrência aberta ainda pode ser feita, então não entra na conta.
  const closed = slots.filter(({ state }) => state !== "pending");
  if (!frequency || !closed.length) return <p className="sub">{t("O histórico começa na primeira conclusão.")}</p>;
  return (
    <>
      <div>
        <p className="th-headline">{headline(closed, frequency, t)}</p>
        <p className="sub">{detail(closed, frequency, t)}</p>
      </div>
      {byDay(frequency) ? <DailyMap history={history} /> : <OccurrenceMap history={history} frequency={frequency} />}
    </>
  );
}

const isDone = ({ state }: HistorySlot) => state === "done" || state === "late";

function headline(closed: HistorySlot[], frequency: Frequency, t: Translate) {
  const { slots, text } = RECENT[frequency];
  const recent = closed.slice(-slots);
  const done = recent.filter(isDone).length;
  if (recent.length === 1) return done ? t("Feita uma vez até agora") : t("Ainda não foi feita");
  return t(text, [done, recent.length]);
}

function detail(closed: HistorySlot[], frequency: Frequency, t: Translate) {
  const { slots } = RECENT[frequency];
  if (byDay(frequency)) {
    const before = closed.slice(-2 * slots, -slots);
    return before.length === slots ? t("Nos 30 dias anteriores, foram {0}.", [before.filter(isDone).length]) : null;
  }
  const done = closed.slice(-slots).filter(isDone);
  const late = done.filter(({ state }) => state === "late").length;
  if (done.length < 2) return null;
  if (!late) return t("Todas no prazo.");
  return late === 1 ? t("Uma delas com atraso.") : t("{0} delas com atraso.", [late]);
}

function stateText(slot: HistorySlot | undefined, frequency: Frequency, t: Translate) {
  if (!slot) return t("sem repetição prevista");
  if (slot.state === "pending") return t("em aberto");
  if (slot.state === "missed") return t("não concluída");
  if (slot.state === "late") {
    return slot.daysLate === 1 ? t("concluída com 1 dia de atraso") : t("concluída com {0} dias de atraso", [slot.daysLate]);
  }
  return byDay(frequency) ? t("concluída") : t("concluída no prazo");
}

function DailyMap({ history }: { history: History }) {
  const t = useT();
  const byDate = new Map(history.slots.map((slot) => [slot.date, slot]));
  const first = history.slots[0].date;
  return (
    <ActivityMap start={addDays(first, -((weekday(first) + 6) % 7))} end={history.referenceDate} from={first}
      open={history.slots.find(({ state }) => state === "pending")?.date}
      label={t("Histórico por dia")} hint={t("Cada quadrado é um dia.")} levels={DONE_LEVELS}
      count={(date) => { const slot = byDate.get(date); return slot && isDone(slot) ? 1 : 0; }}
      describe={(_, date) => stateText(byDate.get(date), "daily", t)}
      legend={[{ level: LEVEL.done, label: t("Feita") }, { level: LEVEL.missed, label: t("Não feita") }]} />
  );
}

/** Semanal e mensal: uma coluna por mês, com um quadrado por ocorrência. */
function OccurrenceMap({ history, frequency }: { history: History; frequency: Frequency }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  // Uma ocorrência feita antes da hora pode cair no mês que vem.
  const latest = history.slots.at(-1)!.date;
  const last = monthStart(latest > history.referenceDate ? latest : history.referenceDate);
  const months = Array.from({ length: MONTHS }, (_, index) => monthStart(last, index + 1 - MONTHS))
    .map((month) => ({ month, slots: history.slots.filter(({ date }) => monthStart(date) === month) }));
  const shown = months.slice(months.findIndex(({ slots }) => slots.length));
  const slots = shown.flatMap((month) => month.slots);
  const tabStop = slots.some(({ date }) => date === focused) ? focused : latest;
  const text = (slot: HistorySlot) => `${shortDate(slot.date)} · ${stateText(slot, frequency, t)}`;
  const current = slots.find(({ date }) => date === pointed);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const index = slots.findIndex((slot) => slot.date === date);
    let target: HistorySlot | undefined;
    if (event.key === "ArrowUp") target = slots[index - 1];
    else if (event.key === "ArrowDown") target = slots[index + 1];
    else {
      const columns = shown.map((month) => month.slots).filter((column) => column.length);
      const column = columns.findIndex((items) => items.includes(slots[index]));
      const next = columns[column + (event.key === "ArrowLeft" ? -1 : 1)];
      target = next?.[Math.min(columns[column].indexOf(slots[index]), next.length - 1)];
    }
    if (target) root.current?.querySelector<HTMLElement>(`[data-date="${target.date}"]`)?.focus();
  };

  return (
    <div ref={root}>
      <div className="th-months" role="group" aria-label={t("Histórico por mês")}>
        {shown.map((month) => (
          <div key={month.month} className="th-month">
            <span aria-hidden="true">{monthShort(month.month, false).replace(".", "")}</span>
            {month.slots.map((slot) => (
              <button key={slot.date} type="button" className="amap-cell" data-date={slot.date} data-level={LEVEL[slot.state]}
                data-state={slot.state} tabIndex={slot.date === tabStop ? 0 : -1} aria-label={text(slot)}
                onClick={() => setPointed(slot.date)} onKeyDown={(event) => onKeyDown(event, slot.date)}
                onMouseEnter={() => setPointed(slot.date)} onMouseLeave={() => setPointed(null)}
                onFocus={() => { setFocused(slot.date); setPointed(slot.date); }} onBlur={() => setPointed(null)} />
            ))}
          </div>
        ))}
      </div>
      <div className="amap-foot">
        <span>{current ? text(current) : frequency === "weekly" ? t("Cada quadrado é uma semana.")
          : frequency === "yearly" ? t("Cada quadrado é um ano.") : t("Cada quadrado é um mês.")}</span>
        <ActivityLegend items={[
          { level: LEVEL.done, label: t("No prazo") }, { level: LEVEL.late, label: t("Com atraso") }, { level: LEVEL.missed, label: t("Não feita") },
        ]} />
      </div>
    </div>
  );
}
