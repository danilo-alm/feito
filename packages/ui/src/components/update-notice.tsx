import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useT } from "./language";
import { IconArrowUp } from "./icons";
import { Dialog } from "./ui";

/** Botão no canto da janela que abre o diálogo de atualização, no web e no desktop. */
export function UpdateNoticeButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button type="button" className="update-notice" aria-label={t("Nova versão disponível")} aria-haspopup="dialog" onClick={onClick}>
    <IconArrowUp />
    <span className="sync-status-label" aria-hidden="true">{t("Nova versão disponível")}</span>
  </button>;
}

const DISMISSED_KEY = "feito:update-dismissed";
const TIP_KEY = "feito:update-tip-seen";
// Sem localStorage, a escolha vale até fechar o app.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string) {
  if (memory.has(key)) return memory.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}

function write(key: string, value: string) {
  memory.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* Fica só na memória. */ }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A pessoa escolheu "Agora não" para esta versão: o botão do canto some até aparecer outra. */
export function useUpdateDismissed(version: string | null) {
  const dismissed = useSyncExternalStore(subscribe, () => read(DISMISSED_KEY), () => null);
  return version !== null && dismissed === version;
}

/**
 * "Agora não" esconde o botão do canto até a próxima versão. Na primeira vez, um aviso diz
 * onde atualizar depois. `place` é o caminho até a atualização nas telas do app.
 */
export function useUpdateLater(place: string): [ReactNode, (version: string, fromNotice: boolean) => void] {
  const t = useT();
  const [tip, setTip] = useState(false);
  const later = (version: string, fromNotice: boolean) => {
    write(DISMISSED_KEY, version);
    if (!fromNotice || read(TIP_KEY)) return;
    write(TIP_KEY, "1");
    setTip(true);
  };
  const dialog = <Dialog open={tip} onClose={() => setTip(false)} title={t("Atualize quando quiser")} width={400}
    footer={<button type="button" className="btn primary" onClick={() => setTip(false)}>{t("Entendi")}</button>}>
    <div className="dialog-b">
      <p>{t("O aviso de atualização some até a próxima versão. Para atualizar antes disso, abra {0}.", [place])}</p>
    </div>
  </Dialog>;
  return [dialog, later];
}
