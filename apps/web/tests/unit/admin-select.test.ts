import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { listZones } from "@feito/core/domain/timezones";
import { select } from "../../scripts/select";

const down = "\x1b[B";
const up = "\x1b[A";
const zones = listZones("pt-BR").map((zone) => ({ value: zone.id, label: zone.city, detail: zone.offsetLabel, search: zone.haystack }));
const fruits = ["uva", "manga", "caju"].map((value) => ({ value, label: value, detail: "", search: value }));

function run(options: typeof fruits, keys: string[], initial?: string) {
  const input = new PassThrough();
  const output = new PassThrough();
  const answer = select({ title: "Escolha", options, initial, input, output });
  for (const key of keys) input.write(key);
  return { answer, shown: () => String(output.read()) };
}

describe("lista do terminal", () => {
  it("anda com as setas, dá a volta e começa na opção indicada", async () => {
    expect(await run(fruits, [down, "\r"]).answer).toBe("manga");
    expect(await run(fruits, [up, "\r"]).answer).toBe("caju");
    expect(await run(fruits, [down, "\r"], "caju").answer).toBe("uva");
  });

  it("filtra fusos por cidade sem acento e por deslocamento", async () => {
    expect(await run(zones, ["sao pau", "\r"]).answer).toBe("America/Sao_Paulo");
    expect(await run(zones, ["são paulo", "\r"]).answer).toBe("America/Sao_Paulo");
    expect(await run(zones, ["utc-3 maceio", "\r"]).answer).toBe("America/Maceio");
  });

  it("não escolhe nada sem resultado e continua depois de apagar", async () => {
    const list = run(fruits, ["ux", down, "\r", "\x7f", "\r"]);
    expect(await list.answer).toBe("uva");
    expect(list.shown()).toContain("Nada encontrado.");
  });

  it("cancela com Ctrl+C ou quando a entrada termina", async () => {
    expect(await run(fruits, ["\x03"]).answer).toBeUndefined();
    const input = new PassThrough();
    const answer = select({ title: "Escolha", options: fruits, input, output: new PassThrough() });
    input.end();
    expect(await answer).toBeUndefined();
  });
});
