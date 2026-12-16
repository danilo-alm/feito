export type MascotMood = "idle" | "walk" | "look" | "party" | "sleep" | "poke" | "dizzy" | "held" | "fall" | "tug" | "glide" | "land" | "shake" | "yawn" | "bored";

export const MASCOT_SIZE = 64;
const TICK = 100;
const between = (min: number, max: number) => min + Math.random() * (max - min);
const ticks = (min: number, max: number) => Math.round(between(min, max) * 1000 / TICK);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Brincadeira: o arrasto começa depois de 6 px; quatro toques em 1,4 s deixam o mascote tonto.
export const DRAG_START = 6;
const DIZZY_TAPS = 4;
const DIZZY_WINDOW = 1400;
const GRAVITY = 2600;
// Solto, sai na velocidade real do arrasto, só limitada a 4000 px/s para um salto do ponteiro não o teletransportar.
const MAX_THROW = 4000;
// A velocidade do arremesso vem do arrasto nos últimos 100 ms antes de soltar; parado mais que isso, ele só cai.
const THROW_WINDOW = 100;
const MAX_TILT = 28;
// Subindo, o arremesso perde metade da velocidade a cada 70 ms, e de lado, a cada 270 ms: vai alto, mas não some.
const RISE_BRAKE = 10;
const AIR_DRAG = 2.6;
// Já caindo há 0,12 s e acima de 90 px, abre o pano, que dá um tranco por 420 ms. Daí desce a 120 px/s, balançando
// ±9° a cada 1,9 s com o eixo no pano. No chão, o pano murcha em 900 ms. Caindo de mais baixo, não abre.
const CHUTE_DELAY = 0.12;
const CHUTE_MIN_HEIGHT = 90;
const CHUTE_SPEED = 120;
const CHUTE_SETTLE = 6;
const CHUTE_DRAG = 1.2;
const CHUTE_SWAY = 9;
const CHUTE_PERIOD = 1.9;
const CHUTE_POP_MS = 420;
export const CHUTE_FOLD_MS = 900;
// Antes de dormir, boceja. Depois de 8 min sem ponteiro nem tecla no app, fica entediado, no máximo a cada 10 min.
const YAWN_MS = 1600;
const BORED_AFTER = 8 * 60_000;
const BORED_EVERY = 10 * 60_000;
const BORED_MS = 3200;
// Parado, vira para o cursor do mouse quando ele passa a menos de 180 px.
const WATCH_RADIUS = 180;

export type Facing = "left" | "right";
/** O pano: estourando, descendo aberto ou murchando no chão. */
export type ChuteState = "none" | "pop" | "glide" | "fold";
/**
 * `y` é a altura acima da borda de baixo. `play` segura um humor até `until` e depois passa para `next`.
 * `falling` conta o tempo já caindo, `drifting` o tempo com o pano aberto, e o pano murcha até `chuteUntil`.
 */
type Walk = {
  x: number; y: number; vx: number; vy: number; tilt: number;
  target: number; speed: number; mood: MascotMood; facing: Facing; wait: number;
  until: number; next?: { mood: MascotMood; ms: number };
  chute: ChuteState; falling: number; drifting: number; chuteUntil: number;
};

/** No ar: na mão, caindo ou de pano aberto. Fora do passeio e das reações. */
export const isAirborne = (mood: MascotMood) => mood === "held" || mood === "fall" || mood === "tug" || mood === "glide";
type TrailPoint = { at: number; x: number; y: number };
type Point = { x: number; y: number };
type Grab = { start: Point; offset: Point; dragging: boolean; trail: TrailPoint[] };
export type MascotPose = Point & Pick<Walk, "tilt" | "mood" | "facing" | "chute">;

/** Velocidade do arrasto logo antes de soltar, em px/s, com `y` positivo para cima. */
export function throwSpeed(trail: TrailPoint[], now: number) {
  const recent = trail.filter((point) => now - point.at <= THROW_WINDOW);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (!first || !last || last.at - first.at < 8) return { vx: 0, vy: 0 };
  const seconds = (last.at - first.at) / 1000;
  return { vx: (last.x - first.x) / seconds, vy: (last.y - first.y) / seconds };
}

/** Velocidade com que o mascote sai da mão: a do arrasto, com o módulo limitado e a direção mantida. */
export function releaseSpeed({ vx, vy }: { vx: number; vy: number }) {
  const scale = Math.min(1, MAX_THROW / (Math.hypot(vx, vy) || 1));
  return { vx: vx * scale, vy: vy * scale };
}

type MotionOptions = {
  bounds: () => { width: number; height: number };
  showPose: (pose: MascotPose) => void;
  isNight?: () => boolean;
  onPoke?: () => void;
  walkSpeedMultiplier?: number;
};

/** Passeio, reações e física em coordenadas locais, com y positivo acima do chão. */
export function createMascotMotion({ bounds, showPose, isNight, onPoke, walkSpeedMultiplier = 1 }: MotionOptions) {
  const state: Walk = { x: 24, y: 0, vx: 0, vy: 0, tilt: 0, target: 24, speed: 0, mood: "idle", facing: "right", wait: ticks(2, 5), until: 0,
    chute: "none", falling: 0, drifting: 0, chuteUntil: 0,
  };
  let grab: Grab | null = null;
  let taps: number[] = [];
  let paused = false;
  let visible = false;
  let reduced = false;
  const width = () => Math.max(0, bounds().width);
  const height = () => Math.max(0, bounds().height);
  const faceCenter = () => { state.facing = state.x < width() / 2 ? "right" : "left"; };
  const publish = () => {
    const { x, y, tilt, mood, facing, chute } = state;
    showPose({ x, y, tilt, mood, facing, chute });
  };

  // Arremesso freado na subida e queda livre até abrir o pano, quicando nas paredes. No alto da área, para de subir.
  let frame = 0;
  let last = 0;
  let previousX = state.x;
  const physics = (now: number) => {
    frame = 0;
    if (paused || !visible) return;
    if (!isAirborne(state.mood)) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    const maxX = width();
    let swing = 0;
    let follow = 12;
    if (state.mood === "held") {
      // A velocidade vem do próprio arrasto; parado, o balanço volta ao centro.
      state.vx = state.vx * 0.7 + ((state.x - previousX) / Math.max(dt, 0.001)) * 0.3;
      previousX = state.x;
      swing = clamp(state.vx * 0.035, -MAX_TILT, MAX_TILT);
    } else {
      if (state.mood === "fall") {
        state.vy -= GRAVITY * dt;
        if (state.vy > 0) state.vy *= Math.exp(-RISE_BRAKE * dt);
        state.vx *= Math.exp(-AIR_DRAG * dt);
        if (state.vy <= 0) state.falling += dt;
        if (state.vy <= 0 && state.falling >= CHUTE_DELAY && state.y > CHUTE_MIN_HEIGHT) {
          Object.assign(state, { mood: "tug", chute: "pop", drifting: 0 });
        }
        swing = clamp(state.vx * 0.035, -MAX_TILT, MAX_TILT);
      } else {
        // De pano aberto, chega logo à velocidade de descida e balança como um pêndulo preso nele.
        state.drifting += dt;
        state.vy += (-CHUTE_SPEED - state.vy) * (1 - Math.exp(-CHUTE_SETTLE * dt));
        state.vx *= Math.exp(-CHUTE_DRAG * dt);
        if (state.mood === "tug" && state.drifting * 1000 >= CHUTE_POP_MS) Object.assign(state, { mood: "glide", chute: "glide" });
        swing = CHUTE_SWAY * Math.sin((2 * Math.PI * state.drifting) / CHUTE_PERIOD) * Math.min(1, state.drifting / 0.5)
          + clamp(state.vx * 0.02, -12, 12);
        follow = 6;
      }
      state.x += state.vx * dt;
      state.y += state.vy * dt;
      if (state.x < 0 || state.x > maxX) {
        state.x = clamp(state.x, 0, maxX);
        state.vx = -state.vx * 0.5;
      }
      const maxY = height();
      if (state.y > maxY) {
        state.y = maxY;
        state.vy = Math.min(0, state.vy);
      }
      if (Math.abs(state.vx) > 30) state.facing = state.vx < 0 ? "left" : "right";
      if (state.y <= 0) {
        const opened = state.chute !== "none";
        Object.assign(state, {
          y: 0, vx: 0, vy: 0, tilt: 0, mood: "land", until: performance.now() + 450, next: { mood: "shake", ms: 520 },
          chute: opened ? "fold" : "none", chuteUntil: performance.now() + CHUTE_FOLD_MS,
        });
        return publish();
      }
    }
    // Pendurado, o corpo fica para trás do movimento. Com movimento reduzido, não balança.
    state.tilt += ((reduced ? 0 : swing) - state.tilt) * Math.min(1, dt * follow);
    publish();
    frame = requestAnimationFrame(physics);
  };
  const startPhysics = () => {
    if (paused || !visible) return;
    if (reduced && state.mood === "held") return;
    if (reduced && state.mood !== "held") {
      // Sem animação: volta direto para a borda de baixo, sem pano.
      Object.assign(state, { y: 0, vx: 0, vy: 0, tilt: 0, mood: "idle", until: 0, next: undefined, wait: ticks(2, 4), chute: "none" });
      return publish();
    }
    last = 0;
    previousX = state.x;
    if (!frame) frame = requestAnimationFrame(physics);
  };

  let lastActivity = performance.now();
  let lastBored = -Infinity;
  let pointer: Point | null = null;
  const activity = () => { lastActivity = performance.now(); };
  const cursorSide = (): Facing | null => {
    if (!pointer || Math.hypot(pointer.x - state.x, pointer.y - state.y) > WATCH_RADIUS) return null;
    return pointer.x < state.x ? "left" : "right";
  };

  /** Boceja e depois dorme por `ms`; com movimento reduzido, dorme direto. */
  const fallAsleep = (state: Walk, ms: number) => {
    if (reduced) {
      state.mood = "sleep";
      state.wait = Math.round(ms / TICK);
      return;
    }
    state.mood = "yawn";
    state.until = performance.now() + YAWN_MS;
    state.next = { mood: "sleep", ms };
  };

  const step = () => {
    if (isAirborne(state.mood)) return;
    if (state.chute === "fold" && performance.now() >= state.chuteUntil) state.chute = "none";
    const max = width();
    state.x = Math.min(state.x, max);
    state.target = Math.min(state.target, max);
    state.y = Math.min(state.y, height());
    if (state.until) {
      if (performance.now() < state.until) return publish();
      const next = state.next;
      state.next = undefined;
      if (next?.mood === "sleep") {
        // O sono que vem do bocejo dura pela espera do passeio, como um cochilo comum.
        state.until = 0;
        state.mood = "sleep";
        state.wait = Math.round(next.ms / TICK);
        return publish();
      }
      if (next) {
        state.mood = next.mood;
        state.until = performance.now() + next.ms;
        return publish();
      }
      state.until = 0;
      state.mood = "look";
      faceCenter();
      state.wait = ticks(1, 3);
      return publish();
    }
    if (isNight?.()) {
      if (state.mood !== "sleep") fallAsleep(state, 60_000);
      return publish();
    }
    const side = state.mood === "walk" || state.mood === "sleep" ? null : cursorSide();
    if (reduced) {
      state.mood = "idle";
      if (side) state.facing = side;
      return publish();
    }
    const now = performance.now();
    if (state.mood === "idle" && now - lastActivity > BORED_AFTER && now - lastBored > BORED_EVERY) {
      lastBored = now;
      state.mood = "bored";
      state.until = now + BORED_MS;
      state.next = undefined;
      return publish();
    }
    if (state.mood === "walk") {
      const distance = state.target - state.x;
      if (Math.abs(distance) <= state.speed) {
        state.x = state.target;
        state.mood = Math.random() < 0.3 ? "look" : "idle";
        if (state.mood === "look") faceCenter();
        state.wait = ticks(2, 6);
      } else {
        state.x += Math.sign(distance) * state.speed;
        state.facing = distance > 0 ? "right" : "left";
        // De vez em quando para no meio do caminho.
        if (Math.random() < 0.015) { state.mood = "idle"; state.wait = ticks(1, 3); }
      }
      return publish();
    }
    if (state.wait > 0) {
      state.wait -= 1;
      if (side && (state.mood === "idle" || state.mood === "look")) {
        state.mood = "look";
        state.facing = side;
      } else if (state.mood === "idle" && Math.random() < 0.01) {
        // Parado, às vezes dá uma olhada para o meio da tela.
        state.mood = "look";
        faceCenter();
      }
      return publish();
    }
    if (state.mood === "sleep" || Math.random() >= 0.12) {
      state.target = Math.round(between(0, max));
      state.speed = between(1.2, 3) * walkSpeedMultiplier;
      state.mood = Math.abs(state.target - state.x) > 4 ? "walk" : "idle";
      state.wait = state.mood === "idle" ? ticks(2, 5) : 0;
    } else {
      fallAsleep(state, between(8, 20) * 1000);
    }
    publish();
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const resume = () => {
    if (paused || !visible) return;
    activity();
    timer = setInterval(step, TICK);
    if (isAirborne(state.mood)) startPhysics();
  };
  const layout = () => {
    // A pista escondida da landing volta com o mesmo ponto de partida.
    if (bounds().width < 0) return publish();
    state.x = Math.min(state.x, width());
    state.target = Math.min(state.target, width());
    state.y = Math.min(state.y, height());
    publish();
  };

  const place = (point: Point, current: Grab) => {
    state.x = clamp(point.x - current.offset.x, 0, width());
    state.y = clamp(point.y - current.offset.y, 0, height());
    if (reduced) publish();
    const at = performance.now();
    current.trail = [...current.trail.filter((point) => at - point.at <= THROW_WINDOW), { at, x: state.x, y: state.y }];
  };

  const startDrag = (current: Grab) => {
    current.dragging = true;
    Object.assign(state, { mood: "held", vx: 0, vy: 0, until: 0, next: undefined, chute: "none" });
    startPhysics();
  };

  const begin = (point: Point, offset = { x: point.x - state.x, y: point.y - state.y }) => {
    if (!visible || paused || grab) return false;
    activity();
    const current: Grab = { start: point, offset, dragging: false, trail: [] };
    grab = current;
    // Pego no ar, de pano aberto ou não, volta a ficar pendurado na hora.
    if (isAirborne(state.mood)) {
      state.tilt = 0;
      startDrag(current);
      place(point, current);
    }
    return true;
  };

  const move = (point: Point) => {
    const current = grab;
    if (!current) return;
    if (!current.dragging) {
      if (Math.hypot(point.x - current.start.x, point.y - current.start.y) < DRAG_START) return;
      startDrag(current);
    }
    place(point, current);
  };

  const release = (canceled = false) => {
    const current = grab;
    if (!current) return;
    grab = null;
    if (current.dragging) {
      const speed = canceled ? { vx: 0, vy: 0 } : throwSpeed(current.trail, performance.now());
      Object.assign(state, { mood: "fall", falling: 0, drifting: 0 }, releaseSpeed(speed));
      startPhysics();
    } else if (!canceled) {
      poke();
    }
  };

  const poke = () => {
    if (!visible || paused || grab || isAirborne(state.mood)) return;
    // Um toque: cutucada. Vários seguidos: fica tonto.
    const now = performance.now();
    taps = [...taps.filter((at) => now - at < DIZZY_WINDOW), now];
    const dizzy = taps.length >= DIZZY_TAPS;
    if (dizzy) taps = [];
    state.mood = dizzy ? "dizzy" : "poke";
    state.until = now + (dizzy ? 1900 : 750);
    state.next = dizzy ? { mood: "shake", ms: 520 } : undefined;
    state.wait = 0;
    onPoke?.();
    publish();
  };

  return {
    activity, begin, move, release, poke, layout,
    watch(point: Point | null) { pointer = point; },
    react(kind: "create" | "complete") {
      if (!visible || paused || isAirborne(state.mood)) return;
      state.mood = kind === "complete" ? "party" : "look";
      faceCenter();
      state.until = performance.now() + (kind === "complete" ? 1900 : 1600);
      state.next = undefined;
      publish();
    },
    setReduced(next: boolean) {
      if (next === reduced) return;
      reduced = next;
      if (!visible || paused) return;
      if (isAirborne(state.mood)) {
        if (reduced) {
          cancelAnimationFrame(frame);
          frame = 0;
          state.tilt = 0;
        }
        startPhysics();
        publish();
      } else {
        step();
      }
    },
    setVisible(next: boolean) {
      if (next === visible) return;
      visible = next;
      if (next) resume();
      else stop();
    },
    setPaused(next: boolean) {
      if (next === paused) return;
      paused = next;
      if (paused) {
        stop();
        grab = null;
        Object.assign(state, { y: 0, vx: 0, vy: 0, tilt: 0, mood: "idle", until: 0, next: undefined, wait: ticks(2, 5), chute: "none" });
      } else resume();
      layout();
    },
    destroy: stop,
  };
}

type MascotMotionOptions = {
  area: HTMLElement;
  pos: HTMLElement;
  button: HTMLButtonElement;
  ceiling?: HTMLElement;
  size: number;
  walkSpeedMultiplier?: number;
  showPose: (mood: MascotMood, facing: Facing) => void;
  isNight?: () => boolean;
  onPoke?: () => void;
};

/** Liga o passeio ao DOM no web, no desktop e na landing. */
export function mountMascotMotion({ area, pos, button, ceiling, size, showPose, ...options }: MascotMotionOptions) {
  const motion = createMascotMotion({
    ...options,
    bounds: () => ({
      width: area.clientWidth - size,
      height: area.getBoundingClientRect().bottom - (ceiling?.getBoundingClientRect().top ?? 0) - size,
    }),
    showPose: ({ x, y, tilt, mood, facing, chute }) => {
      pos.style.setProperty("--mascot-x", `${x}px`);
      pos.style.setProperty("--mascot-y", `${y}px`);
      pos.style.setProperty("--mascot-tilt", `${tilt}deg`);
      // O pano (`.mascot-chute`) vem com o desenho; aberto, o balanço passa a girar em volta dele.
      const canopy = pos.querySelector<SVGElement>(".mascot-chute");
      if (canopy) canopy.dataset.state = chute;
      const open = chute === "pop" || chute === "glide";
      pos.style.transformOrigin = open && canopy?.dataset.pivot ? `50% ${canopy.dataset.pivot}px` : "";
      area.classList.toggle("is-free", isAirborne(mood));
      area.classList.toggle("is-held", mood === "held");
      showPose(mood, facing);
    },
  });
  const events = new AbortController();
  const { signal } = events;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let pointerId: number | null = null;
  const point = (event: PointerEvent) => {
    const rect = area.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: rect.bottom - event.clientY - size };
  };
  const dropCapture = () => {
    const id = pointerId;
    pointerId = null;
    if (id !== null && button.hasPointerCapture(id)) button.releasePointerCapture(id);
  };
  const release = (event: PointerEvent, canceled: boolean) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    motion.release(canceled);
  };

  window.addEventListener("pointerdown", motion.activity, { passive: true, signal });
  window.addEventListener("keydown", motion.activity, { passive: true, signal });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const local = point(event);
    motion.watch({ x: local.x - size / 2, y: local.y + size / 2 });
  }, { passive: true, signal });
  document.addEventListener("visibilitychange", () => motion.setVisible(!document.hidden), { signal });
  reduced.addEventListener("change", () => motion.setReduced(reduced.matches), { signal });

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || pointerId !== null) return;
    const box = button.getBoundingClientRect();
    if (!motion.begin(point(event), { x: event.clientX - box.left, y: box.top - event.clientY })) return;
    event.preventDefault();
    pointerId = event.pointerId;
    button.setPointerCapture(event.pointerId);
  }, { signal });
  button.addEventListener("pointermove", (event) => {
    if (event.pointerId === pointerId) motion.move(point(event));
  }, { signal });
  button.addEventListener("pointerup", (event) => release(event, false), { signal });
  button.addEventListener("pointercancel", (event) => release(event, true), { signal });
  button.addEventListener("lostpointercapture", (event) => release(event, true), { signal });
  button.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
  button.addEventListener("click", (event) => { if (event.detail === 0) motion.poke(); }, { signal });

  motion.setReduced(reduced.matches);
  motion.layout();
  motion.setVisible(!document.hidden);
  return {
    react: motion.react,
    setPaused(paused: boolean) {
      motion.setPaused(paused);
      if (paused) dropCapture();
    },
    destroy() {
      events.abort();
      dropCapture();
      motion.destroy();
    },
  };
}
