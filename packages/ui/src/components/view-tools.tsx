"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Controles da visão atual (colunas da Tabela, painel do calendário de Hoje e Em breve) na barra superior.
 * A tela cria o lugar com `useViewToolsSlot` e o põe nas ferramentas do PageHeader; a visão preenche com
 * `ViewTools`. Sem o lugar (celular), os controles ficam no topo da própria visão.
 */
const ViewToolsSlot = createContext<HTMLElement | null>(null);

export const ViewToolsProvider = ViewToolsSlot.Provider;

export function useViewToolsSlot(enabled: boolean) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return {
    /** Elemento a passar para o provider; nulo enquanto o lugar não estiver na barra. */
    slot: enabled ? slot : null,
    /** Lugar dos controles, como primeiro item das ferramentas da barra. */
    target: enabled ? <span className="view-tools" ref={setSlot} /> : null,
  };
}

export function ViewTools({ className, children }: { className: string; children: ReactNode }) {
  const slot = useContext(ViewToolsSlot);
  const bar = <div className={className}>{children}</div>;
  return slot ? createPortal(bar, slot) : bar;
}
