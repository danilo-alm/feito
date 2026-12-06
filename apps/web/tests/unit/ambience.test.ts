import { describe, expect, it } from "vitest";
import { ambienceForFace, COZY_AMBIENCE, parseAmbience } from "@feito/ui/client/ambience";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";

describe("ambiente do aparelho", () => {
  it("começa na cara aconchegante e descarta valores desconhecidos", () => {
    expect(parseAmbience(null)).toEqual(COZY_AMBIENCE);
    expect(parseAmbience("{corrompido")).toEqual(COZY_AMBIENCE);
    expect(parseAmbience(JSON.stringify({ wallpaper: "neve", mascot: "dragao", wallpaperIntensity: 250, greeting: "sim", sounds: false })))
      .toEqual({ ...COZY_AMBIENCE, wallpaperIntensity: 100, sounds: false });
    expect(parseAmbience(JSON.stringify({ wallpaper: "none", mascot: "none", titleFont: "classic" })))
      .toMatchObject({ wallpaper: "none", mascot: "none", titleFont: "classic" });
  });

  it("a cara clássica desliga o aconchego e a aconchegante devolve o que estava escolhido", () => {
    const chosen = { ...COZY_AMBIENCE, wallpaper: "tux" as const, mascot: "pipoca" as const, sounds: false };
    const classic = ambienceForFace(chosen, "classic");
    expect(classic).toEqual({ ...chosen, face: "classic", titleFont: "classic", greeting: false, wallpaper: "none", mascot: "none" });
    expect(ambienceForFace(classic, "cozy")).toEqual({ ...classic, face: "cozy", titleFont: "cozy", greeting: true, wallpaper: "folhas", mascot: "broto" });
    expect(ambienceForFace(chosen, "cozy")).toMatchObject({ wallpaper: "tux", mascot: "pipoca", sounds: false });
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
