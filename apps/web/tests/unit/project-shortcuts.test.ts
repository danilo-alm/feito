import { describe, expect, it } from "vitest";
import { onlyProjectShortcutKey } from "@feito/ui/client/project-shortcuts";

const press = (keys: Partial<Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">>) =>
  ({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...keys }) as KeyboardEvent;

describe("tecla dos atalhos de projeto", () => {
  it("aceita só a tecla escolhida", () => {
    expect(onlyProjectShortcutKey(press({ altKey: true }), "Alt")).toBe(true);
    expect(onlyProjectShortcutKey(press({ ctrlKey: true }), "Alt")).toBe(false);
    expect(onlyProjectShortcutKey(press({ metaKey: true }), "Meta")).toBe(true);
    expect(onlyProjectShortcutKey(press({ ctrlKey: true }), "Control")).toBe(true);
  });

  it("ignora combinações com Shift ou outro modificador, como o AltGr", () => {
    expect(onlyProjectShortcutKey(press({ ctrlKey: true, altKey: true }), "Alt")).toBe(false);
    expect(onlyProjectShortcutKey(press({ ctrlKey: true, altKey: true }), "Control")).toBe(false);
    expect(onlyProjectShortcutKey(press({ altKey: true, shiftKey: true }), "Alt")).toBe(false);
    expect(onlyProjectShortcutKey(press({ metaKey: true, ctrlKey: true }), "Meta")).toBe(false);
  });
});
