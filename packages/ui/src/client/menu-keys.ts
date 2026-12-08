/**
 * Teclas de acesso dos menus de ações: com o menu aberto, a tecla aciona o item, como um clique.
 * São as mesmas em todos os idiomas, para a memória muscular valer em qualquer interface.
 *
 * | Tecla | Ação | Menus |
 * | --- | --- | --- |
 * | E | Editar | tarefa, projeto, seção, comentário |
 * | R | Reabrir, reativar ou renomear | tarefa concluída, projeto arquivado, etiqueta |
 * | F | Focar nesta tarefa | tarefa |
 * | M | Mover para… | tarefa |
 * | D | Duplicar (tarefa) ou baixar (anexo) | tarefa, anexo |
 * | L | Copiar link | tarefa (painel) |
 * | N | Abrir em nova janela | tarefa (painel) |
 * | I | Importar… | projeto |
 * | X | Exportar… | projeto |
 * | A | Arquivar | projeto |
 * | P | Perfil | menu da conta |
 * | A | Projetos arquivados | menu da conta |
 * | S | Ajustes | menu da conta |
 * | Delete ou Backspace | Excluir | todos |
 *
 * Cada menu usa uma tecla no máximo uma vez. Não disparam com Ctrl, ⌘ ou Alt, nem com o foco num campo de texto.
 */
export const MENU_KEYS = {
  edit: "E",
  reopen: "R",
  rename: "R",
  focus: "F",
  move: "M",
  duplicate: "D",
  download: "D",
  copyLink: "L",
  newWindow: "N",
  import: "I",
  export: "X",
  archive: "A",
  profile: "P",
  settings: "S",
  remove: "Delete",
} as const;

export type MenuKey = (typeof MENU_KEYS)[keyof typeof MENU_KEYS];

type KeyLike = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  target: unknown;
};

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Tecla de acesso pressionada, ou `null` quando o evento não deve acionar um item do menu. */
export function menuKeyOf(event: KeyLike): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  if (target?.closest?.(EDITABLE)) return null;
  if (event.key === "Delete" || event.key === "Backspace") return "Delete";
  if (/^[a-z]$/i.test(event.key)) return event.key.toUpperCase();
  // Layouts sem letras latinas: vale a posição física da tecla.
  if (event.key.length === 1 && event.code && /^Key[A-Z]$/.test(event.code)) return event.code.slice(3);
  return null;
}

/** Valor de `aria-keyshortcuts` para a tecla de acesso. */
export function menuKeyShortcuts(key: string) {
  return key === "Delete" ? "Delete Backspace" : key;
}

/** Rótulo curto exibido à direita do item. */
export function menuKeyLabel(key: string) {
  return key === "Delete" ? "Del" : key;
}

/** Teclas repetidas dentro de um mesmo menu (deve ser vazio). */
export function duplicateMenuKeys(items: readonly (object | string)[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const item of items) {
    if (typeof item === "string" || !("accelerator" in item) || typeof item.accelerator !== "string") continue;
    if (seen.has(item.accelerator)) repeated.add(item.accelerator);
    seen.add(item.accelerator);
  }
  return [...repeated];
}
