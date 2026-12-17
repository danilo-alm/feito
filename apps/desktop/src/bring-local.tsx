import { useSyncExternalStore } from "react";
import type { LocalOffer } from "@feito/core/portability/bring";
import { BringLocalDialog, type BringLocalDialogProps } from "@feito/ui/components/connection-dialog";
import { desktop } from "./data/native";

type Offered = NonNullable<BringLocalDialogProps["offer"]>;
let current: Offered | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const show = (next: Offered | undefined) => { current = next; for (const listener of listeners) listener(); };

/** Asks, after a new account was connected, what to do with the local space. */
export function offerLocalSpace(offer: LocalOffer, origin: string, email: string) {
  show({ offer, origin, email });
}

/**
 * Lives above the app shell, which remounts when the open space changes, so the question outlives the
 * connection dialog that raised it.
 */
export function BringLocalHost() {
  const offered = useSyncExternalStore(subscribe, () => current);
  return <BringLocalDialog offer={offered} onClose={() => show(undefined)}
    bring={(offer) => desktop.bringLocal(offer.account.empty)} />;
}
