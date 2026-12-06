"use client";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react";
import { normalizeSearchText } from "@feito/core/domain/search";
import type { SearchInput, SearchResult, TaskItem } from "@feito/core/types";
import { api, errorMessage } from "../client/api";
import { useEditorTarget } from "../client/editor-store";
import { taskMatcher } from "../client/page-filter";
import { useQuery } from "../client/store";
import { isDragging } from "./app";
import { IconSearch, IconX } from "./icons";
import { useT } from "./language";
import { exitingProps, usePresence, useSticky } from "./motion";
import { Skeleton, SkeletonBlock } from "./skeleton";
import { EmptyState } from "./empty-state";

const SEARCH_DELAY_MS = 200;
const editable = "input, textarea, select, [contenteditable=true], .t-editor";
const overlays = ".dialog-wrap, .popover, .tl-ghost";

async function searchAll(criteria: SearchInput): Promise<SearchResult> {
  const first = await api.search(criteria);
  const results = [...first.results];
  let cursor = first.nextCursor;
  while (cursor) {
    const next = await api.search({ ...criteria, cursor });
    results.push(...next.results);
    cursor = next.nextCursor;
  }
  return { ...first, results, nextCursor: null };
}

/**
 * Ctrl+F ou ⌘F filtra as tarefas da tela por título ou descrição; Esc volta à visão completa.
 * Nenhum botão ou dica anuncia o atalho: o campo só existe enquanto o filtro está em uso.
 */
export function usePageFilter(scope: Pick<SearchInput, "projectId" | "labelId"> = {}) {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  const [debounced, setDebounced] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const editor = useEditorTarget();
  const open = text !== null;
  const term = text?.trim() ?? "";
  const active = !!normalizeSearchText(term);

  const close = () => {
    const focused = document.activeElement === input.current;
    setText(null);
    if (focused) returnFocus.current?.focus({ preventScroll: true });
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    const find = event.key.toLowerCase() === "f" && event.ctrlKey !== event.metaKey;
    const clear = open && event.key === "Escape" && !event.ctrlKey && !event.metaKey;
    if (!find && !clear) return;
    // Diálogos, menus, arraste e campos em edição ficam com as próprias teclas.
    const target = event.target as HTMLElement;
    if (document.querySelector(overlays) || isDragging()) return;
    if (target !== input.current && target.closest?.(editable)) return;
    event.preventDefault();
    if (clear) return close();
    if (open) return input.current?.select();
    returnFocus.current = document.activeElement as HTMLElement | null;
    setText("");
  });
  useEffect(() => {
    // Na captura, um diálogo que fecha com o mesmo Esc ainda está na tela e o filtro continua.
    const listener = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listener, true);
    return () => document.removeEventListener("keydown", listener, true);
  }, []);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [term]);

  const criteria: SearchInput = { ...scope, text: term, includeCompleted: true, limit: 200 };
  const query = useQuery<SearchResult>(active && debounced === term ? `search:${JSON.stringify(criteria)}` : null, () => searchAll(criteria));
  const results = query.data?.results;
  const error = active && !query.data ? query.error : undefined;
  const pending = active && !query.data && (!error || query.loading);
  const editorKey = editor?.key;
  const matches = useMemo(() => {
    const matcher = taskMatcher(term, new Set(results?.map((task) => task.id)));
    // A tarefa com o editor aberto, nela ou ao lado, fica na tela para não perder o que foi digitado.
    return (task: TaskItem) => matcher(task) || !!editorKey?.includes(task.id);
  }, [term, results, editorKey]);

  return {
    active,
    matches,
    filter: (tasks: TaskItem[]) => active ? tasks.filter(matches) : tasks,
    empty: pending || !!error ? null : <EmptyState image="search" title={t("Nenhum resultado encontrado.")} />,
    /** Campo do filtro, com o número de tarefas encontradas na tela. */
    field: (count?: number) => <PageFilterField input={input} text={text} count={active ? count : undefined}
      onChange={setText} onClose={close} pending={pending} error={error} onRetry={query.reload} />,
  };
}

function PageFilterField({ input, text, count, onChange, onClose, pending, error, onRetry }: {
  input: RefObject<HTMLInputElement | null>; text: string | null; count?: number;
  onChange: (text: string | null) => void; onClose: () => void;
  pending: boolean; error: unknown; onRetry: () => void;
}) {
  const t = useT();
  const open = text !== null;
  const { mounted, state } = usePresence(open, { enter: "base", exit: "fast" });
  const view = useSticky({ text: text ?? "", count }, open);
  if (!mounted) return null;
  return (
    <div className="page-filter" role="search" data-state={state} {...exitingProps(state)}>
      <IconSearch />
      <input ref={input} type="text" aria-label={t("Buscar tarefas por título ou descrição")} placeholder={t("Buscar por título ou descrição")}
        autoComplete="off" enterKeyHint="search" maxLength={200} value={view.text}
        onChange={(event) => onChange(event.target.value)} onBlur={() => { if (!view.text.trim()) onChange(null); }} />
      {pending ? <Skeleton><SkeletonBlock width={24} /></Skeleton> : error ? <>
        <span className="sr-only" role="alert">{errorMessage(error)}</span>
        <button type="button" className="btn" onClick={onRetry}>{t("Tentar de novo")}</button>
      </> : <span className="page-filter-count" role="status">
        {view.count !== undefined && <>{view.count}<span className="sr-only"> {view.count === 1 ? t("tarefa") : t("tarefas")}</span></>}
      </span>}
      {/* O clique não tira o foco do campo: ao fechar, ele volta para onde estava antes do atalho. */}
      <button type="button" className="icon-btn" aria-label={t("Fechar (Esc)")} data-tooltip={t("Fechar (Esc)")}
        onMouseDown={(event) => event.preventDefault()} onClick={onClose}><IconX /></button>
    </div>
  );
}
