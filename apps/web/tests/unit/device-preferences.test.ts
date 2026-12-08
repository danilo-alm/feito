import { describe, expect, it } from "vitest";
import { FONT_SCALE, fontSize } from "@feito/ui/client/appearance";
import { syncIndicatorShown } from "@feito/ui/client/device-preferences";
import type { Appearance } from "@feito/ui/client/themes";

describe("tamanho do texto do aparelho", () => {
  it("começa no médio e descarta valores desconhecidos", () => {
    expect(fontSize({ theme: "system" })).toBe("default");
    expect(fontSize({ theme: "system", fontSize: "enorme" } as unknown as Appearance)).toBe("default");
    expect(fontSize({ theme: "system", fontSize: "larger" })).toBe("larger");
  });

  it("escala a partir do tamanho do navegador, com o médio sem mudança", () => {
    expect(FONT_SCALE).toEqual({ small: 0.875, default: 1, large: 1.125, larger: 1.25 });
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
