"use client";
import { ListSkeleton } from "./skeleton";
import { getLocale, translate as t } from "../client/locale";
import { useT } from "./language";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  addDays, dateLabel, dayMonth, dayOfMonth, daysBetween, daysInMonth, dueTone, formatTime, longDate, monthHeading, monthShort, monthStart, nextWeek, parseDueInput, shortDate, timeSuggestions, clockNow,
  repeatHint, weekday, weekdayShort, weekend, weekHead,
} from "../client/dates";
import { api } from "../client/api";
import { tagColor } from "../client/colors";
import { useQuery } from "../client/store";
import type { Frequency, Label, Priority, ProjectPage } from "@feito/core/types";
import { useApp } from "./app";
import {
  DueIcon, IconBan, IconCalendar, IconCalendarDay, IconCheck, IconChevronLeft, IconChevronRight, IconFlag, IconInbox, IconNextWeek,
  IconMinus, IconPlus, IconRepeat, IconSearch, IconSofa, IconSun, IconTag,
} from "./icons";
import { ProjectGlyph } from "./project-style";
import { Collapse } from "./motion";
import { ReadFallback, useIsMobile, useIsTouch, useSheet } from "./ui";

export const PRIORITY_NAMES: Record<Priority, string> = {
  1: "Prioridade 1", 2: "Prioridade 2", 3: "Prioridade 3", 4: "Sem prioridade",
};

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

export const FREQUENCIES: { value: Frequency | null; label: string }[] = [
  { value: null, label: "Não repete" },
  { value: "daily", label: "Diária" },
  { value: "weekly", label: "Semanal, no mesmo dia da semana" },
  { value: "monthly", label: "Mensal, no mesmo dia do mês" },
];

/** Nomes curtos da folha, que mostra embaixo de cada um quando a tarefa volta. */
const FREQUENCY_SHORT: Record<Frequency | "none", string> = {
  none: "Não repete", daily: "Diária", weekly: "Semanal", monthly: "Mensal",
};

/** `date` é a data da tarefa (ou a de hoje, se ainda não tem): a folha a usa para dizer quando a repetição volta. */
export function RepeatMenu({ value, date, onPick }: { value: Frequency | null; date: string; onPick: (value: Frequency | null) => void }) {
  const t = useT();
  const sheet = !!useSheet();
  return (
    <div className="menu repeat-menu" role="listbox" aria-label={t("Repetir")}>
      {FREQUENCIES.map((option) => (
        <button key={option.value ?? "none"} type="button" role="option" aria-selected={value === option.value} className="mi"
          onClick={() => onPick(option.value)}>
          {sheet
            ? <>
              {option.value ? <IconRepeat /> : <IconMinus />}
              <span className="mi-text">
                <span>{t(FREQUENCY_SHORT[option.value ?? "none"])}</span>
                <span className="sub">{repeatHint(option.value, date)}</span>
              </span>
            </>
            : <span style={{ flex: 1 }}>{t(option.label)}</span>}
          {value === option.value && <IconCheck />}
        </button>
      ))}
    </div>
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
const TIME_PRESETS = [["Manhã", "09:00"], ["Tarde", "14:00"], ["Noite", "19:00"]] as const;
const HALF_HOURS = Array.from({ length: 48 }, (_, index) => clockText(index * 30));

function TimePresets({ value, onPick }: { value: string | null; onPick: (time: string) => void }) {
  const t = useT();
  const { timeFormat } = useApp();
  return (
    <div className="time-presets">
      {TIME_PRESETS.map(([name, time]) => (
        <button key={time} type="button" className="time-preset" aria-pressed={value === time} onClick={() => onPick(time)}>
          <span>{t(name)}</span><b>{formatTime(time, timeFormat)}</b>
        </button>
      ))}
    </div>
  );
}

/** Campo único com sugestões, para teclado e mouse. */
function TimeField({ value, onPick }: { value: string | null; onPick: (time: string | null) => void }) {
  const t = useT();
  const { timeFormat, timezone } = useApp();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const typed = text.trim() !== "";
  const options = typed ? timeSuggestions(text)
    : value && !HALF_HOURS.includes(value) ? [...HALF_HOURS, value].sort() : HALF_HOURS;
  const initial = () => {
    if (value) return options.indexOf(value);
    const now = clockMinutes(clockNow(timezone));
    const next = options.findIndex((time) => clockMinutes(time) > now);
    return next < 0 ? 0 : next;
  };
  const [active, setActive] = useState(initial);
  const current = Math.min(active, options.length - 1);
  const invalid = typed && options.length === 0;
  const example = formatTime("14:30", timeFormat);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: typed ? "nearest" : "center" });
  }, [current, typed]);

  return (
    <>
      <div className="time-field">
        <label className="lbl" htmlFor={`${id}-input`}>{t("Horário")}</label>
        <input id={`${id}-input`} className="inline-input" type="text" role="combobox" spellCheck={false} autoComplete="off"
          inputMode={timeFormat === "12h" ? "text" : "numeric"} data-autofocus
          aria-expanded={options.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={options.length ? `${id}-${current}` : undefined}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
          value={text} placeholder={value ? formatTime(value, timeFormat) : example}
          onChange={(event) => { setText(event.target.value); setActive(0); }}
          onKeyDown={(event) => {
            const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (move !== undefined && options.length) {
              event.preventDefault();
              setActive(Math.max(0, Math.min(options.length - 1, current + move)));
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              if (options[current]) onPick(options[current]);
            }
          }} />
        {invalid && <div id={`${id}-error`} role="alert" className="field-error">{t("Digite um horário como {0}.", [example])}</div>}
      </div>
      <TimePresets value={value} onPick={onPick} />
      {options.length > 0 && (
        <div ref={list} id={`${id}-list`} className="time-list" role="listbox" aria-label={t("Sugestões de horário")}>
          {options.map((time, index) => (
            <div key={time} id={`${id}-${index}`} role="option" className="time-option" aria-selected={index === current}
              onMouseDown={(event) => event.preventDefault()} onMouseMove={() => index !== current && setActive(index)}
              onClick={() => onPick(time)}>
              <span>{formatTime(time, timeFormat)}</span>
              {time === value && <IconCheck />}
            </div>
          ))}
        </div>
      )}
      {value && (
        <div className="time-actions">
          <button type="button" className="btn ghost" onClick={() => onPick(null)}>{t("Sem horário")}</button>
        </div>
      )}
    </>
  );
}

const HOURS_24 = Array.from({ length: 24 }, (_, hour) => hour);
const HOURS_12 = Array.from({ length: 12 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);
const PERIODS = [0, 1];
const timeDigits = (value: number) => String(value).padStart(2, "0");

/** Roleta de hora e minuto para telas de toque. */
function TimeRoulette({ value, onPick }: { value: string | null; onPick: (time: string | null) => void }) {
  const t = useT();
  const { timeFormat, timezone } = useApp();
  const twelve = timeFormat === "12h";
  const start = () => value ? clockMinutes(value) : (Math.floor(clockMinutes(clockNow(timezone)) / 60) + 1) % 24 * 60;
  const [time, setTime] = useState(start);
  useEffect(() => { if (value) setTime(clockMinutes(value)); }, [value]);
  const hour = Math.floor(time / 60);
  const minute = time % 60;
  const setHour = (next: number) => setTime(next * 60 + minute);

  return (
    <>
      <TimePresets value={value} onPick={onPick} />
      <div className="time-wheels" data-period={twelve || undefined}>
        {twelve
          ? <TimeWheel label={t("Hora")} options={HOURS_12} value={hour % 12} loop format={(option) => String(option || 12)}
            onChange={(option) => setHour(option + (hour >= 12 ? 12 : 0))} />
          : <TimeWheel label={t("Hora")} options={HOURS_24} value={hour} loop format={timeDigits} onChange={setHour} />}
        <span className="time-colon" aria-hidden="true">:</span>
        <TimeWheel label={t("Minuto")} options={MINUTES} value={minute} loop format={timeDigits}
          onChange={(option) => setTime(hour * 60 + option)} />
        {twelve && (
          <TimeWheel label={t("Período")} options={PERIODS} value={hour >= 12 ? 1 : 0} format={(option) => option ? "PM" : "AM"}
            onChange={(option) => setHour(hour % 12 + option * 12)} />
        )}
      </div>
      <div className="time-actions">
        {value && <button type="button" className="btn ghost" onClick={() => onPick(null)}>{t("Sem horário")}</button>}
        <button type="button" className="btn primary lg" onClick={() => onPick(clockText(time))}>
          {t("Salvar {0}", [formatTime(clockText(time), timeFormat)])}
        </button>
      </div>
    </>
  );
}

export function TimePicker({ value, onPick }: { value: string | null; onPick: (time: string | null) => void }) {
  const mobile = useIsMobile();
  const touch = useIsTouch();
  const roulette = mobile && touch;
  return (
    <div className="time-pop" data-roulette={roulette || undefined}>
      {roulette ? <TimeRoulette value={value} onPick={onPick} /> : <TimeField value={value} onPick={onPick} />}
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

const CALENDAR_MONTHS = 18;

/**
 * Seletor de vencimento: campo de texto ("sexta", "25/12"…), atalhos e um calendário rolável
 * com os meses em sequência. É o mesmo no editor, no detalhe e no "Escolher data…" do menu da tarefa.
 * No toque, o foco inicial fica no painel: o teclado só abre quando a pessoa toca no campo.
 */
export function DatePicker({ value, reference, onPick, onClose, allowClear = true, autoFocus = false, clearLabel }: {
  value: string | null; reference: string; onPick: (date: string | null) => void; onClose: () => void; allowClear?: boolean; autoFocus?: boolean;
  /** Name of the empty choice. Defaults to “Sem vencimento”. */
  clearLabel?: string;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const touch = useIsTouch();
  const sheet = !!useSheet();
  const panel = useRef<HTMLDivElement>(null);
  // Quando o seletor substitui o conteúdo de um popover já aberto, o foco precisa entrar nele.
  useEffect(() => {
    if (autoFocus && touch) panel.current?.focus({ preventScroll: true });
  }, []);
  const typed = text.trim() ? parseDueInput(text, reference) : null;
  const pick = (date: string | null) => { onPick(date); onClose(); };

  const options = [
    { label: t("Hoje"), date: reference, icon: <IconCalendarDay day={dayOfMonth(reference)} />, className: "c-today" },
    { label: t("Amanhã"), date: addDays(reference, 1), icon: <IconSun />, className: "c-tomorrow" },
    { label: sheet ? t("Fim de semana") : t("Este fim de semana"), date: weekend(reference), icon: <IconSofa />, className: "c-weekend" },
    { label: t("Próxima semana"), date: nextWeek(reference), icon: <IconNextWeek />, className: "c-week", full: true },
  ];

  // Na folha, "Sem vencimento" vai para o pé, abaixo do calendário.
  const clear = (
    <button type="button" className={`due-option due-clear${value ? "" : " on"}`} onClick={() => pick(null)}>
      <span className="due-icon"><IconBan /></span><span className="due-name">{clearLabel ?? t("Sem vencimento")}</span>
    </button>
  );

  return (
    <div ref={panel} className="due-pop" tabIndex={-1} data-autofocus={touch || undefined}>
      {/* Portal: eventos React ainda sobem até o formulário do editor; o Enter daqui não pode salvar a tarefa. */}
      <form className="due-input" onKeyDown={(event) => event.stopPropagation()}
        onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); if (typed) pick(typed); }}>
        <input value={text} onChange={(event) => setText(event.target.value)}
          placeholder={sheet ? t("Digite um vencimento: sexta, 25/12…") : t("Digite um vencimento")}
          aria-label={t("Digite um vencimento")} data-autofocus={!touch || undefined} autoFocus={autoFocus && !touch} autoComplete="off" spellCheck={false} />
        {text.trim() && (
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
          <button key={t(option.label)} type="button" className={`due-option${value === option.date ? " on" : ""}`}
            onClick={() => pick(option.date)}>
            <span className={`due-icon ${option.className}`}>{option.icon}</span>
            <span className="due-name">{t(option.label)}</span>
            <span className="sub">{sheet
              ? "full" in option ? dayMonth(option.date) : weekdayShort(option.date).toLowerCase()
              : "full" in option ? shortDate(option.date) : weekdayShort(option.date)}</span>
          </button>
        ))}
        {allowClear && !sheet && clear}
      </div>
      <MonthScroller value={value} reference={reference} onPick={pick} />
      {allowClear && sheet && clear}
    </div>
  );
}

/** Calendário com os meses em sequência. `min` desabilita os dias anteriores. */
export function MonthScroller({ value, reference, onPick, min }: {
  value: string | null; reference: string; onPick: (date: string) => void; min?: string;
}) {
  const t = useT();
  // Na folha, os meses aparecem por extenso: "Dezembro 2026".
  const sheet = !!useSheet();
  const title = (month: string, withYear = true) => sheet ? monthHeading(month, withYear) : monthShort(month, withYear);
  const first = monthStart(value && value < reference ? value : reference);
  const last = monthStart(value && value > reference ? value : reference, CALENDAR_MONTHS - 1);
  const months: string[] = [];
  for (let month = first; month <= last; month = monthStart(month, 1)) months.push(month);

  const scroller = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(monthStart(value ?? reference));

  const sectionOf = (month: string) => scroller.current?.querySelector<HTMLElement>(`[data-month="${month}"]`);
  const scrollTo = (month: string, behavior: ScrollBehavior = "smooth") => {
    const node = sectionOf(month);
    if (node && scroller.current) scroller.current.scrollTo({ top: node.offsetTop, behavior });
  };

  // Abre no mês da data escolhida (ou no atual), sem animação.
  useLayoutEffect(() => {
    scrollTo(monthStart(value ?? reference), "instant");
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
  };

  const index = months.indexOf(visible);
  return (
    <div className="cal">
      <div className="cal-head">
        <strong aria-live="polite">{title(visible)}</strong>
        <div className="cal-nav">
          <button type="button" className="icon-btn" aria-label={t("Mês anterior")} disabled={index <= 0}
            onClick={() => scrollTo(months[index - 1])}><IconChevronLeft /></button>
          <button type="button" className="icon-btn cal-today" aria-label={t("Voltar para hoje")} data-tooltip={t("Hoje")}
            onClick={() => scrollTo(monthStart(reference))}><span /></button>
          <button type="button" className="icon-btn" aria-label={t("Próximo mês")} disabled={index >= months.length - 1}
            onClick={() => scrollTo(months[index + 1])}><IconChevronRight /></button>
        </div>
      </div>
      <div className="cal-week" aria-hidden="true">{weekHead().map((day, i) => <span key={i}>{day}</span>)}</div>
      <div className="cal-scroll" ref={scroller} onScroll={onScroll}>
        {months.map((month, position) => (
          <section key={month} data-month={month} aria-label={title(month)}>
            {position > 0 && <h4 className="cal-month">{title(month, sheet || month.slice(0, 4) !== reference.slice(0, 4))}</h4>}
            <div className="cal-grid">
              {Array.from({ length: weekday(month) }, (_, i) => <span key={`pad-${i}`} />)}
              {Array.from({ length: daysInMonth(month) }, (_, i) => {
                const date = addDays(month, i);
                const state = date === value ? "picked" : date === reference ? "today" : date < reference ? "past" : "";
                return (
                  <button key={date} type="button" className={`cal-day ${state}`} aria-label={longDate(date)}
                    aria-pressed={date === value} aria-current={date === reference ? "date" : undefined}
                    disabled={min !== undefined && date < min}
                    onClick={() => onPick(date)}>{i + 1}</button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
