import { describe, expect, it } from "vitest";
import { PROJECT_ICONS } from "@feito/core/validation/project-style";
import { languages } from "@feito/ui/client/locale";
import { PROJECT_ICON_GROUPS, projectIconName, searchProjectIcons } from "@feito/ui/client/project-icon-names";
import { PROJECT_ICON_PATHS } from "@feito/ui/client/project-icon-paths";
import english from "../../../../packages/ui/src/i18n/en.json";

const entries = PROJECT_ICON_GROUPS.flatMap((group) => group.icons);
const found = (query: string) => searchProjectIcons(query).flatMap((group) => group.icons.map((icon) => icon.value));

describe("catálogo de ícones de projeto", () => {
  it("tem os arquivos gerados em dia com a fonte e nomes distintos em cada idioma", () => {
    expect(entries.map((entry) => entry.value)).toEqual([...PROJECT_ICONS]);
    expect(Object.keys(PROJECT_ICON_PATHS)).toEqual([...PROJECT_ICONS]);
    for (const { value: locale } of languages) {
      const names = entries.map((entry) => entry.names[locale]);
      expect(names.filter((name) => !name?.trim()), locale).toEqual([]);
      expect(names.filter((name, index) => names.indexOf(name) !== index), locale).toEqual([]);
    }
    for (const { label } of PROJECT_ICON_GROUPS) expect(Object.hasOwn(english, label), label).toBe(true);
  });

  it("busca por nome e sinônimo, sem acentos e em outros idiomas", () => {
    expect(found("coracao")).toEqual(["heart"]);
    expect(found("dentista")).toEqual(["dental"]);
    expect(found("Dentist")).toEqual(["dental"]);
    expect(found("perro")).toContain("dog");
    expect(found("e-mail")).toContain("mail");
    expect(found("tenis mesa")).toEqual(["ping-pong"]);
    expect(found("nada parecido")).toEqual([]);
    expect(found(" ")).toHaveLength(PROJECT_ICONS.length);
  });

  it("dá o nome no idioma da conta", () => {
    expect(projectIconName("train", "pt-BR")).toBe("Trem");
    expect(projectIconName("train", "pt-PT")).toBe("Comboio");
    expect(projectIconName("train", "de")).toBe("Zug");
  });
});
