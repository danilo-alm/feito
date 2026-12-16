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

  it("limita o arrasto e, de uma altura baixa, cai sem pano e se sacode no chão", () => {
    const { motion, pose } = setup({ width: 200, height: 80 });
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 500, y: 500 });
    vi.advanceTimersByTime(32);
    expect(pose()).toMatchObject({ mood: "held", x: 200, y: 80 });

    motion.release();
    vi.advanceTimersByTime(32);
    expect(pose()).toMatchObject({ mood: "fall", chute: "none" });
    vi.advanceTimersByTime(340);
    expect(pose()).toMatchObject({ mood: "land", y: 0, tilt: 0, chute: "none" });
    vi.advanceTimersByTime(470);
    expect(pose().mood).toBe("shake");
    motion.destroy();
  });

  it("freia a subida de um arremesso forte e abre o pano já caindo", () => {
    const { motion, pose } = setup({ width: 200, height: 3_000 });
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 0, y: 10 });
    vi.advanceTimersByTime(10);
    motion.move({ x: 0, y: 50 });
    motion.release();
    let peak = 0;
    const moods = new Set<string>();
    for (let elapsed = 0; elapsed < 1_200; elapsed += 16) {
      vi.advanceTimersByTime(16);
      peak = Math.max(peak, pose().y);
      moods.add(pose().mood);
    }
    // Sem o freio, 4000 px/s levariam o mascote a mais de 3000 px.
    expect(peak).toBeGreaterThan(200);
    expect(peak).toBeLessThan(450);
    expect(moods).toContain("tug");
    expect(pose()).toMatchObject({ mood: "glide", chute: "glide" });
    motion.destroy();
  });

  it("desce de pano aberto a 120 px/s, balançando, e o pano murcha depois do pouso", () => {
    const { motion, pose } = setup({ width: 200, height: 400 });
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 0, y: 300 });
    motion.release();
    vi.advanceTimersByTime(200);
    expect(pose()).toMatchObject({ mood: "tug", chute: "pop" });
    vi.advanceTimersByTime(600);
    expect(pose()).toMatchObject({ mood: "glide", chute: "glide" });

    const from = pose().y;
    const tilts = [pose().tilt];
    for (let elapsed = 0; elapsed < 1_000; elapsed += 16) {
      vi.advanceTimersByTime(16);
      tilts.push(pose().tilt);
    }
    expect((from - pose().y) / 1.008).toBeCloseTo(120, -1);
    expect(Math.max(...tilts)).toBeGreaterThan(4);
    expect(Math.min(...tilts)).toBeLessThan(-4);

    for (let elapsed = 0; elapsed < 3_000 && pose().y > 0; elapsed += 16) vi.advanceTimersByTime(16);
    expect(pose()).toMatchObject({ mood: "land", y: 0, chute: "fold" });
    vi.advanceTimersByTime(1_000);
    expect(pose().chute).toBe("none");
    motion.destroy();
  });

  it("pego no ar de pano aberto, fecha o pano e volta para a mão", () => {
    const { motion, pose } = setup({ width: 200, height: 400 });
    motion.begin({ x: 0, y: 0 });
    motion.move({ x: 0, y: 300 });
    motion.release();
    vi.advanceTimersByTime(800);
    expect(pose().chute).toBe("glide");

    motion.begin({ x: pose().x, y: pose().y });
    vi.advanceTimersByTime(16);
    expect(pose()).toMatchObject({ mood: "held", chute: "none" });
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
    expect(pose()).toMatchObject({ mood: "idle", y: 0, tilt: 0, chute: "none" });
    motion.destroy();
  });
});
