"use client";

import { weekLoadText, type DayLoad, type WeekLoadData } from "../client/week-load";
import { useT } from "./language";

const BAR_HEIGHT = 48;
const COUNT_HEIGHT = 19;
export function WeekLoadSummary({ load }: { load: WeekLoadData }) {
  const t = useT();
  const [pace, worst] = weekLoadText(load, t);
  return (
    <div className="week-load">
      <p>{pace}</p>
      <p>{worst}</p>
    </div>
  );
}

/** Barra do dia, com a marca do ritmo. O dia que a contém diz os mesmos números no nome acessível. */
export function DayLoadBar({ day, scale }: { day: DayLoad; scale: number }) {
  const height = (count: number) => Math.round((count / scale) * BAR_HEIGHT);
  return (
    <span className={`day-load${day.over ? " over" : ""}`} aria-hidden="true">
      <span className="track" style={{ height: BAR_HEIGHT + COUNT_HEIGHT }}>
        <span className="count" style={{ bottom: height(Math.max(day.count, day.usual)) + 3 }}>{day.count}</span>
        <span className="fill" style={{ height: height(day.count) }} />
        <span className="pace" style={{ bottom: height(day.usual) }} />
      </span>
    </span>
  );
}

export function WeekLoadLegend() {
  const t = useT();
  return (
    <div className="week-load-legend">
      <span><i className="pace" aria-hidden="true" />{t("Seu ritmo nesse dia da semana, pelas últimas 8 semanas")}</span>
      <span><i className="over" aria-hidden="true" />{t("Acima do ritmo")}</span>
    </div>
  );
}
