import { describe, expect, it } from "vitest";
import { isCustomRepeat, repeatMenuHint, sameRepeat, stepDuration } from "@feito/ui/client/task-options";
import { translate } from "@feito/ui/client/locale";

describe("opções de repetição e duração", () => {
  it("anda de 15 em 15 minutos até uma hora e de 30 em 30 depois, entre nenhuma e um dia", () => {
    const up: number[] = [];
    for (let minutes = 0, i = 0; i < 6; i++) up.push(minutes = stepDuration(minutes, 1));
    expect(up).toEqual([15, 30, 45, 60, 90, 120]);
    expect([stepDuration(90, -1), stepDuration(60, -1), stepDuration(15, -1), stepDuration(0, -1)]).toEqual([60, 45, 0, 0]);
    expect(stepDuration(24 * 60, 1)).toBe(24 * 60);
    expect(stepDuration(50, 1)).toBe(60);
  });

  it("reconhece a mesma regra escrita de jeitos diferentes e as regras personalizadas", () => {
    expect(sameRepeat({ frequency: "weekly" }, { frequency: "weekly", interval: 1, basis: "scheduled", endsAtDeadline: false })).toBe(true);
    expect(sameRepeat({ frequency: "weekly" }, { frequency: "weekly", interval: 2 })).toBe(false);
    expect(sameRepeat(null, null)).toBe(true);
    expect(isCustomRepeat({ frequency: "daily" })).toBe(false);
    expect(isCustomRepeat({ frequency: "daily", basis: "completion" })).toBe(true);
  });

  it("diz quando cada repetição volta a partir da data", () => {
    expect(repeatMenuHint("daily", "2026-12-16", translate)).toBe("");
    expect(repeatMenuHint("monthly", "2026-12-16", translate)).toMatch(/16/);
  });
});
