import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TaskItem } from "@feito/core/types";
import { duplicateMenuKeys, MENU_KEYS, menuKeyLabel, menuKeyOf, menuKeyShortcuts } from "@feito/ui/client/menu-keys";
import { taskMenu } from "@feito/ui/components/task-row";
import type { useTaskActions } from "@feito/ui/components/task-actions";
import { MenuList, type MenuItem } from "@feito/ui/components/ui";

const press = (key: string, extra: Partial<Parameters<typeof menuKeyOf>[0]> = {}) =>
  menuKeyOf({ key, ctrlKey: false, metaKey: false, altKey: false, target: null, ...extra });

describe("teclas de acesso dos menus", () => {
  it("normaliza letras e trata Delete e Backspace como excluir", () => {
    expect(press("a")).toBe("A");
    expect(press("E")).toBe("E");
    expect(press("Delete")).toBe("Delete");
    expect(press("Backspace")).toBe("Delete");
    expect(press("ArrowDown")).toBeNull();
    expect(press("Enter")).toBeNull();
    expect(press("Escape")).toBeNull();
    expect(press("1")).toBeNull();
  });

  it("usa a posição física da tecla em layouts sem letras latinas", () => {
    expect(press("ф", { code: "KeyA" })).toBe("A");
    expect(press("ç", { code: "Semicolon" })).toBeNull();
  });

  it("ignora modificadores, composição e campos de texto", () => {
    expect(press("a", { ctrlKey: true })).toBeNull();
    expect(press("a", { metaKey: true })).toBeNull();
    expect(press("a", { altKey: true })).toBeNull();
    expect(press("Delete", { metaKey: true })).toBeNull();
    expect(press("a", { isComposing: true })).toBeNull();
    const field = { closest: (selector: string) => (selector.includes("input") ? {} : null) };
    expect(press("a", { target: field })).toBeNull();
    expect(press("Backspace", { target: field })).toBeNull();
    expect(press("a", { target: { closest: () => null } })).toBe("A");
  });

  it("descreve a tecla para leitores de tela e para a dica visual", () => {
    expect(menuKeyShortcuts("A")).toBe("A");
    expect(menuKeyShortcuts("Delete")).toBe("Delete Backspace");
    expect(menuKeyLabel("Delete")).toBe("Del");
    expect(menuKeyLabel("E")).toBe("E");
  });

  it("mostra a tecla à direita do item, com aria-keyshortcuts, e omite em itens sem tecla", () => {
    const items: MenuItem[] = [
      { label: "Arquivar", accelerator: MENU_KEYS.archive, onSelect: () => {} },
      "separator",
      { label: "Excluir", danger: true, disabled: true, accelerator: MENU_KEYS.remove, onSelect: () => {} },
      { label: "Sem tecla", onSelect: () => {} },
    ];
    const html = renderToString(createElement(MenuList, { items, onClose: () => {} }));
    expect(html).toContain('data-accelerator="A" aria-keyshortcuts="A"');
    expect(html).toMatch(/Arquivar<\/span><span class="mkey" aria-hidden="true">A<\/span>/);
    expect(html).toMatch(/disabled="" data-accelerator="Delete" aria-keyshortcuts="Delete Backspace"/);
    expect(html).toContain('<span class="mkey" aria-hidden="true">Del</span>');
    expect(html.match(/class="mkey"/g)).toHaveLength(2);
  });

  it("não repete teclas no menu da tarefa, ativa ou concluída, com todas as opções", () => {
    const actions = {} as ReturnType<typeof useTaskActions>;
    const base = { id: "t1", title: "Tarefa", priority: 4, dueDate: null, recurrence: null } as unknown as TaskItem;
    for (const status of ["active", "completed"] as const) {
      const items = taskMenu({
        task: { ...base, status }, actions, reference: "2026-12-08", edit: () => {}, datePicker: () => null,
        insert: () => {}, arrange: [{ action: "up", label: "Subir", key: "Alt+↑" }], onArrange: () => {},
      });
      expect(duplicateMenuKeys(items)).toEqual([]);
      const keys = items.flatMap((item) => (typeof item === "object" && "accelerator" in item && item.accelerator ? [item.accelerator] : []));
      expect(keys).toEqual(status === "active"
        ? [MENU_KEYS.edit, MENU_KEYS.focus, MENU_KEYS.move, MENU_KEYS.duplicate, MENU_KEYS.remove]
        : [MENU_KEYS.reopen, MENU_KEYS.remove]);
    }
  });

  it("aponta teclas repetidas num mesmo menu", () => {
    expect(duplicateMenuKeys([{ accelerator: "E" }, "separator", { accelerator: "E" }, { accelerator: "D" }, {}])).toEqual(["E"]);
  });
});
