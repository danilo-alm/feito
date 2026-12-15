"use client";
import { ListSkeleton } from "./skeleton";
import { getLocale, translate as t } from "../client/locale";
import { useT } from "./language";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  dateLabel, dayMonthLong, dayOfMonth, daysBetween, dueTone, durationLabel, formatTime, longDate, monthHeading,
  monthShort, monthStart, parseDueInput, recurrenceLabel, shortDate, timeRange, timeSuggestions, clockNow,
  durationAmount, durationUnit, parseDuration, timeEnd, type DurationUnit,
  weekdayLong, weekdayShort, weekHead,
} from "../client/dates";
import { DATE_SHEET_HEIGHT, DATE_SHEET_SCROLL_THRESHOLD, datePickerDays, datePickerMonths, datePickerWeek, useDatePickerDraft } from "../client/date-picker";
import { moveFocus } from "../client/focus-modality";
import { api } from "../client/api";
import { tagColor } from "../client/colors";
import { useQuery } from "../client/store";
import { PRIORITY_NAMES, quickDates, REPEAT_PRESETS } from "../client/task-options";
import type { Frequency, Label, Priority, ProjectPage, RecurrenceOptions } from "@feito/core/types";
import { useApp } from "./app";
import {
  DueIcon, IconBan, IconCalendar, IconCalendarDay, IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconClock, IconEdit, IconFlag, IconInbox,
  IconMinus, IconNextWeek, IconPlus, IconRepeat, IconSearch, IconSofa, IconSun, IconTag, IconX,
} from "./icons";
import { SelectMenu } from "./select-menu";
import { ProjectGlyph } from "./project-style";
import { Collapse } from "./motion";
import { Popover, ReadFallback, useExpandableSheet, useIsMobile, useIsTouch, usePopoverSheet, useSheet } from "./ui";

export { PRIORITY_NAMES };

export function PriorityMenu({ value, onPick }: { value: Priority; onPick: (priority: Priority) => void }) {
  const t = useT();
  const sheet = !!useSheet();
  return (
    <div className="menu priority-menu" role="listbox" aria-label={t("Prioridade")}>
      {([1, 2, 3, 4] as Priority[]).map((priority) => (
        <button key={priority} type="button" role="option" aria-selected={value === priority} className={`mi p${priority}`}
          onClick={() => onPick(priority)}>
          <IconFlag style={{ color: "var(--pc)" }} />
          {/* Na folha, a última opção é só "Sem prioridade". */}
          <span style={{ flex: 1 }}>{sheet && priority === 4 ? t(PRIORITY_NAMES[4]) : `P${priority} · ${t(PRIORITY_NAMES[priority])}`}</span>
          {value === priority && <IconCheck />}
        </button>
      ))}
    </div>
  );
}

export type RepeatRule = { frequency: Frequency } & RecurrenceOptions;

/** A rule with options beyond the presets: an interval, a count from completion or an end. */
const isCustom = (rule: RepeatRule) => (rule.interval ?? 1) > 1 || rule.basis === "completion" || !!rule.endsAtDeadline;
/** Same rule, ignoring how the defaults are written. */
export const sameRepeat = (a: RepeatRule | null, b: RepeatRule | null) => a === b || (!!a && !!b
  && a.frequency === b.frequency && (a.interval ?? 1) === (b.interval ?? 1)
  && (a.basis ?? "scheduled") === (b.basis ?? "scheduled") && !!a.endsAtDeadline === !!b.endsAtDeadline);

// A Monday and a Friday, to name the work week in the current language.
const MONDAY = "2024-01-01";
const FRIDAY = "2024-01-05";

/** `date` é a data da tarefa (ou a de hoje, se ainda não tem): cada opção diz quando a repetição volta. */
export function RepeatMenu({ value, date, onPick, onCustom }: {
  value: RepeatRule | null; date: string; onPick: (value: RepeatRule | null) => void; onCustom: () => void;
}) {
  const t = useT();
  const sheet = !!useSheet();
  const custom = !!value && isCustom(value);
  const hints: Record<Frequency, string> = {
    daily: "",
    weekly: weekdayLong(date),
    weekdays: `(${weekdayShort(MONDAY)} - ${weekdayShort(FRIDAY)})`,
    monthly: t("no dia {0}", [dayOfMonth(date)]),
    yearly: t("em {0}", [dayMonthLong(date)]),
  };
  const presets = REPEAT_PRESETS.map(({ frequency, label }) => ({ frequency, label: t(label), hint: hints[frequency] }));
  const option = (key: string, selected: boolean, label: string, hint: string, onClick: () => void, icon = <IconRepeat />) => (
    <button key={key} type="button" role="option" aria-selected={selected} className="mi" onClick={onClick}>
      {sheet && icon}
      <span className="mi-text">
        <span>{label}{!sheet && hint && <span className="mi-hint"> {hint}</span>}</span>
        {sheet && hint && <span className="sub">{hint}</span>}
      </span>
      {selected && <IconCheck />}
    </button>
  );
  return (
    <div className="menu repeat-menu" role="listbox" aria-label={t("Repetir")}>
      {presets.map((preset) => option(preset.frequency, !custom && value?.frequency === preset.frequency, preset.label, preset.hint,
        () => onPick({ frequency: preset.frequency })))}
      {option("custom", custom, t("Personalizar…"), custom ? recurrenceLabel(value) : "", onCustom, <IconEdit />)}
      {value && option("none", false, t("Não repetir"), "", () => onPick(null), <IconMinus />)}
    </div>
  );
}

type Unit = Exclude<Frequency, "weekdays">;
const UNITS: Record<Unit, [one: string, many: string]> = {
  daily: ["Dia", "Dias"], weekly: ["Semana", "Semanas"], monthly: ["Mês", "Meses"], yearly: ["Ano", "Anos"],
};

/** Repetição com intervalo, base na conclusão e fim no prazo. */
function CustomRepeat({ value, deadline, onSave, onCancel }: {
  value: RepeatRule | null; deadline: string | null; onSave: (rule: RepeatRule) => void; onCancel: () => void;
}) {
  const t = useT();
  const sheet = !!useSheet();
  const id = useId();
  const [basis, setBasis] = useState(value?.basis ?? "scheduled");
  const [interval, setInterval] = useState(String(value?.frequency === "weekdays" ? 1 : value?.interval ?? 1));
  const [unit, setUnit] = useState<Unit>(value && value.frequency !== "weekdays" ? value.frequency : "daily");
  const [ends, setEnds] = useState(value?.endsAtDeadline ? "deadline" : "never");
  const count = Number(interval);
  const valid = Number.isInteger(count) && count >= 1 && count <= 999;
  const radio = <T extends string>(name: string, current: T, option: T, label: string, pick: (value: T) => void, disabled = false) => (
    <label className="repeat-radio">
      <input type="radio" name={`${id}-${name}`} value={option} checked={current === option} disabled={disabled} onChange={() => pick(option)} />
      <span>{label}</span>
    </label>
  );
  return (
    <form className="repeat-form" noValidate onKeyDown={(event) => event.stopPropagation()} onSubmit={(event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!valid) return;
      onSave({
        frequency: unit, ...count > 1 && { interval: count }, ...basis === "completion" && { basis },
        ...ends === "deadline" && deadline && { endsAtDeadline: true },
      });
    }}>
      {!sheet && <h3 className="repeat-form-title">{t("Repetição personalizada")}</h3>}
      <fieldset>
        <legend>{t("Com base na:")}</legend>
        {radio("basis", basis, "scheduled", t("Data agendada"), setBasis)}
        {radio("basis", basis, "completion", t("Data de conclusão"), setBasis)}
      </fieldset>
      <fieldset>
        <legend id={`${id}-every`}>{t("Cada")}</legend>
        <div className="repeat-every">
          <input className="inline-input" type="number" inputMode="numeric" min={1} max={999} step={1} value={interval}
            aria-labelledby={`${id}-every`} aria-invalid={!valid || undefined} data-autofocus
            onChange={(event) => setInterval(event.target.value)} />
          <SelectMenu id={`${id}-unit`} label={t("Unidade")} value={unit} nested
            options={(Object.keys(UNITS) as Unit[]).map((option) => ({ value: option, label: t(UNITS[option][count > 1 ? 1 : 0]) }))}
            onChange={setUnit} />
        </div>
        {!valid && <p role="alert" className="field-error">{t("Use um número de 1 a 999.")}</p>}
      </fieldset>
      <fieldset>
        <legend>{t("Termina em")}</legend>
        {radio("ends", ends, "never", t("Nunca"), setEnds)}
        {radio("ends", ends, "deadline", t("No prazo (incluído)"), setEnds, !deadline)}
        {!deadline && <p className="hint">{t("Defina um prazo na tarefa para terminar nele.")}</p>}
      </fieldset>
      <div className="time-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>{t("Cancelar")}</button>
        <button type="submit" className="btn primary" disabled={!valid}>{t("Salvar")}</button>
      </div>
    </form>
  );
}

/** Cópias da lista numa roleta em laço; a do meio fica centralizada quando o giro para. */
const WHEEL_COPIES = 5;
const WHEEL_MIDDLE = Math.floor(WHEEL_COPIES / 2);

function TimeWheel({ label, options, value, onChange, format, loop = false }: {
  label: string; options: number[]; value: number; onChange: (value: number) => void;
  format: (value: number) => string; loop?: boolean;
}) {
  const wheel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; y: number; top: number }>(null);
  const emitted = useRef<number | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const count = options.length;
  const copies = loop ? WHEEL_COPIES : 1;
  const middle = loop ? WHEEL_MIDDLE : 0;
  const rowHeight = (node: HTMLDivElement) => (node.firstElementChild as HTMLElement).offsetHeight;
  const rowOf = (node: HTMLDivElement) => Math.max(0, Math.min(count * copies - 1, Math.round(node.scrollTop / rowHeight(node))));
  const place = (node: HTMLDivElement, index: number) => { node.scrollTop = (middle * count + index) * rowHeight(node); };
  const emit = (option: number) => {
    emitted.current = option;
    if (option !== value) onChange(option);
  };

  useLayoutEffect(() => {
    // Só reposiciona quando o valor veio de fora da roleta, como um atalho.
    if (emitted.current === value) return;
    emitted.current = value;
    place(wheel.current!, Math.max(0, options.indexOf(value)));
    // `place` depende só da quantidade de opções.
  }, [value, count]);
  useEffect(() => () => clearTimeout(settle.current), []);

  const step = (node: HTMLDivElement, delta: number) => {
    const current = rowOf(node) % count;
    const next = loop ? (current + delta + count) % count : Math.max(0, Math.min(count - 1, current + delta));
    place(node, next);
    emit(options[next]);
  };

  return (
    <div ref={wheel} className="time-wheel" role="spinbutton" tabIndex={0} aria-label={label}
      aria-valuemin={options[0]} aria-valuemax={options[count - 1]} aria-valuenow={value} aria-valuetext={format(value)}
      onScroll={(event) => {
        const node = event.currentTarget;
        emit(options[rowOf(node) % count]);
        if (!loop) return;
        clearTimeout(settle.current);
        settle.current = setTimeout(() => {
          if (node.hasAttribute("data-dragging")) return;
          const row = rowOf(node);
          if (Math.floor(row / count) !== middle) place(node, row % count);
        }, 160);
      }}
      onKeyDown={(event) => {
        const node = event.currentTarget;
        const move = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        const edge = { Home: 0, End: count - 1 }[event.key];
        if (move === undefined && edge === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        if (move !== undefined) return step(node, move);
        place(node, edge!);
        emit(options[edge!]);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        drag.current = { pointer: event.pointerId, y: event.clientY, top: event.currentTarget.scrollTop };
      }}
      onPointerMove={(event) => {
        const node = event.currentTarget;
        const start = drag.current;
        if (!start || event.pointerId !== start.pointer || !(event.buttons & 1)) return;
        const distance = start.y - event.clientY;
        if (!node.hasPointerCapture(start.pointer)) {
          if (Math.abs(distance) < 4) return;
          node.setPointerCapture(start.pointer);
          node.dataset.dragging = "";
        }
        node.scrollTop = start.top + distance;
      }}
      onLostPointerCapture={(event) => {
        const node = event.currentTarget;
        if (!node.hasAttribute("data-dragging")) return;
        drag.current = null;
        delete node.dataset.dragging;
        const row = rowOf(node);
        place(node, row % count);
        emit(options[row % count]);
      }}>
      {Array.from({ length: count * copies }, (_, row) => {
        const option = options[row % count];
        return (
          <div key={row} aria-hidden="true" className="time-wheel-row" data-selected={option === value}
            onClick={() => { place(wheel.current!, row % count); emit(option); }}>
            {format(option)}
          </div>
        );
      })}
    </div>
  );
}

const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockText = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const HOURS_24 = Array.from({ length: 24 }, (_, hour) => hour);
const HOURS_12 = Array.from({ length: 12 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);
const PERIODS = [0, 1];
const timeDigits = (value: number) => String(value).padStart(2, "0");

/** Roleta de hora e minuto para telas de toque. */
function ClockWheels({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const t = useT();
  const { timeFormat } = useApp();
  const twelve = timeFormat === "12h";
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const setHour = (next: number) => onChange(next * 60 + minute);
  return (
    <div className="time-wheels" data-period={twelve || undefined}>
      {twelve
        ? <TimeWheel label={t("Hora")} options={HOURS_12} value={hour % 12} loop format={(option) => String(option || 12)}
          onChange={(option) => setHour(option + (hour >= 12 ? 12 : 0))} />
        : <TimeWheel label={t("Hora")} options={HOURS_24} value={hour} loop format={timeDigits} onChange={setHour} />}
      <span className="time-colon" aria-hidden="true">:</span>
      <TimeWheel label={t("Minuto")} options={MINUTES} value={minute} loop format={timeDigits}
        onChange={(option) => onChange(hour * 60 + option)} />
      {twelve && (
        <TimeWheel label={t("Período")} options={PERIODS} value={hour >= 12 ? 1 : 0} format={(option) => option ? "PM" : "AM"}
          onChange={(option) => setHour(hour % 12 + option * 12)} />
      )}
    </div>
  );
}

/**
 * Campo de horário com sugestões, para teclado e mouse: a lista abre quando o texto tem um número,
 * por cima do formulário, abaixo do campo ou acima dele quando falta espaço.
 * Um texto que não é horário fica marcado como inválido.
 */
function TimeInput({ id, value, onChange }: { id: string; value: string | null; onChange: (time: string | null, valid: boolean) => void }) {
  const t = useT();
  const { timeFormat } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(value ? formatTime(value, timeFormat) : "");
  const [open, setOpen] = useState(false);
  const typed = /\d/.test(text) && text !== (value && formatTime(value, timeFormat));
  const options = typed ? timeSuggestions(text) : [];
  const [active, setActive] = useState(0);
  const current = Math.min(active, options.length - 1);
  const showList = open && options.length > 0;
  const invalid = text.trim() !== "" && timeSuggestions(text).length === 0 && text !== (value && formatTime(value, timeFormat));
  const example = formatTime("14:30", timeFormat);

  useEffect(() => {
    if (showList) list.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [showList, current]);

  const pick = (time: string) => {
    setText(formatTime(time, timeFormat));
    setOpen(false);
    onChange(time, true);
  };
  return (
    <div className="time-input">
      <input ref={input} id={id} className="inline-input" type="text" role="combobox" spellCheck={false} autoComplete="off" data-autofocus
        inputMode={timeFormat === "12h" ? "text" : "numeric"} placeholder={example}
        aria-expanded={showList} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={showList ? `${id}-${current}` : undefined}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
        value={text}
        onBlur={() => {
          setOpen(false);
          if (!text.trim()) return onChange(null, true);
          const [first] = typed ? timeSuggestions(text) : [];
          if (first) pick(first);
          else onChange(value, !invalid);
        }}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          setActive(0);
          setOpen(true);
          onChange(value, next.trim() === "" || timeSuggestions(next).length > 0);
        }}
        onKeyDown={(event) => {
          const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          if (move !== undefined && options.length) {
            event.preventDefault();
            setOpen(true);
            setActive(Math.max(0, Math.min(options.length - 1, current + move)));
          } else if (event.key === "Enter" && showList && options[current] && !event.nativeEvent.isComposing) {
            // Com a lista aberta, Enter escolhe a sugestão; o próximo Enter salva.
            event.preventDefault();
            pick(options[current]);
          }
        }} />
      {invalid && <div id={`${id}-error`} role="alert" className="field-error">{t("Digite um horário como {0}.", [example])}</div>}
      <Popover anchor={input.current} open={showList} onClose={() => setOpen(false)} label={t("Sugestões de horário")}
        role="listbox" id={`${id}-list`} width={input.current?.offsetWidth} clickThrough>
        <div ref={list} className="time-list">
          {options.map((time, index) => (
            <div key={time} id={`${id}-${index}`} role="option" className="time-option" aria-selected={index === current}
              onMouseDown={(event) => event.preventDefault()} onMouseMove={() => index !== current && setActive(index)}
              onClick={() => pick(time)}>
              <span>{formatTime(time, timeFormat)}</span>
              {time === value && <IconCheck />}
            </div>
          ))}
        </div>
      </Popover>
    </div>
  );
}

const DURATION_UNITS: Record<DurationUnit, [one: string, many: string]> = { minutes: ["Minuto", "Minutos"], hours: ["Hora", "Horas"] };
/** Quanto as setas somam ou tiram em cada unidade. */
const DURATION_STEP: Record<DurationUnit, number> = { minutes: 15, hours: 30 };

/** Horário e duração da tarefa. Sem horário, a tarefa também fica sem duração. */
function TimeForm({ time, durationMinutes, onSave, onCancel }: {
  time: string | null; durationMinutes: number | null;
  onSave: (time: string | null, durationMinutes: number | null) => void; onCancel: () => void;
}) {
  const t = useT();
  const { timezone, timeFormat } = useApp();
  const id = useId();
  const roulette = useIsMobile() && useIsTouch();
  const [value, setValue] = useState(() => time ?? (roulette ? clockText((Math.floor(clockMinutes(clockNow(timezone)) / 60) + 1) % 24 * 60) : null));
  const [valid, setValid] = useState(true);
  const [unit, setUnit] = useState(() => durationUnit(durationMinutes));
  const [amount, setAmount] = useState(() => durationMinutes ? durationAmount(durationMinutes, unit) : "");
  const duration = parseDuration(amount, unit);
  const durationValid = !Number.isNaN(duration);
  const count = Number(amount.replace(",", "."));
  const changeUnit = (next: DurationUnit) => {
    // A duração continua a mesma: 90 minutos viram 1,5 hora.
    if (duration && durationValid) setAmount(durationAmount(duration, next));
    setUnit(next);
  };
  const end = value && duration && durationValid ? timeEnd(value, duration) : null;
  // Sempre ativa: o horário só vale ao sair do campo, e um campo desativado sairia da ordem do Tab.
  const hint = !value ? t("Defina a hora primeiro")
    : !durationValid ? t("Digite de 1 min a 24 h.")
    : end ? t(end.nextDay ? "Termina amanhã às {0} · {1}" : "Termina às {0} · {1}", [formatTime(end.end, timeFormat), durationLabel(duration!)])
    : t("Sem duração");
  return (
    <form className="time-form" data-roulette={roulette || undefined} noValidate
      onKeyDown={(event) => event.stopPropagation()}
      onSubmit={(event) => {
        // Portal: o envio ainda sobe até o formulário do editor de tarefa.
        event.preventDefault();
        event.stopPropagation();
        if (valid && (!value || durationValid)) onSave(value, value ? duration : null);
      }}>
      <div className="time-form-row">
        <label className="lbl" htmlFor={`${id}-time`}>{t("Hora")}</label>
        {roulette
          ? <ClockWheels minutes={clockMinutes(value!)} onChange={(minutes) => setValue(clockText(minutes))} />
          : <TimeInput id={`${id}-time`} value={value} onChange={(next, ok) => { setValue(next); setValid(ok); }} />}
      </div>
      <div className="time-form-row">
        <label className="lbl" htmlFor={`${id}-duration`}>{t("Duração")}</label>
        <div className="time-duration">
          <div className="repeat-every">
            {/* Texto, não number: aceita vírgula decimal ("1,5") em qualquer navegador. */}
            <input id={`${id}-duration`} className="inline-input" type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
              placeholder="—" value={amount} aria-invalid={(value && !durationValid) || undefined}
              aria-describedby={`${id}-duration-hint`}
              onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, ""))}
              onKeyDown={(event) => {
                const move = { ArrowUp: 1, ArrowDown: -1 }[event.key];
                if (move === undefined) return;
                event.preventDefault();
                const step = DURATION_STEP[unit];
                const current = duration && durationValid ? duration : 0;
                const next = Math.min(24 * 60, Math.max(0, (Math.round(current / step) + move) * step));
                setAmount(next ? durationAmount(next, unit) : "");
              }} />
            <SelectMenu id={`${id}-unit`} label={t("Unidade")} value={unit} nested
              options={(Object.keys(DURATION_UNITS) as DurationUnit[]).map((option) => ({ value: option, label: t(DURATION_UNITS[option][count > 0 && count <= 1 ? 0 : 1]) }))}
              onChange={changeUnit} />
          </div>
          <p id={`${id}-duration-hint`} className={value && !durationValid ? "field-error" : "hint"} role={value && !durationValid ? "alert" : undefined}>{hint}</p>
        </div>
      </div>
      <div className="time-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>{t("Cancelar")}</button>
        <button type="submit" className="btn primary" disabled={!valid || (!!value && !durationValid)}>{t("Salvar")}</button>
      </div>
    </form>
  );
}

/** Horário, duração e repetição de uma tarefa, no pé do seletor de data. */
export type Schedule = {
  time: string | null;
  durationMinutes: number | null;
  repeat: RepeatRule | null;
  /** The custom repetition can end on it. */
  deadline: string | null;
  /** Subtasks and tasks with subtasks do not repeat. */
  canRepeat: boolean;
  onTime: (time: string | null, durationMinutes: number | null) => void;
  onRepeat: (repeat: RepeatRule | null) => void;
};

function ScheduleFoot({ schedule, date }: { schedule: Schedule; date: string }) {
  const t = useT();
  const { timeFormat } = useApp();
  const inSheet = !!useSheet();
  const [open, setOpen] = useState<"time" | "repeat" | "custom" | null>(null);
  const timeButton = useRef<HTMLButtonElement>(null);
  const repeatButton = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(null);
  const done = (button: HTMLButtonElement | null, apply: () => void) => {
    close();
    apply();
    moveFocus(button);
  };
  const { time, durationMinutes, repeat } = schedule;
  const toggle = (which: "time" | "repeat") => setOpen(open === which || (which === "repeat" && open === "custom") ? null : which);
  return (
    <div className="due-foot">
      <div className="due-foot-item">
        <button ref={timeButton} type="button" className={`due-foot-btn${time ? " on" : ""}`} aria-haspopup="dialog" aria-expanded={open === "time"}
          aria-label={time ? t("Hora: {0}", [timeRange(time, durationMinutes, timeFormat)]) : t("Hora")} onClick={() => toggle("time")}>
          <IconClock /><span>{inSheet || !time ? t("Hora") : timeRange(time, durationMinutes, timeFormat)}</span>
          {inSheet && <span className="due-foot-value" aria-hidden="true">{time ? timeRange(time, durationMinutes, timeFormat) : t("Nenhum")}</span>}
        </button>
        {time && (
          <button type="button" className="icon-btn due-foot-clear" aria-label={t("Remover horário")} data-tooltip={t("Remover horário")}
            onClick={() => done(timeButton.current, () => schedule.onTime(null, null))}><IconX /></button>
        )}
      </div>
      {schedule.canRepeat && (
        <div className="due-foot-item">
          <button ref={repeatButton} type="button" className={`due-foot-btn${repeat ? " on" : ""}`} aria-haspopup="listbox"
            aria-expanded={open === "repeat" || open === "custom"}
            aria-label={repeat ? t("Repetir: {0}", [recurrenceLabel(repeat)]) : t("Repetir")} onClick={() => toggle("repeat")}>
            <IconRepeat /><span>{inSheet || !repeat ? t("Repetir") : recurrenceLabel(repeat)}</span>
            {inSheet && <span className="due-foot-value" aria-hidden="true">{repeat ? recurrenceLabel(repeat) : t("Nenhum")}</span>}
          </button>
          {repeat && (
            <button type="button" className="icon-btn due-foot-clear" aria-label={t("Não repetir")} data-tooltip={t("Não repetir")}
              onClick={() => done(repeatButton.current, () => schedule.onRepeat(null))}><IconX /></button>
          )}
        </div>
      )}
      <Popover anchor={timeButton.current} open={open === "time"} onClose={close} label={t("Hora")} sheet>
        <TimeForm time={time} durationMinutes={durationMinutes} onCancel={() => done(timeButton.current, () => {})}
          onSave={(next, duration) => done(timeButton.current, () => {
            if (next !== time || duration !== durationMinutes) schedule.onTime(next, duration);
          })} />
      </Popover>
      <Popover anchor={repeatButton.current} open={open === "repeat"} onClose={close} label={t("Repetir")} sheet>
        <RepeatMenu value={repeat} date={date} onCustom={() => setOpen("custom")}
          onPick={(rule) => done(repeatButton.current, () => { if (!sameRepeat(rule, repeat)) schedule.onRepeat(rule); })} />
      </Popover>
      <Popover anchor={repeatButton.current} open={open === "custom"} onClose={close} label={t("Repetição personalizada")} sheet>
        <CustomRepeat value={repeat} deadline={schedule.deadline} onCancel={() => done(repeatButton.current, () => {})}
          onSave={(rule) => done(repeatButton.current, () => { if (!sameRepeat(rule, repeat)) schedule.onRepeat(rule); })} />
      </Popover>
    </div>
  );
}

export function LabelPicker({ selected, onChange }: { selected: string[]; onChange: (update: (current: string[]) => string[]) => void }) {
  const t = useT();
  const id = useId();
  const app = useApp();
  const done = useSheet();
  const touch = useIsTouch();
  const labels = useQuery<{ labels: Label[] }>("labels", api.labels.list);
  const [text, setText] = useState("");
  const all = labels.data?.labels ?? [];
  const needle = text.trim().toLocaleLowerCase(getLocale());
  const visible = all.filter((label) => !needle || label.name.toLocaleLowerCase(getLocale()).includes(needle));
  const exact = all.some((label) => label.name.toLocaleLowerCase(getLocale()) === needle);
  const toggle = (id: string) => onChange((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const create = async () => {
    const name = text.trim();
    if (!name) return;
    const label = await app.run(() => api.labels.create(name), { success: t("Etiqueta “{0}” criada", [name]), revalidate: (key) => key === "nav" || key === "labels" });
    if (label) {
      onChange((current) => current.includes(label.id) ? current : [...current, label.id]);
      setText("");
      void labels.reload();
    }
  };
  const search = (
    <input id={id} className="inline-input" placeholder={t("Buscar ou criar etiqueta")} value={text} data-autofocus={done && touch ? undefined : true}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (labels.data && !exact) void create(); } }} />
  );
  return (
    // Na folha com toque, o foco inicial fica no painel: o teclado só abre quando a pessoa toca na busca.
    <div className="label-pop" tabIndex={done && touch ? -1 : undefined} data-autofocus={done && touch ? true : undefined}>
      <label className="sr-only" htmlFor={id}>{t("Buscar ou criar etiqueta")}</label>
      {done ? <div className="label-search"><IconSearch />{search}</div> : search}
      <div className="menu label-list" role="listbox" aria-multiselectable="true" aria-label={t("Etiquetas")}>
        {visible.map((label) => (
          <button key={label.id} type="button" role="option" aria-selected={selected.includes(label.id)} className="mi"
            onClick={() => toggle(label.id)}>
            <IconTag style={{ color: tagColor(label.id) }} />
            <span style={{ flex: 1 }}>{label.name}</span>
            {done
              ? <span className="label-check" aria-hidden="true">{selected.includes(label.id) && <IconCheck />}</span>
              : selected.includes(label.id) && <IconCheck />}
          </button>
        ))}
        {labels.data && needle && !exact && (
          <button type="button" className="mi label-create" onClick={() => void create()}>
            <IconPlus /><span>{t("Criar “")}{text.trim()}”</span>
          </button>
        )}
        {!labels.data && <ReadFallback {...labels} onRetry={labels.reload} skeleton={<ListSkeleton kind="menu" rows={3} />} />}
        {labels.data && !visible.length && !needle && <p className="hint" style={{ padding: 8 }}>{t("Nenhuma etiqueta ainda. Digite para criar.")}</p>}
      </div>
      {done && (
        <div className="label-foot">
          <button type="button" className="btn primary lg" onClick={done}>
            {!selected.length ? t("Concluir") : selected.length === 1 ? t("Concluir · 1 etiqueta") : t("Concluir · {0} etiquetas", [selected.length])}
          </button>
        </div>
      )}
    </div>
  );
}

/** Destino de uma tarefa. Um projeto que só tem a seção padrão é escolhido direto, sem perguntar a seção. */
export function DestinationPicker({ projectId, sectionId, onPick }: {
  projectId: string; sectionId: string | null; onPick: (projectId: string, sectionId: string | null) => void;
}) {
  const t = useT();
  const app = useApp();
  const [expanded, setExpanded] = useState<string | null>(projectId);
  /** Projeto clicado que ainda espera as seções para decidir se há o que perguntar. */
  const [clicked, setClicked] = useState<string | null>(null);
  const page = useQuery<ProjectPage>(expanded ? `project:${expanded}` : null, () => api.projects.get(expanded!));
  const loaded = page.data && page.data.project.id === expanded ? page.data : undefined;
  const inboxId = app.nav?.inbox.projectId ?? app.me.inboxProjectId;
  const projects = app.nav?.projects ?? [];
  useEffect(() => {
    if (!clicked || loaded?.project.id !== clicked) return;
    setClicked(null);
    if (!loaded.sections.length) onPick(clicked, null);
    // `onPick` muda a cada renderização; só o clique e as seções carregadas decidem.
  }, [clicked, loaded]);
  return (
    <div className="menu" style={{ maxHeight: 340, overflow: "auto", width: 280 }} role="listbox" aria-label={t("Destino")}>
      <button type="button" role="option" aria-selected={projectId === inboxId} className="mi" onClick={() => onPick(inboxId, null)}>
        <IconInbox /><span style={{ flex: 1 }}>{t("Entrada")}</span>{projectId === inboxId && <IconCheck />}
      </button>
      {!app.nav && <ReadFallback {...app.navRead} skeleton={<ListSkeleton kind="menu" rows={3} />} />}
      {projects.map((project) => {
        const sections = loaded?.project.id === project.id ? loaded.sections : undefined;
        const single = sections?.length === 0;
        const selected = single && projectId === project.id;
        return (
          <div key={project.id}>
            <button type="button" className="mi" role={single ? "option" : undefined}
              aria-selected={single ? selected : undefined} aria-expanded={single ? undefined : expanded === project.id}
              onClick={() => {
                if (single) return onPick(project.id, null);
                const next = expanded === project.id ? null : project.id;
                setExpanded(next);
                setClicked(next);
              }}>
              <ProjectGlyph id={project.id} /><span style={{ flex: 1 }}>{project.name}</span>{selected && <IconCheck />}
            </button>
            {expanded === project.id && !loaded && <div className="sk-nested">
              <ReadFallback {...page} onRetry={page.reload} skeleton={<ListSkeleton kind="menu" rows={2} />} />
            </div>}
            <Collapse open={!!sections?.length}>
              {!!sections?.length && [{ id: null, name: loaded!.project.defaultSectionName ?? t("Sem seção") }, ...sections].map((section) => (
                <button key={section.id ?? "none"} type="button" role="option" className="mi" style={{ paddingLeft: 36 }}
                  aria-selected={projectId === project.id && sectionId === section.id}
                  onClick={() => onPick(project.id, section.id)}>
                  <span style={{ flex: 1 }}>{section.name}</span>
                  {projectId === project.id && sectionId === section.id && <IconCheck />}
                </button>
              ))}
            </Collapse>
          </div>
        );
      })}
    </div>
  );
}

export function destinationLabel(app: ReturnType<typeof useApp>, projectId: string, sectionName?: string | null) {
  if (projectId === (app.nav?.inbox.projectId ?? app.me.inboxProjectId)) return t("Entrada");
  const project = app.nav?.projects.find((item) => item.id === projectId);
  return sectionName ? `${project?.name ?? t("Projeto")} / ${sectionName}` : project?.name ?? t("Projeto");
}

/**
 * Seletor de vencimento: campo de texto ("sexta", "25/12"…), atalhos e um calendário rolável
 * com os meses em sequência. É o mesmo no editor, no detalhe e no "Escolher data…" do menu da tarefa.
 * No toque, o foco inicial fica no painel: o teclado só abre quando a pessoa toca no campo.
 */
export function DatePicker({ value, reference, onPick, onClose, allowClear = true, autoFocus = false, clearLabel, schedule, min }: {
  value: string | null; reference: string; onPick: (date: string | null) => void; onClose: () => void; allowClear?: boolean; autoFocus?: boolean;
  min?: string;
  /** Name of the empty choice. Defaults to “Sem vencimento”. */
  clearLabel?: string;
  /** Time, duration and repetition of the task, at the foot of the picker. */
  schedule?: Schedule;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const touch = useIsTouch();
  const sheet = usePopoverSheet();
  const panel = useRef<HTMLDivElement>(null);
  const drawer = useExpandableSheet(sheet?.panel ?? panel, !!sheet, onClose);
  const [calendarOnly, setCalendarOnly] = useState(false);
  const draft = useDatePickerDraft(value, reference, min);
  const shownDate = sheet ? draft.date : value;
  // Quando o seletor substitui o conteúdo de um popover já aberto, o foco precisa entrar nele.
  useEffect(() => {
    if (autoFocus && touch) panel.current?.focus({ preventScroll: true });
  }, []);
  const parsed = !sheet && text.trim() ? parseDueInput(text, reference) : null;
  const typed = sheet ? draft.typed : parsed && (!min || parsed >= min) ? parsed : null;
  const apply = (date: string | null) => { onPick(date); onClose(); };
  const pick = sheet ? draft.choose : apply;
  const save = () => { if (draft.canSave) apply(draft.date); };
  const showCalendar = () => { drawer.expand(); setCalendarOnly(true); };

  const looks = {
    today: { icon: <IconCalendarDay day={dayOfMonth(reference)} />, className: "c-today" },
    tomorrow: { icon: <IconSun />, className: "c-tomorrow" },
    weekend: { icon: <IconSofa />, className: "c-weekend" },
    nextWeek: { icon: <IconNextWeek />, className: "c-week", full: true },
  };
  const options = quickDates(reference).filter(({ date }) => !min || date >= min).map(({ key, label, date }) => ({
    ...looks[key], date, label: key === "weekend" ? t("Este fim de semana") : t(label),
  }));

  return (
    <div ref={panel} className={sheet ? "due-pop date-sheet" : "due-pop"} tabIndex={-1} data-autofocus={touch || !!sheet || undefined}
      data-expanded={sheet ? drawer.expanded : undefined} style={sheet ? { "--date-sheet-rest": `${DATE_SHEET_HEIGHT * 100}dvh` } as React.CSSProperties : undefined}>
      {sheet && (
        <div className="date-sheet-header">
          <button type="button" className="sheet-grab" {...drawer.grabProps} aria-expanded={drawer.expanded}
            aria-label={drawer.expanded ? t("Reduzir painel") : t("Expandir painel")} />
          <div className="date-sheet-top">
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fechar (Esc)")}><IconX /></button>
            {calendarOnly && drawer.expanded
              ? <button type="button" className="date-sheet-title" onClick={() => setCalendarOnly(false)} aria-label={t("Mais opções")}>
                  {sheet.label}<IconChevronDown />
                </button>
              : <strong>{sheet.label}</strong>}
            <button type="button" className="icon-btn date-sheet-save" onClick={save} disabled={!draft.canSave}
              aria-label={t("Salvar")}><IconCheck /></button>
          </div>
        </div>
      )}
      <div className={sheet ? "date-sheet-body" : "due-body"}>
        {(!calendarOnly || !drawer.expanded) && (
          <>
            {/* O Enter do seletor não pode salvar a tarefa. */}
            <form className="due-input" onKeyDown={(event) => { if (event.key !== "Escape") event.stopPropagation(); }}
              onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); if (typed) sheet ? save() : apply(typed); }}>
              <input value={sheet ? draft.text : text} onChange={(event) => sheet ? draft.setInput(event.target.value) : setText(event.target.value)}
                placeholder={sheet ? t("Digite um vencimento: sexta, 25/12…") : t("Digite um vencimento")}
                aria-label={t("Digite um vencimento")} data-autofocus={!touch && !sheet || undefined}
                onFocus={sheet ? drawer.expand : undefined}
                autoFocus={autoFocus && !touch && !sheet} autoComplete="off" spellCheck={false} />
              {(!sheet ? text.trim() : draft.editing && draft.text.trim()) && (
                typed
                  ? <button type="submit" className={`due-typed tone-${dueTone(typed, reference)}`} aria-label={longDate(typed)}>
                      <DueIcon tone={dueTone(typed, reference)} day={dayOfMonth(typed)} />
                      <span>{`${shortDate(typed)} ${typed.slice(0, 4)}`}</span>
                      {Math.abs(daysBetween(reference, typed)) <= 1 && <span className="sub">{dateLabel(typed, reference)}</span>}</button>
                  : <p className="due-typed none">{t("Não reconheci essa data")}</p>
              )}
            </form>
            <div className="due-options">
              {options.map((option) => (
                <button key={option.label} type="button" className={`due-option${shownDate === option.date ? " on" : ""}`}
                  aria-pressed={sheet ? shownDate === option.date : undefined} onClick={() => pick(option.date)}>
                  <span className={`due-icon ${option.className}`}>{option.icon}</span>
                  <span className="due-name">{option.label}</span>
                  <span className="sub">{sheet ? weekdayShort(option.date).toLowerCase()
                    : "full" in option ? shortDate(option.date) : weekdayShort(option.date)}</span>
                </button>
              ))}
              {allowClear && (
                <button type="button" className={`due-option due-clear${shownDate ? "" : " on"}`}
                  aria-pressed={sheet ? !shownDate && !draft.editing : undefined} onClick={() => pick(null)}>
                  <span className="due-icon"><IconBan /></span><span className="due-name">{clearLabel ?? t("Sem vencimento")}</span>
                </button>
              )}
            </div>
          </>
        )}
        <MonthScroller value={shownDate} reference={reference} min={min} onPick={pick} onBrowse={sheet ? showCalendar : undefined}
          focusCalendar={calendarOnly && drawer.expanded} />
      </div>
      {schedule && <ScheduleFoot schedule={schedule} date={value ?? reference} />}
    </div>
  );
}

/** Calendário com os meses em sequência. `min` desabilita os dias anteriores. */
export function MonthScroller({ value, reference, onPick, min, onBrowse, focusCalendar }: {
  value: string | null; reference: string; onPick: (date: string) => void; min?: string;
  onBrowse?: () => void; focusCalendar?: boolean;
}) {
  const t = useT();
  // Na folha, os meses aparecem por extenso: "Dezembro 2026".
  const sheet = !!useSheet();
  const title = (month: string, withYear = true) => sheet ? monthHeading(month, withYear) : monthShort(month, withYear);
  // Keep the initial month range while a selection is being edited in the sheet.
  const [months] = useState(() => datePickerMonths(value, reference));
  const scrollStart = useRef(0);

  const scroller = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(monthStart(value ?? reference));

  const sectionOf = (month: string) => scroller.current?.querySelector<HTMLElement>(`[data-month="${month}"]`);
  const scrollTo = (month: string, behavior: ScrollBehavior = "smooth") => {
    const node = sectionOf(month);
    if (node && scroller.current) scroller.current.scrollTo({ top: node.offsetTop, behavior });
  };

  // Abre no mês da data escolhida (ou no atual), sem animação.
  useLayoutEffect(() => {
    const date = value ?? reference;
    const month = monthStart(date);
    const box = scroller.current;
    const section = sectionOf(month);
    if (!onBrowse || !box || !section) { scrollTo(month, "instant"); return; }
    const row = section.querySelector<HTMLElement>(`.cal-grid > :nth-child(${datePickerWeek(date) * 7 + 1})`);
    box.scrollTo({ top: row?.offsetTop ?? section.offsetTop, behavior: "instant" });
    scrollStart.current = box.scrollTop;
  }, []);

  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const top = box.scrollTop + 8;
    let current = months[0];
    for (const node of box.querySelectorAll<HTMLElement>("[data-month]")) {
      if (node.offsetTop <= top) current = node.dataset.month!;
    }
    setVisible(current);
    if (Math.abs(box.scrollTop - scrollStart.current) >= DATE_SHEET_SCROLL_THRESHOLD) {
      scrollStart.current = box.scrollTop;
      if (!focusCalendar) onBrowse?.();
    }
  };
  const scrollMonth = (month: string) => { onBrowse?.(); scrollTo(month); };

  const index = months.indexOf(visible);
  return (
    <div className="cal" data-calendar-focus={focusCalendar || undefined}>
      <div className="cal-head">
        <strong aria-live="polite">{title(visible)}</strong>
        <div className="cal-nav">
          <button type="button" className="icon-btn" aria-label={t("Mês anterior")} disabled={index <= 0}
            onClick={() => scrollMonth(months[index - 1])}><IconChevronLeft /></button>
          <button type="button" className="icon-btn cal-today" aria-label={t("Voltar para hoje")} data-tooltip={t("Hoje")}
            onClick={() => scrollMonth(monthStart(min ?? reference))}><span /></button>
          <button type="button" className="icon-btn" aria-label={t("Próximo mês")} disabled={index >= months.length - 1}
            onClick={() => scrollMonth(months[index + 1])}><IconChevronRight /></button>
        </div>
      </div>
      <div className="cal-week" aria-hidden="true">{weekHead().map((day, i) => <span key={i}>{day}</span>)}</div>
      {focusCalendar && value && <div className="date-sheet-selection">{longDate(value)}</div>}
      <div className="cal-scroll" ref={scroller} onScroll={onScroll}>
        {months.map((month, position) => (
          <section key={month} data-month={month} aria-label={title(month)}>
            {(position > 0 || !!onBrowse) && <h4 className="cal-month">{title(month, sheet || month.slice(0, 4) !== reference.slice(0, 4))}</h4>}
            <div className="cal-grid">
              {datePickerDays(month).map((date, index) => {
                if (!date) return <span key={`pad-${index}`} />;
                const state = date === value ? "picked" : date === reference ? "today" : date < reference ? "past" : "";
                return (
                  <button key={date} type="button" className={`cal-day ${state}`} aria-label={longDate(date)}
                    aria-pressed={date === value} aria-current={date === reference ? "date" : undefined}
                    disabled={min !== undefined && date < min}
                    onClick={() => onPick(date)}>{dayOfMonth(date)}</button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
