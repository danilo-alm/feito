import { describe, expect, it } from "vitest";
import { FONT_SIZE, fontSize, rootFontSize } from "@feito/ui/client/appearance";
import { syncIndicatorShown } from "@feito/ui/client/device-preferences";
import type { Appearance } from "@feito/ui/client/themes";

describe("tamanho do texto do aparelho", () => {
  it("começa em 14px e limita o valor escolhido", () => {
    expect(fontSize({ theme: "system" })).toBe(FONT_SIZE.default);
    expect(fontSize({ theme: "system", fontSize: "larger" } as unknown as Appearance)).toBe(FONT_SIZE.default);
    expect(fontSize({ theme: "system", fontSize: 17.4 })).toBe(17);
    expect(fontSize({ theme: "system", fontSize: 2 })).toBe(FONT_SIZE.min);
    expect(fontSize({ theme: "system", fontSize: 99 })).toBe(FONT_SIZE.max);
  });

  it("mantém a raiz em 16px no tamanho padrão e a escala com o texto escolhido", () => {
    expect(rootFontSize(FONT_SIZE.default)).toBe(16);
    expect(rootFontSize(12)).toBeCloseTo(13.714, 3);
    expect(rootFontSize(21)).toBe(24);
  });
});

describe("indicador de sincronização", () => {
  it("aparece em todos os estados quando ligado", () => {
    for (const state of ["current", "syncing", "paused", "offline", "error"]) expect(syncIndicatorShown(state, false)).toBe(true);
  });

  it("desligado, só volta quando a sincronização tem um problema", () => {
    for (const state of ["current", "syncing", "paused"]) expect(syncIndicatorShown(state, true)).toBe(false);
    for (const state of ["offline", "login", "error", "disconnected"]) expect(syncIndicatorShown(state, true)).toBe(true);
  });
});
