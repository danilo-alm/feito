import { describe, expect, it } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import { referenceDate } from "@feito/core/domain/preferences";
import { COZY_AMBIENCE, parseAmbience } from "@feito/ui/client/ambience";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";
import { seasonalAccessory } from "@feito/ui/client/seasonal";
import { accessoryArt, dressRig } from "@feito/ui/components/mascot-accessory";

describe("ambiente do aparelho", () => {
  it("começa na cara aconchegante e descarta valores desconhecidos", () => {
    expect(parseAmbience(null).active).toEqual(COZY_AMBIENCE);
    expect(parseAmbience("{corrompido").active).toEqual(COZY_AMBIENCE);
    expect(parseAmbience(JSON.stringify({ wallpaper: "neve", mascot: "dragao", wallpaperIntensity: 250, greeting: "sim", sounds: false })).active)
      .toEqual({ ...COZY_AMBIENCE, wallpaperIntensity: 100, sounds: false });
  });

  it("mantém as escolhas já gravadas no estilo ativo e inicia o outro com seus padrões", () => {
    const saved = { ...COZY_AMBIENCE, face: "classic", wallpaper: "tux", mascot: "picole", sounds: false };
    expect(parseAmbience(JSON.stringify(saved))).toEqual({ active: saved, alternate: COZY_AMBIENCE });
    expect(parseAmbience(JSON.stringify(COZY_AMBIENCE)).alternate)
      .toMatchObject({ face: "classic", titleFont: "classic", greeting: false, wallpaper: "none", mascot: "none" });
  });

  it("restaura o Tux como mascote", () => {
    expect(parseAmbience(JSON.stringify({ mascot: "tux" })).active.mascot).toBe("tux");
  });

  it("ativa acessórios sazonais por padrão e permite desligá-los", () => {
    expect(COZY_AMBIENCE.seasonalAccessories).toBe(true);
    expect(parseAmbience(JSON.stringify({ seasonalAccessories: false })).active.seasonalAccessories).toBe(false);
  });

  it("aceita a OpenDyslexic como fonte dos títulos e descarta fontes desconhecidas", () => {
    expect(parseAmbience(JSON.stringify({ titleFont: "dyslexic" })).active.titleFont).toBe("dyslexic");
    expect(parseAmbience(JSON.stringify({ titleFont: "comic" })).active.titleFont).toBe("cozy");
  });
});

describe("acessório sazonal", () => {
  it.each(["2026-12-01", "2026-12-31"]) ("usa o gorro em %s", (date) => {
    expect(seasonalAccessory(date)).toBe("santa-hat");
  });

  it.each(["2026-11-30", "2027-01-01"]) ("não usa gorro em %s", (date) => {
    expect(seasonalAccessory(date)).toBeNull();
  });

  it("usa a data civil no fuso da conta", () => {
    const instant = Temporal.Instant.from("2026-12-01T00:30:00Z");
    expect(seasonalAccessory(referenceDate("America/Maceio", instant))).toBeNull();
    expect(seasonalAccessory(referenceDate("Asia/Tokyo", instant))).toBe("santa-hat");
  });

  it("posiciona o gorro para cada espécie e o prende ao corpo animado", () => {
    for (const species of ["broto", "novelo", "castanha", "pipoca", "picole", "tux"] as const) {
      const art = accessoryArt("santa-hat", species);
      expect(art).toContain('class="mc-accessory mc-acc-santa-hat"');
      // O CSS usa `transform-box: fill-box`: um `transform` giraria o gorro em volta da própria caixa e ele flutuaria.
      expect(art).not.toContain("transform");
      // O gorro fica na metade de cima do quadro, assentado na cabeça.
      const ys = [...art.matchAll(/(?:d="[^"]*"|cy="([\d.-]+)")/g)].flatMap((match) => match[1]
        ? [Number(match[1])]
        : [...match[0].matchAll(/-?\d+(?:\.\d+)?/g)].filter((_, index) => index % 2 === 1).map(Number));
      expect(Math.min(...ys)).toBeGreaterThan(0);
      expect(Math.max(...ys)).toBeLessThan(40);
    }
    expect(dressRig('<g class="mc-body"><path /></g>', "<hat />"))
      .toBe('<g class="mc-body"><path /><hat /></g>');
  });
});

describe("saudação do Hoje", () => {
  it.each([[4, "night"], [5, "morning"], [11, "morning"], [12, "afternoon"], [17, "afternoon"], [18, "night"], [23, "night"]] as const)(
    "às %ih é %s", (hour, period) => expect(greetingPeriod(hour)).toBe(period));

  it("usa a hora do fuso da conta", () => {
    const instant = new Date("2026-12-06T02:30:00Z");
    expect(hourIn("UTC", instant)).toBe(2);
    expect(hourIn("America/Sao_Paulo", instant)).toBe(23);
    expect(hourIn("Asia/Tokyo", instant)).toBe(11);
  });

  it("chama pelo apelido ou pela primeira palavra do nome", () => {
    expect(greetingName({ displayName: "  Ana   Souza ", nickname: "" })).toBe("Ana");
    expect(greetingName({ displayName: "Ana Souza", nickname: " Aninha " })).toBe("Aninha");
    expect(greetingName({})).toBeUndefined();
  });
});
