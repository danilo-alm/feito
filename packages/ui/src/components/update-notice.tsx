import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useT } from "./language";
import { IconArrowDown, IconArrowUp, IconRefresh } from "./icons";
import { Dialog } from "./ui";

type UpdateNoticeState = {
  /** Download em andamento; `percent` é nulo quando o tamanho é desconhecido. */
  progress?: { percent: number | null };
  /** O pacote já foi baixado: o botão reinicia o app. */
  ready?: boolean;
  /** O download parou. */
  failed?: boolean;
};

/** Botão no canto da janela que abre o diálogo de atualização, no web e no desktop, e acompanha o download no desktop. */
export function UpdateNoticeButton({ onClick, progress, ready, failed }: UpdateNoticeState & { onClick: () => void }) {
  const t = useT();
  const label = progress ? progress.percent === null ? t("Baixando a atualização") : t("Baixando a atualização: {0}", [`${progress.percent}%`])
    : ready ? t("Reiniciar para atualizar")
    : failed ? t("Não foi possível atualizar")
    : t("Nova versão disponível");
  const state = progress ? " downloading" : ready ? " ready" : failed ? " failed" : "";
  return <button type="button" className={`update-notice${state}`} aria-label={label} aria-haspopup={ready ? undefined : "dialog"} onClick={onClick}>
    {progress ? <>
      <svg className="update-ring" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <circle cx="16" cy="16" r="14" />
        <circle cx="16" cy="16" r="14" pathLength={100} strokeDasharray={`${progress.percent ?? 25} 100`} />
      </svg>
      <IconArrowDown />
    </> : ready ? <IconRefresh /> : <IconArrowUp />}
    <span className={ready ? undefined : "sync-status-label"} aria-hidden="true">{label}</span>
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
