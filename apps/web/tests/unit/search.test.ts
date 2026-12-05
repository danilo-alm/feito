import { describe, expect, it } from "vitest";
import { descriptionMatch, searchMatches, textMatchRank } from "@feito/core/domain/search";

const marked = (value: string, term: string) => searchMatches(value, term).map(({ start, end }) => value.slice(start, end));
const match = (description: string, term: string, title = "Tarefa") => descriptionMatch({ title, description }, term);

describe("destaque da busca", () => {
  it("prioriza a melhor ocorrência no campo, inclusive depois de uma ocorrência parcial", () => {
    expect(["Café", "Café com leite", "Descafeinado e café", "Descafeinado", "Chá"]
      .map((value) => textMatchRank(value, "cafe"))).toEqual([0, 1, 2, 3, null]);
  });

  it("encontra todas as ocorrências sem diferenciar acento nem maiúscula", () => {
    expect(marked("Relatório do RELATORIO", "relatório")).toEqual(["Relatório", "RELATORIO"]);
    expect(marked("🎉 cafe\u0301 pronto", "café")).toEqual(["cafe\u0301"]);
    expect(marked("Nada aqui", "")).toEqual([]);
  });

  it("só explica o resultado pela descrição quando o título não casa", () => {
    expect(match("Enviar o contrato", "contrato", "Contrato novo")).toBeNull();
    expect(match("Enviar o contrato", "contrato")).toBe("Enviar o contrato");
    expect(match("Enviar o contrato", "")).toBeNull();
  });

  it("corta textos longos em volta do termo", () => {
    const excerpt = match(`${"antes ".repeat(60)}contrato ${"depois ".repeat(60)}`, "contrato")!;
    expect(excerpt).toMatch(/^…(antes )+contrato (depois ?)+…$/);
    expect(excerpt.indexOf("contrato")).toBeLessThan(36);
    expect(excerpt.length).toBeLessThan(210);
  });

  it("tira a marcação Markdown, mas preserva o termo que só existe nela", () => {
    expect(match("## Plano\n- [ ] Ler o **contrato**\n- Ver [o site](https://exemplo.com)", "contrato"))
      .toBe("Plano Ler o contrato Ver o site");
    expect(match("Ver [o site](https://exemplo.com)", "exemplo.com")).toBe("Ver [o site](https://exemplo.com)");
    expect(match("Usar nome_do_campo em 2 * 3", "campo")).toBe("Usar nome_do_campo em 2 * 3");
  });
});
