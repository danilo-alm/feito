import { useState } from "react";
import { addDays, dayMonth, dayOfMonth, daysInMonth, monthStart, parseDueInput, weekday } from "./dates";

export const DATE_SHEET_HEIGHT = 0.68;
export const DATE_SHEET_SCROLL_THRESHOLD = 8;

const CALENDAR_MONTHS = 18;

/** The picker opens on the selection and includes the same months on every platform. */
export function datePickerRange(value: string | null, reference: string, min = reference) {
  return {
    first: monthStart(value && value < min ? value : min),
    last: monthStart(value && value > reference ? value : reference, CALENDAR_MONTHS - 1),
  };
}

export function datePickerMonths(value: string | null, reference: string, min?: string) {
  const { first, last } = datePickerRange(value, reference, min);
  const months: string[] = [];
  for (let month = first; month <= last; month = monthStart(month, 1)) months.push(month);
  return months;
}

/** Sheet choices stay local until the user confirms. Typed dates use the same parser on each platform. */
export function useDatePickerDraft(value: string | null, reference: string, min?: string) {
  const [selected, setSelected] = useState(value);
  const [input, setInput] = useState<string | null>(null);
  const parsed = input?.trim() ? parseDueInput(input, reference) : null;
  const typed = parsed && (!min || parsed >= min) ? parsed : null;
  const date = input === null ? selected : typed;
  return {
    date,
    typed,
    editing: input !== null,
    text: input ?? (selected ? `${dayMonth(selected)} ${selected.slice(0, 4)}` : ""),
    canSave: date !== value && (input === null || typed !== null),
    setInput,
    choose: (next: string | null) => { setSelected(next); setInput(null); },
  };
}

/** Index of the row containing the date in a Sunday-first month. */
export function datePickerWeek(date: string) {
  return Math.floor((weekday(monthStart(date)) + dayOfMonth(date) - 1) / 7);
}

/** Sunday-first cells, including blanks before the first day. */
export function datePickerDays(month: string) {
  const offset = weekday(month);
  return Array.from({ length: offset + daysInMonth(month) }, (_, index) =>
    index < offset ? null : addDays(month, index - offset));
}

// Stroke paths used by the web/desktop SVGs and the native picker.
export const datePickerIconPaths = {
  today: "M4 8.5h16",
  tomorrow: "M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5",
  weekend: "M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3 M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z M6 18v2M18 18v2",
  nextWeek: "M4 8h16M8.5 14h7M13 11.5l2.5 2.5-2.5 2.5",
  clear: "M6.5 6.5l11 11",
};
