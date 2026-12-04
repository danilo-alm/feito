"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { addDays, dayOfMonth, monthShort, rangeLabel, shortDate } from "../client/dates";
import { useT } from "./language";

const GAP = 3;
export type ActivityLevel = 0 | 1 | 2 | 3 | 4;

/** Um mapa não tem dado fora do período, então os limites são contagens fixas e não quantis do que está na tela. */
export const DAY_LEVELS = [1, 3, 5, 7] as const;
export const WEEK_LEVELS = [1, 4, 8, 12] as const;

export function activityLevel(count: number, levels: readonly [number, number, number, number]): ActivityLevel {
  if (count >= levels[3]) return 4;
  if (count >= levels[2]) return 3;
  if (count >= levels[1]) return 2;
  return count >= levels[0] ? 1 : 0;
}

export function ActivityLegend({ items }: { items: readonly { level: ActivityLevel; label: string }[] }) {
  return (
    <span className="amap-legend">
      {items.map(({ level, label }) => (
        <span key={label}><i className="amap-cell" data-level={level} aria-hidden="true" />{label}</span>
      ))}
    </span>
  );
}

/**
 * Mapa de conclusões: colunas de semanas, com um quadrado por dia ou por semana. Mostra as semanas mais
 * recentes que cabem na largura. O detalhe do quadrado apontado ou focado aparece na linha abaixo.
 */
export function ActivityMap({ start, end, unit = "day", label, count, describe, levels = unit === "day" ? DAY_LEVELS : WEEK_LEVELS,
  color, selected, onPick, from, open, hint, legend, minCell = 11 }: {
  /** Segunda-feira da primeira semana disponível. */
  start: string;
  /** Último dia, inclusive. */
  end: string;
  unit?: "day" | "week";
  label: string;
  /** Contagem do dia ou da semana que começa na data. */
  count: (date: string) => number;
  describe: (count: number, date: string) => string;
  levels?: readonly [number, number, number, number];
  /** Cor de base; o padrão é a cor de destaque. */
  color?: string;
  selected?: string | null;
  onPick?: (date: string) => void;
  /** Antes desta data não há o que medir: os quadrados ficam vazios e fora da navegação. */
  from?: string;
  /** Dia que ainda pode ser feito: aparece só com contorno. */
  open?: string;
  hint: string;
  legend?: readonly { level: ActivityLevel; label: string }[];
  minCell?: number;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [fitting, setFitting] = useState(0);
  const [pointed, setPointed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setFitting(Math.max(1, Math.floor((element.clientWidth + GAP) / (minCell + GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [minCell]);

  const weeks: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 7)) weeks.push(date);
  const shown = weeks.slice(-fitting || weeks.length);
  const dates = unit === "week" ? shown
    : shown.flatMap((week) => Array.from({ length: 7 }, (_, day) => addDays(week, day)).filter((date) => date <= end));
  const available = (date: string) => !from || (unit === "week" ? addDays(date, 6) : date) >= from;
  const tabStop = [focused, selected, dates.at(-1)].find((date) => date && dates.includes(date) && available(date));
  const name = (date: string) => unit === "week" ? rangeLabel(date, addDays(date, 6)) : shortDate(date);
  const text = (date: string) => `${name(date)} · ${describe(count(date), date)}`;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const steps: Record<string, number> = unit === "week"
      ? { ArrowLeft: -7, ArrowRight: 7 } : { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    root.current?.querySelector<HTMLElement>(`[data-date="${addDays(date, step)}"]:not(:disabled)`)?.focus();
  };

  return (
    <div className="amap" ref={root} style={{ "--amap-color": color, "--amap-weeks": shown.length } as CSSProperties}>
      <div className="amap-months" aria-hidden="true">
        {shown.map((week, index) => {
          // O mês entra na primeira semana que começa nele, com folga para não encostar na borda.
          const starts = index > 0 && index < shown.length - 1 && dayOfMonth(week) <= 7;
          return starts && <span key={week} style={{ gridColumn: index + 1 }}>{monthShort(week, false)}</span>;
        })}
      </div>
      <div className={`amap-grid by-${unit}`} role="group" aria-label={label}>
        {dates.map((date) => (
          <button key={date} type="button" className="amap-cell" data-date={date} data-level={activityLevel(count(date), levels)}
            data-state={date === open ? "pending" : undefined}
            disabled={!available(date)} tabIndex={date === tabStop ? 0 : -1} aria-label={text(date)}
            aria-pressed={onPick ? selected === date : undefined} onClick={() => { setPointed(date); onPick?.(date); }}
            onKeyDown={(event) => onKeyDown(event, date)}
            onMouseEnter={() => setPointed(date)} onMouseLeave={() => setPointed(null)}
            onFocus={() => { setFocused(date); setPointed(date); }} onBlur={() => setPointed(null)} />
        ))}
      </div>
      <div className="amap-foot">
        <span>{pointed && dates.includes(pointed) ? text(pointed) : hint}</span>
        {legend ? <ActivityLegend items={legend} /> : (
          <span className="amap-legend scale">{t("Menos")}
            {([0, 1, 2, 3, 4] as const).map((level) => <i key={level} className="amap-cell" data-level={level} aria-hidden="true" />)}
            {t("Mais")}</span>
        )}
      </div>
    </div>
  );
}
