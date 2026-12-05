import { isActive, isOverdue, type Task } from "./product";
import type { SearchInput } from "../validation/product";

export function normalizeSearchText(value: string) {
  return value.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase();
}

/** Relevance within a field. The search term is already normalized. */
export function textMatchRank(value: string, text: string) {
  if (!text) return 0;
  const normalized = normalizeSearchText(value);
  if (normalized === text) return 0;
  let index = normalized.indexOf(text);
  if (index < 0) return null;
  if (index === 0) return 1;
  while (index >= 0) {
    if (!/[\p{L}\p{N}]$/u.test(normalized.slice(Math.max(0, index - 2), index))) return 2;
    index = normalized.indexOf(text, index + 1);
  }
  return 3;
}

export const DESCRIPTION_MATCH_RANK = 4;

export function taskTextMatchRank(title: string, description: string, text: string) {
  const titleRank = textMatchRank(title, text);
  if (titleRank !== null) return titleRank;
  const descriptionRank = textMatchRank(description, text);
  return descriptionRank === null ? null : DESCRIPTION_MATCH_RANK + descriptionRank;
}

/** Trechos de `value` que casam com a busca, em posições do texto original. */
export function searchMatches(value: string, term: string) {
  const text = normalizeSearchText(term);
  const matches: { start: number; end: number }[] = [];
  if (!text) return matches;
  let folded = "";
  let offset = 0;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const char of value) {
    const normalized = char < "\x80" ? char.toLowerCase() : normalizeSearchText(char);
    const end = offset + char.length;
    for (let unit = 0; unit < normalized.length; unit++) {
      starts.push(offset);
      ends.push(end);
    }
    // Um acento separado da letra faz parte do caractere anterior.
    if (!normalized && ends.length) ends[ends.length - 1] = end;
    folded += normalized;
    offset = end;
  }
  for (let at = folded.indexOf(text); at >= 0; at = folded.indexOf(text, at + text.length)) {
    matches.push({ start: starts[at], end: ends[at + text.length - 1] });
  }
  return matches;
}

const MATCH_LEAD = 32;
const MATCH_LENGTH = 200;

function plainDescription(description: string) {
  return description
    .replace(/^[ \t]*(?:```.*|~~~.*|[-*_]{3,}[ \t]*)$/gm, "")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)/gm, "")
    .replace(/!?\[([^[\]\n]*)\]\([^()\n]*\)/g, "$1")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|[\s(])[*_](?=\S)/g, "$1")
    .replace(/(\S)[*_](?=[\s.,;:!?)]|$)/g, "$1")
    .replace(/\s+/g, " ").trim();
}

/** Parte da descrição que explica o resultado, ou `null` quando o título já casa com a busca. */
export function descriptionMatch({ title, description }: { title: string; description: string }, term: string) {
  const text = normalizeSearchText(term);
  if (!text || normalizeSearchText(title).includes(text)) return null;
  // O termo pode estar só na marcação, como no endereço de um link.
  for (const body of [plainDescription(description), description.replace(/\s+/g, " ").trim()]) {
    const match = searchMatches(body, text)[0];
    if (!match) continue;
    let start = 0;
    if (match.start > MATCH_LEAD) {
      const space = body.indexOf(" ", match.start - MATCH_LEAD);
      start = space >= 0 && space < match.start ? space + 1 : match.start;
    }
    let end = Math.max(match.end, start + MATCH_LENGTH);
    if (end < body.length) {
      const space = body.lastIndexOf(" ", end);
      end = space >= match.end ? space : match.end;
    }
    return `${start ? "…" : ""}${body.slice(start, end)}${end < body.length ? "…" : ""}`;
  }
  return null;
}

function matchesDate(task: Task, date: SearchInput["date"], today: string) {
  if (!date) return true;
  const { dueDate } = task.data;
  switch (date.kind) {
    case "today": return dueDate === today;
    case "overdue": return isOverdue(task, today);
    case "none": return dueDate === null;
    case "range": return dueDate !== null && date.from <= dueDate && dueDate <= date.to;
  }
}

export function searchKey(
  task: Task, input: Pick<SearchInput, "date" | "priority" | "includeCompleted" | "order">, text: string, today: string,
) {
  const completed = !isActive(task);
  if (!input.includeCompleted && completed) return null;
  if (input.priority !== undefined && task.data.priority !== input.priority) return null;
  if (!matchesDate(task, input.date, today)) return null;
  const rank = taskTextMatchRank(task.data.title, task.data.description, text);
  if (rank === null) return null;
  return { rank: input.order === "relevance" ? rank : 0, completed, id: task.id };
}

export type SearchKey = NonNullable<ReturnType<typeof searchKey>>;

export function compareSearchKey(a: SearchKey, b: SearchKey) {
  return a.rank - b.rank || Number(a.completed) - Number(b.completed) || (a.id < b.id ? -1 : Number(a.id > b.id));
}
