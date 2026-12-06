"use client";

import { useReadReveal } from "./motion";
import { ListSkeleton } from "./skeleton";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { DESCRIPTION_MATCH_RANK, normalizeSearchText, searchMatches, textMatchRank } from "@feito/core/domain/search";
import type { SearchInput } from "@feito/core/types";
import { api } from "../client/api";
import { tagColor } from "../client/colors";
import { dateLabel } from "../client/dates";
import { useQuery } from "../client/store";
import { useRouter } from "../navigation";
import { useApp } from "./app";
import { EmptyState } from "./empty-state";
import { IconCalendar, IconCheckCircle, IconChevronRight, IconGear, IconInbox, IconPlus, IconSearch, IconSliders,
  IconTag, IconTaskList, IconToday, IconUpcoming, IconX } from "./icons";
import { useT } from "./language";
import { ProjectGlyph } from "./project-style";
import { ReadFallback, useIsTouch } from "./ui";

const TASK_LIMIT = 12;

type Option = {
  id: string;
  label: string;
  icon: ReactNode;
  detail?: ReactNode;
  snippet?: string | null;
  onSelect: () => void;
};

function Highlight({ text, term }: { text: string; term: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const { start, end } of searchMatches(text, term)) {
    parts.push(text.slice(last, start), <mark key={start}>{text.slice(start, end)}</mark>);
    last = end;
  }
  return <>{parts}{text.slice(last)}</>;
}

function matchingOptions(options: Option[], text: string) {
  return options.flatMap((option) => {
    const rank = textMatchRank(option.label, text);
    return rank === null ? [] : [{ option, rank }];
  }).sort((a, b) => a.rank - b.rank).map(({ option }) => option);
}

export default function SearchPanel({ panel, onClose }: { panel: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const router = useRouter();
  const touch = useIsTouch();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const term = text.trim();
  const normalized = normalizeSearchText(term);

  useEffect(() => {
    if (touch) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === panel.current) input.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [panel, touch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), 250);
    return () => window.clearTimeout(timer);
  }, [term]);

  const criteria: SearchInput = { text: debounced, includeCompleted: true, order: "relevance", limit: TASK_LIMIT };
  const key = normalized && debounced === term ? `search:${JSON.stringify(criteria)}` : null;
  const query = useQuery(key, () => api.search(criteria));
  const pending = !!(normalized && !query.data && !query.error);
  useReadReveal(query.data ? true : pending ? false : undefined, {
    ref: list, key: normalized,
    selector: ".search-option-group[data-result], .search-panel-none",
  });
  const go = (href: string) => { onClose(); router.push(href); };
  const navigation: Option[] = [
    { id: "inbox", label: t("Entrada"), icon: <IconInbox />, onSelect: () => go("/inbox") },
    { id: "today", label: t("Hoje"), icon: <IconToday />, onSelect: () => go("/today") },
    { id: "upcoming", label: t("Em breve"), icon: <IconUpcoming />, onSelect: () => go("/upcoming") },
    { id: "completed", label: t("Concluídas"), icon: <IconCheckCircle />, onSelect: () => go("/completed") },
    { id: "settings", label: t("Ajustes"), icon: <IconGear />, onSelect: () => go("/settings") },
  ];
  const addTask: Option = { id: "add", label: t("Adicionar tarefa"), icon: <IconPlus />,
    onSelect: () => { onClose(); app.openQuickAdd(); } };
  const projects = matchingOptions((app.nav?.projects ?? [])
    .map((project) => ({ id: `project-${project.id}`, label: project.name, icon: <ProjectGlyph id={project.id} />,
      onSelect: () => go(`/projects/${project.id}`) })), normalized).slice(0, normalized ? 6 : 4);
  const labels = normalized ? matchingOptions((app.nav?.labels ?? [])
    .map((label) => ({ id: `label-${label.id}`, label: label.name, icon: <IconTag style={{ color: tagColor(label.id) }} />,
      onSelect: () => go(`/labels/${label.id}`) })), normalized).slice(0, 6) : [];
  const results = (query.data?.results ?? []).slice(0, TASK_LIMIT);
  const taskIds = results.map((task) => task.id);
  const taskOption = (task: (typeof results)[number]): Option => ({
    id: `task-${task.id}`, label: task.title,
    icon: task.status === "completed" ? <IconCheckCircle /> : <IconTaskList />,
    detail: <>
      {task.origin && <span className="search-option-origin">{task.origin.isInbox ? t("Entrada") : task.origin.projectName}</span>}
      {task.status === "active" && task.dueDate && <span className={`search-option-date${task.overdue ? " late" : ""}`}>
        <IconCalendar />{dateLabel(task.dueDate, app.reference)}
      </span>}
    </>,
    snippet: task.descriptionMatch,
    onSelect: () => { onClose(); app.openTask(task.id, taskIds); },
  });
  const projectGroup = { id: "projects", label: t("Meus projetos"), options: projects };
  const navigationGroup = { id: "navigation", label: t("Navegação"), options: matchingOptions(navigation, normalized) };
  const actionGroup = { id: "actions", label: t("Atalhos"), options: matchingOptions([addTask], normalized) };
  const groups = normalized ? [
    projectGroup,
    { id: "tasks", label: t("Tarefas"), options: results.filter((task) => task.matchRank < DESCRIPTION_MATCH_RANK).map(taskOption) },
    { id: "labels", label: t("Etiquetas"), options: labels },
    navigationGroup,
    { id: "descriptions", label: t("Descrição"), options: results.filter((task) => task.matchRank >= DESCRIPTION_MATCH_RANK).map(taskOption) },
    actionGroup,
  ] : [navigationGroup, actionGroup, projectGroup];
  const options = groups.flatMap((group) => group.options);
  const current = options.find((option) => option.id === selectedId) ?? options[0];
  const optionId = (id: string) => `${listId}-${id}`;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!current || event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      current.onSelect();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = options[(options.indexOf(current) + step + options.length) % options.length];
      setSelectedId(next.id);
      document.getElementById(optionId(next.id))?.scrollIntoView({ block: "nearest" });
    }
  };

  return (
    <div className="search-panel" data-shortcuts={!normalized ? "" : undefined}>
      <header className="search-panel-head">
        <label className="search-field">
          <IconSearch aria-hidden="true" />
          <input ref={input} type="text" role="combobox" aria-label={t("Buscar tarefas, projetos e etiquetas")}
          aria-expanded={options.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={current && optionId(current.id)} placeholder={t("Buscar tarefas, projetos e etiquetas")}
          autoComplete="off" enterKeyHint="search" value={text} onKeyDown={onKeyDown}
          onChange={(event) => {
            setText(event.target.value); setSelectedId(undefined);
            if (list.current) list.current.scrollTop = 0;
          }} />
        </label>
        <button type="button" className="icon-btn" aria-label={t("Fechar (Esc)")} onClick={onClose}><IconX /></button>
      </header>
      <div className="search-panel-body" ref={list}>
        <div role="listbox" id={listId} aria-label={t("Buscar")} aria-busy={pending} hidden={!options.length}>
          {groups.filter((group) => group.options.length).map((group) => (
            <div key={group.id} role="group" aria-labelledby={`${listId}-${group.id}`} className="search-option-group" data-result={group.id === "tasks" || group.id === "descriptions" ? "" : undefined}>
              <h2 id={`${listId}-${group.id}`}>{group.label}</h2>
              {group.options.map((option) => (
                <div key={option.id} id={optionId(option.id)} role="option" aria-selected={option === current}
                  className="search-option" onMouseDown={(event) => event.preventDefault()} onClick={option.onSelect}>
                  <span className="search-option-icon" aria-hidden="true">{option.icon}</span>
                  <span className="search-option-name"><Highlight text={option.label} term={term} /></span>
                  {option.detail && <span className="search-option-detail">{option.detail}</span>}
                  <IconChevronRight className="search-option-arrow" />
                  {option.snippet && <span className="search-option-snippet"><Highlight text={option.snippet} term={term} /></span>}
                </div>
              ))}
            </div>
          ))}
        </div>
        {pending && <ListSkeleton kind="menu" rows={3} heading />}
        {!query.data && !!query.error && <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} />}
        {query.data && !options.length && (
          <div role="status" className="search-panel-none"><EmptyState image="search" className="search-panel-empty" title={t("Nenhum resultado encontrado.")}>
            {t("Tente outro termo ou use a busca avançada.")}</EmptyState></div>
        )}
      </div>
      <footer className="search-panel-footer">
        <button type="button" className="text-btn" onClick={() => { onClose(); app.openAdvancedSearch(term); }}>
          <IconSliders />{t("Busca avançada")}
        </button>
        <span className="search-panel-keys" aria-hidden="true">
          <span><kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd></span>
          <span><kbd className="kbd">↵</kbd> {t("Abrir")}</span>
          <span><kbd className="kbd">Esc</kbd> {t("Fechar")}</span>
        </span>
      </footer>
    </div>
  );
}
