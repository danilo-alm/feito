import { describe, expect, it } from "vitest";
import { COZY_AMBIENCE, parseAmbience } from "@feito/ui/client/ambience";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";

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

  it("aceita a OpenDyslexic como fonte dos títulos e descarta fontes desconhecidas", () => {
    expect(parseAmbience(JSON.stringify({ titleFont: "dyslexic" })).active.titleFont).toBe("dyslexic");
    expect(parseAmbience(JSON.stringify({ titleFont: "comic" })).active.titleFont).toBe("cozy");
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
