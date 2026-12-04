"use client";

import { useT } from "./language";
import { useSyncIndicatorHidden } from "../client/device-preferences";

export function SyncStatus({ state, label, onOpen }: { state: string; label: string; onOpen: () => void }) {
  const t = useT();
  const hidden = useSyncIndicatorHidden();
  if (hidden) return null;
  return (
    <button type="button" className="sync-status" data-sync={state} aria-haspopup="dialog" onClick={onOpen}
      aria-label={t("{0}. Ver alterações pendentes", [label])}>
      <span className="sync-status-label" aria-hidden="true">{label}</span>
    </button>
  );
}
