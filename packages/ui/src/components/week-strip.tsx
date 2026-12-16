"use client";
import { useRef, useState, type ReactNode } from "react";
import { dayOfMonth, monthShort, weekday, weekHead } from "../client/dates";
import { moveFocus } from "../client/focus-modality";
import { IconChevronRight } from "./icons";
import { useT } from "./language";
import { DatePicker, MonthScroller } from "./pickers";
import { Dialog, Popover, useIsMobile } from "./ui";

/** Abre o seletor da data que inicia a semana de Em breve. */
export function WeekDatePicker({ date, min, reference, label, onPick }: {
  date: string; min: string; reference: string; label?: string; onPick: (date: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const mobile = useIsMobile();
  const close = () => { setOpen(false); moveFocus(anchor.current); };
  return (
    <>
      <button ref={anchor} type="button" className="week-month" aria-haspopup="dialog" aria-expanded={open}
        aria-label={t("{0}, escolher data", [label ?? monthShort(date)])} onClick={() => setOpen(true)}>
        {label ?? monthShort(date)}<IconChevronRight />
      </button>
      {mobile ? (
        <Popover anchor={anchor.current} open={open} onClose={close} label={t("Escolher data")} sheet>
          <DatePicker value={date} reference={reference} min={min} allowClear={false} onClose={close}
            onPick={(next) => { if (next) onPick(next); }} />
        </Popover>
      ) : (
        <Dialog open={open} onClose={close} title={t("Escolher data")}>
          <div className="week-picker">
            <MonthScroller value={date} reference={reference} min={min} onPick={(next) => { onPick(next); close(); }} />
          </div>
        </Dialog>
      )}
    </>
  );
}

/** A semana no celular: as setas ao lado da pílula que abre o seletor, como no topo do desktop, e Hoje à direita. */
export function WeekMonthBar({ date, min, reference, label, current, previous, next, onPick, onCurrent }: {
  date: string; min: string; reference: string; label: string; current: boolean;
  /** Botões de semana anterior e próxima. */
  previous: ReactNode; next: ReactNode;
  onPick: (date: string) => void; onCurrent: () => void;
}) {
  const t = useT();
  return (
    <div className="week-bar">
      <div className="week-nav">
        {previous}
        <WeekDatePicker date={date} min={min} reference={reference} label={label} onPick={onPick} />
        {next}
      </div>
      <button type="button" className="week-month week-current" disabled={current} onClick={onCurrent}>{t("Hoje")}</button>
    </div>
  );
}

/** Faixa de dias no celular: sete colunas com a inicial e o número; o dia escolhido fica num círculo. */
export function WeekStrip({ dates, selected, label, onPick }: {
  dates: string[]; selected: string; label: (date: string) => string; onPick: (date: string) => void;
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
          </button>
        );
      })}
    </div>
  );
}
