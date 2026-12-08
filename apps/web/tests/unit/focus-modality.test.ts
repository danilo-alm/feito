import { describe, expect, it, vi } from "vitest";
import { focusOptionsFor, watchInputModality } from "@feito/ui/client/focus-modality";

// Elementos sintéticos: só o que o módulo lê para decidir o anel de foco.
const button = () => ({ tagName: "BUTTON", focus: vi.fn() });
const field = (type = "text") => ({ tagName: "INPUT", type, focus: vi.fn() });
const key = (name: string) => Object.assign(new Event("keydown"), { key: name });

describe("foco movido pelo código", () => {
  it("devolve o foco sem anel depois do mouse ou do toque e com o padrão do navegador depois do teclado", () => {
    const target = new EventTarget();
    const modality = watchInputModality(target);
    const anchor = button();

    modality.focus(anchor);
    expect(anchor.focus).toHaveBeenLastCalledWith(undefined);

    target.dispatchEvent(new Event("pointerdown"));
    expect(modality.last()).toBe("pointer");
    modality.focus(anchor, { preventScroll: true });
    expect(anchor.focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

    // Teclas modificadoras sozinhas (ex.: Cmd de um atalho do mouse) não contam como navegação.
    target.dispatchEvent(key("Meta"));
    expect(modality.last()).toBe("pointer");
    target.dispatchEvent(key("Escape"));
    expect(modality.last()).toBe("keyboard");
    modality.focus(anchor);
    expect(anchor.focus).toHaveBeenLastCalledWith(undefined);

    modality.dispose();
    target.dispatchEvent(new Event("pointerdown"));
    expect(modality.last()).toBe("keyboard");
  });

  it("mantém o indicador nos campos de texto, onde o foco é o cursor", () => {
    expect(focusOptionsFor("pointer", field())).toBeUndefined();
    const textarea = { tagName: "TEXTAREA", focus() {} };
    const editable = { tagName: "DIV", isContentEditable: true, focus() {} };
    expect(focusOptionsFor("pointer", textarea)).toBeUndefined();
    expect(focusOptionsFor("pointer", field("checkbox"))).toEqual({ focusVisible: false });
    expect(focusOptionsFor("pointer", editable)).toBeUndefined();
    expect(focusOptionsFor(null, button())).toBeUndefined();
  });
});
