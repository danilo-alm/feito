"use client";
import { useState, type ReactNode } from "react";
import { dayOfMonth, monthShort, weekday, weekHead } from "../client/dates";
import { IconChevronLeft, IconChevronRight } from "./icons";
import { useT } from "./language";
import { MonthScroller } from "./pickers";
import { Dialog } from "./ui";

/**
 * Cabeçalho de "Em breve" no celular: o mês, que abre o calendário para escolher onde a semana começa,
 * e as setas de semana. Os dias anteriores a `min` não podem ser escolhidos.
 */
export function WeekMonthBar({ date, min, reference, onPick, onPrevious, onNext }: {
  date: string; min: string; reference: string;
  onPick: (date: string) => void; onPrevious?: () => void; onNext: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="week-bar">
      <button type="button" className="week-month" aria-haspopup="dialog" aria-expanded={open}
        aria-label={t("{0}, escolher data", [monthShort(date)])} onClick={() => setOpen(true)}>
        {monthShort(date)}<IconChevronRight />
      </button>
      <button type="button" className="icon-btn" aria-label={t("Semana anterior")} disabled={!onPrevious} onClick={onPrevious}><IconChevronLeft /></button>
      <button type="button" className="icon-btn" aria-label={t("Próxima semana")} onClick={onNext}><IconChevronRight /></button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Escolher data")}>
        <div className="week-picker">
          <MonthScroller value={date} reference={reference} min={min} onPick={(next) => { onPick(next); setOpen(false); }} />
        </div>
      </Dialog>
    </div>
  );
}

/** Faixa de dias no celular: sete colunas com a inicial e o número; o dia escolhido fica num círculo. */
export function WeekStrip({ dates, selected, label, extra, onPick }: {
  dates: string[]; selected: string; label: (date: string) => string; onPick: (date: string) => void;
  /** Conteúdo abaixo do número, já descrito em `label`. */
  extra?: (date: string) => ReactNode;
}) {
  const t = useT();
  const heads = weekHead();
  return (
    <div className="week-strip" role="group" aria-label={t("Dias da semana")}>
      {dates.map((date) => {
        const day = dayOfMonth(date);
        const on = date === selected;
        return (
          <button key={date} type="button" className={`day-btn${on ? " on" : ""}`} aria-pressed={on}
            aria-label={label(date)} onClick={() => onPick(date)}>
            <span className="w">{heads[weekday(date)]}</span>
            <span className="n">{day === 1 && <span className="m">{monthShort(date, false)}</span>}{day}</span>
            {extra?.(date)}
          </button>
        );
      })}
    </div>
  );
}
