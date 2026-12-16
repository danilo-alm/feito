import { describe, expect, it } from "vitest";
import { CHUTE_BOX, chutePivot, MASCOT_CHUTES, MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { mascotMotions, mascotPart } from "@feito/ui/client/mascot-poses";

describe("animações do desenho do mascote", () => {
  it("levanta os pés alternadamente durante o passeio", () => {
    const walk = mascotMotions("broto", "walk");
    expect(mascotPart(walk["mc-legL"]!, [0, 0], 115).transform).toContain("rotate(-14)");
    expect(mascotPart(walk["mc-legR"]!, [0, 0], 115).transform).toBeUndefined();
    expect(mascotPart(walk["mc-legR"]!, [0, 0], 345).transform).toContain("rotate(-14)");
  });

  it("estica durante a queda e achata no chão antes de voltar ao normal", () => {
    const fall = mascotMotions("broto", "fall");
    const land = mascotMotions("broto", "land");
    expect(mascotPart(fall["mc-body"]!, [0, 0], 0).transform).toContain("scale(0.94 1.07)");
    expect(mascotPart(land["mc-body"]!, [0, 0], 0).transform).toContain("scale(1.28 0.68)");
    expect(mascotPart(land["mc-body"]!, [0, 0], 450).transform).toBeUndefined();
    expect(mascotPart(land["mc-body"]!, [0, 0], null).transform).toBeUndefined();
  });

  it("escalona os sinais de sono", () => {
    const sleep = mascotMotions("tux", "sleep");
    expect(mascotPart(sleep["mc-z1"]!, [0, 0], 810)).toMatchObject({ opacity: undefined });
    expect(mascotPart(sleep["mc-z2"]!, [0, 0], 810)).toMatchObject({ opacity: 0 });
  });

  it("segura as cordas e balança as pernas de pano aberto", () => {
    const glide = mascotMotions("novelo", "glide");
    expect(mascotPart(glide["mc-armL"]!, [0, 0], 0).transform).toContain("rotate(105)");
    expect(mascotPart(glide["mc-legL"]!, [0, 0], 0).transform).toContain("rotate(-10)");
    expect(mascotPart(glide["mc-legL"]!, [0, 0], 950).transform).toContain("rotate(10)");
    const tug = mascotMotions("tux", "tug");
    expect(mascotPart(tug["mc-body"]!, [0, 0], 147).transform).toContain("scale(0.9 1.14)");
  });
});

describe("panos dos mascotes", () => {
  it("cada mascote tem o seu pano, com o eixo do balanço acima da cabeça", () => {
    for (const species of Object.keys(MASCOT_NAMES) as (keyof typeof MASCOT_NAMES)[]) {
      const chute = MASCOT_CHUTES[species];
      expect(chute.canopy).toMatch(/^<(path|g|clipPath)/);
      expect(chute.rim).toBeGreaterThan(chute.pivot);
      expect(chute.rim).toBeLessThan(CHUTE_BOX.height);
      expect(chutePivot(species, 64)).toBeLessThan(0);
    }
    expect(chutePivot("broto", 128)).toBe(chutePivot("broto", 64) * 2);
  });
});
