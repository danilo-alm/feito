import { useCallback, useSyncExternalStore } from "react";
import { getLocale, serverLocale, subscribeLocale, translate } from "@feito/ui/client/locale";

/** Translates with the shared catalog and re-renders when the language changes. */
export function useT() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, serverLocale);
  return useCallback(
    (message: string, values?: readonly (string | number | null | undefined)[]) => translate(message, values, locale),
    [locale],
  );
}
