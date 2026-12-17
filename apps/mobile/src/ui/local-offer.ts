import type { LocalOffer } from "@feito/core/portability/bring";

/** What connecting a new account offered to do with the local space, with where and as whom. */
export type Offered = { offer: LocalOffer; origin: string; email: string };

let current: Offered | undefined;
const listeners = new Set<() => void>();

export const subscribeOffer = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const currentOffer = () => current;

/** Shows, or with nothing hides, the question about the local space. */
export function offerLocalSpace(offer?: LocalOffer, origin = "", email = "") {
  current = offer && { offer, origin, email };
  for (const listener of listeners) listener();
}
