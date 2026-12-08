import { Temporal } from "@js-temporal/polyfill";

export type SeasonalAccessory = "santa-hat";

/** Cada enfeite e os dias em que ele aparece, pela data civil (`YYYY-MM-DD`) no fuso da conta. O primeiro que vale ganha. */
const SEASONS: readonly { accessory: SeasonalAccessory; active: (date: Temporal.PlainDate) => boolean }[] = [
  { accessory: "santa-hat", active: (date) => date.month === 12 },
];

/** O enfeite dos mascotes numa data civil, ou nenhum fora das épocas. */
export function seasonalAccessory(date: string): SeasonalAccessory | null {
  const day = Temporal.PlainDate.from(date);
  return SEASONS.find((season) => season.active(day))?.accessory ?? null;
}
