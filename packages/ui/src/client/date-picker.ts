import { addDays, daysInMonth, monthStart, weekday } from "./dates";

const CALENDAR_MONTHS = 18;

/** The picker opens on the selection and includes the same months on every platform. */
export function datePickerRange(value: string | null, reference: string, min = reference) {
  return {
    first: monthStart(value && value < min ? value : min),
    last: monthStart(value && value > reference ? value : reference, CALENDAR_MONTHS - 1),
  };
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
