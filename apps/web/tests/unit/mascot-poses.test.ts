import { describe, expect, it } from "vitest";
import { CHUTE_BOX, chutePivot, MASCOT_CHUTES, MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { mascotMatrix, mascotMotions, mascotPose } from "@feito/ui/client/mascot-poses";

const REST = { x: 0, y: 0, turn: 0, sx: 1, sy: 1, opacity: 1 };

describe("animações do desenho do mascote", () => {
  it("levanta os pés alternadamente durante o passeio", () => {
    const walk = mascotMotions("broto", "walk");
    expect(mascotPose(walk["mc-legL"]!, 115)).toMatchObject({ turn: -14 });
    expect(mascotPose(walk["mc-legR"]!, 115)).toEqual(REST);
    expect(mascotPose(walk["mc-legR"]!, 345)).toMatchObject({ turn: -14 });
  });

  it("estica durante a queda e achata no chão antes de voltar ao normal", () => {
    const fall = mascotMotions("broto", "fall");
    const land = mascotMotions("broto", "land");
    expect(mascotPose(fall["mc-body"]!, 0)).toMatchObject({ sx: .94, sy: 1.07 });
    expect(mascotPose(land["mc-body"]!, 0)).toMatchObject({ sx: 1.28, sy: .68 });
    expect(mascotPose(land["mc-body"]!, 450)).toEqual(REST);
    expect(mascotPose(land["mc-body"]!, null)).toEqual(REST);
  });

  it("comemora duas vezes e, no fim do primeiro acesso, sem parar", () => {
    const party = mascotMotions("broto", "party");
    expect(mascotPose(party["mc-body"]!, 3 * 950 + 323)).toEqual(REST);
    const endless = mascotMotions("broto", "party", true);
    expect(mascotPose(endless["mc-body"]!, 3 * 950 + 323)).toMatchObject({ y: -24 });
    expect(mascotPose(endless["mc-confetti-piece"]!, 3 * 950 + 380)).toMatchObject({ opacity: 1 });
  });

  it("escalona os sinais de sono", () => {
    const sleep = mascotMotions("tux", "sleep");
    expect(mascotPose(sleep["mc-z1"]!, 810)).toMatchObject({ opacity: 1 });
    expect(mascotPose(sleep["mc-z2"]!, 810)).toMatchObject({ opacity: 0 });
  });

  it("segura as cordas e balança as pernas de pano aberto", () => {
    const glide = mascotMotions("novelo", "glide");
    expect(mascotPose(glide["mc-armL"]!, 0)).toMatchObject({ turn: 105 });
    expect(mascotPose(glide["mc-legL"]!, 0)).toMatchObject({ turn: -10 });
    expect(mascotPose(glide["mc-legL"]!, 950)).toMatchObject({ turn: 10 });
    const tug = mascotMotions("tux", "tug");
    expect(mascotPose(tug["mc-body"]!, 147)).toMatchObject({ sx: .9, sy: 1.14 });
  });

  it("gira e escala cada parte em torno da sua origem no desenho", () => {
    expect(mascotMatrix(REST, [40, 73])).toEqual([1, 0, -0, 1, 0, 0]);
    const turned = mascotMatrix({ ...REST, turn: 90, x: 2 }, [10, 20]);
    const [a, b, c, d, e, f] = turned;
    // The origin stays put, apart from the move, and a point to its right ends up below it.
    expect(a * 10 + c * 20 + e).toBeCloseTo(12);
    expect(b * 10 + d * 20 + f).toBeCloseTo(20);
    expect(a * 11 + c * 20 + e).toBeCloseTo(12);
    expect(b * 11 + d * 20 + f).toBeCloseTo(21);
    const squashed = mascotMatrix({ ...REST, sx: 2, sy: .5 }, [10, 20]);
    expect(squashed[0] * 12 + squashed[2] * 24 + squashed[4]).toBeCloseTo(14);
    expect(squashed[1] * 12 + squashed[3] * 24 + squashed[5]).toBeCloseTo(22);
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
