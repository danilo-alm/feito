// Native pickers speak in instants; tasks keep civil dates (`YYYY-MM-DD`) and local times (`HH:MM`).

const pad = (value: number) => String(value).padStart(2, "0");

/** Noon on that civil day in the device's zone, so no zone offset moves it to another day. */
export function fromCivil(date: string, time?: string | null) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time ? time.split(":").map(Number) : [12, 0];
  return new Date(year!, month! - 1, day!, hour, minute);
}

export const civilDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const civilTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
