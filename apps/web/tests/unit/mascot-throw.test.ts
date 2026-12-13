import { describe, expect, it } from "vitest";
import { releaseSpeed, throwSpeed } from "@feito/ui/components/mascot";

describe("arremesso do mascote", () => {
  it("mantém o impulso para cima ao soltar durante o arrasto", () => {
    const trail = [{ at: 1000, x: 100, y: 200 }, { at: 1040, x: 104, y: 240 }, { at: 1080, x: 108, y: 280 }];
    expect(throwSpeed(trail, 1080)).toEqual({ vx: 100, vy: 1000 });
  });

  it("usa só os últimos 100 ms do arrasto", () => {
    const trail = [{ at: 900, x: 0, y: 0 }, { at: 1000, x: 100, y: 300 }, { at: 1050, x: 110, y: 300 }];
    expect(throwSpeed(trail, 1050)).toEqual({ vx: 200, vy: 0 });
  });

  it("cai sem impulso quando o arrasto parou antes de soltar", () => {
    const trail = [{ at: 1000, x: 100, y: 200 }, { at: 1040, x: 100, y: 260 }];
    expect(throwSpeed(trail, 1300)).toEqual({ vx: 0, vy: 0 });
  });

  it("sai na velocidade real do arrasto, sem amortecer", () => {
    expect(releaseSpeed({ vx: 1500, vy: -2000 })).toEqual({ vx: 1500, vy: -2000 });
    expect(releaseSpeed({ vx: 3000, vy: 0 }).vx).toBeGreaterThan(releaseSpeed({ vx: 1000, vy: 0 }).vx);
  });

  it("limita só o módulo de um arremesso exagerado e mantém a direção", () => {
    const speed = releaseSpeed({ vx: 6000, vy: 8000 });
    expect(Math.hypot(speed.vx, speed.vy)).toBeCloseTo(4000);
    expect(speed.vy / speed.vx).toBeCloseTo(8000 / 6000);
  });
});
