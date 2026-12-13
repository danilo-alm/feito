import type { UpcomingView } from "@feito/core/types";

type UpcomingDay = UpcomingView["days"][number];
export type DayBlock = { day: UpcomingDay; free?: undefined } | { free: string[] };

/** Separa os dias com tarefas e junta os dias seguidos sem nada planejado num só bloco. */
export function dayBlocks(days: readonly UpcomingDay[]) {
  const blocks: DayBlock[] = [];
  for (const day of days) {
    const last = blocks[blocks.length - 1];
    if (day.tasks.length) blocks.push({ day });
    else if (last?.free) last.free.push(day.date);
    else blocks.push({ free: [day.date] });
  }
  return blocks;
}
