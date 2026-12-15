import { afterEach, describe, expect, it, vi } from "vitest";
import { createMascotMotion, releaseSpeed, throwSpeed, type MascotPose } from "@feito/ui/client/mascot-motion";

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

describe("movimento compartilhado do mascote", () => {
  function setup(bounds = { width: 200, height: 120 }, isNight = () => false) {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) =>
      setTimeout(() => draw(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    let pose: MascotPose | undefined;
    const showPose = (next: MascotPose) => { pose = next; };
    const motion = createMascotMotion({ bounds: () => bounds, isNight, showPose });
    motion.setVisible(true);
    motion.layout();
    return { motion, pose: () => pose! };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("caminha até o limite reservado pelo app e respeita a redução de movimento", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    const { motion, pose } = setup({ width: 60, height: 120 });

    vi.advanceTimersByTime(5_000);
    expect(pose()).toMatchObject({ mood: "walk", facing: "right" });
    vi.advanceTimersByTime(5_000);
    expect(pose().x).toBeLessThanOrEqual(60);

    motion.setReduced(true);
    expect(pose().mood).toBe("idle");
    motion.destroy();
  });

  it("limita o arrasto, volta do ar ao chão e se sacode após a queda", () => {
    const { motion, pose } = setup();
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 500, y: 500 });
    vi.advanceTimersByTime(32);
    expect(pose()).toMatchObject({ mood: "held", x: 200, y: 120 });

    motion.release();
    vi.advanceTimersByTime(32);
    expect(pose().mood).toBe("fall");
    vi.advanceTimersByTime(340);
    expect(pose()).toMatchObject({ mood: "land", y: 0, tilt: 0 });
    vi.advanceTimersByTime(470);
    expect(pose().mood).toBe("shake");
    motion.destroy();
  });

  it("preserva a posição quando uma tela oculta e depois mostra o mascote", () => {
    const { motion, pose } = setup();
    motion.setReduced(true);
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 110, y: 75 });
    motion.release();
    const landed = pose();
    expect(landed.x).toBe(134);

    motion.setVisible(false);
    vi.advanceTimersByTime(3_000);
    motion.setVisible(true);
    vi.advanceTimersByTime(100);
    expect(pose()).toEqual(landed);
    motion.destroy();
  });

  it("deixa o mascote tonto após quatro toques e reage às tarefas", () => {
    const { motion, pose } = setup();
    for (let tap = 0; tap < 4; tap++) {
      motion.begin({ x: 0, y: 0 });
      motion.release();
      if (tap === 0) expect(pose().mood).toBe("poke");
      vi.advanceTimersByTime(100);
    }
    expect(pose().mood).toBe("dizzy");

    motion.react("create");
    expect(pose().mood).toBe("look");
    motion.react("complete");
    expect(pose().mood).toBe("party");
    motion.destroy();
  });

  it("boceja à noite, dorme e volta ao chão sem animação quando o movimento é reduzido", () => {
    const { motion, pose } = setup(undefined, () => true);
    vi.advanceTimersByTime(100);
    expect(pose().mood).toBe("yawn");
    vi.advanceTimersByTime(1_600);
    expect(pose().mood).toBe("sleep");

    motion.setReduced(true);
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 0, y: 60 });
    expect(pose()).toMatchObject({ mood: "held", y: 60 });
    motion.release();
    expect(pose()).toMatchObject({ mood: "idle", y: 0, tilt: 0 });
    motion.destroy();
  });
});
