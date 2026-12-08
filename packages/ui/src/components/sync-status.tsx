"use client";

import { useSyncIndicator, type SyncIndicator } from "./app";
import { useT } from "./language";

// A bolinha da sincronização tem três lugares: o menu do nome (account-menu.tsx) em telas largas,
// o canto esquerdo da barra do topo no celular (o direito na faixa de título da janela estreita) e, com a barra lateral recolhida, o canto de baixo da tela.

function SyncButton({ sync, className }: { sync: SyncIndicator; className: string }) {
  const t = useT();
  return (
    <button type="button" className={`sync-status ${className}`} data-sync={sync.state} aria-haspopup="dialog"
      onClick={(event) => {
        // Na faixa de título do desktop o clique não foca o botão; a fila precisa dele para devolver o foco.
        event.currentTarget.focus();
        sync.onOpen();
      }}
      aria-label={t("{0}. Ver alterações pendentes", [sync.label])}>
      <span className="sync-status-label" aria-hidden="true">{sync.label}</span>
    </button>
  );
}

/** Canto de baixo da tela, só em telas largas com a barra lateral recolhida (o menu do nome fica escondido). */
export function SyncStatus() {
  const sync = useSyncIndicator();
  return sync ? <SyncButton sync={sync} className="sync-corner" /> : null;
}

/** Barra do topo no celular, à esquerda; na faixa de título da janela estreita, à direita. */
export function SyncStatusTop() {
  const sync = useSyncIndicator();
  return sync ? <SyncButton sync={sync} className="sync-top" /> : null;
}
