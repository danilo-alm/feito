export type MascotMood = "idle" | "walk" | "look" | "party" | "sleep" | "poke" | "dizzy" | "held" | "fall" | "land" | "shake" | "yawn" | "bored";

export const MASCOT_SIZE = 64;
const TICK = 100;
const between = (min: number, max: number) => min + Math.random() * (max - min);
const ticks = (min: number, max: number) => Math.round(between(min, max) * 1000 / TICK);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Brincadeira: o arrasto começa depois de 6 px; quatro toques em 1,4 s deixam o mascote tonto.
const DRAG_START = 6;
const DIZZY_TAPS = 4;
const DIZZY_WINDOW = 1400;
const GRAVITY = 2600;
// Solto, sai na velocidade real do arrasto, só limitada a 4000 px/s para um salto do ponteiro não o teletransportar.
const MAX_THROW = 4000;
// A velocidade do arremesso vem do arrasto nos últimos 100 ms antes de soltar; parado mais que isso, ele só cai.
const THROW_WINDOW = 100;
const MAX_TILT = 28;
// Antes de dormir, boceja. Depois de 8 min sem ponteiro nem tecla no app, fica entediado, no máximo a cada 10 min.
const YAWN_MS = 1600;
const BORED_AFTER = 8 * 60_000;
const BORED_EVERY = 10 * 60_000;
const BORED_MS = 3200;
// Parado, vira para o cursor do mouse quando ele passa a menos de 180 px.
const WATCH_RADIUS = 180;

type Facing = "left" | "right";
/** `y` é a altura acima da borda de baixo. `play` segura um humor até `until` e depois passa para `next`. */
type Walk = {
  x: number; y: number; vx: number; vy: number; tilt: number;
  target: number; speed: number; mood: MascotMood; facing: Facing; wait: number;
  until: number; next?: { mood: MascotMood; ms: number };
};
type TrailPoint = { at: number; x: number; y: number };
type Grab = { id: number; startX: number; startY: number; offsetX: number; offsetY: number; dragging: boolean; trail: TrailPoint[] };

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

/** Passeio, reações e física compartilhados pelo app e pela landing estática. */
export function mountMascotMotion({ area, pos, button, ceiling, size, walkSpeedMultiplier = 1, showPose, isNight, onPoke }: MascotMotionOptions) {
  const state: Walk = { x: 24, y: 0, vx: 0, vy: 0, tilt: 0, target: 24, speed: 0, mood: "idle", facing: "right", wait: ticks(2, 5), until: 0 };
  let grab: Grab | null = null;
  let taps: number[] = [];
  let paused = false;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const width = () => Math.max(0, area.clientWidth - size);
  const height = () => Math.max(0, area.getBoundingClientRect().bottom - (ceiling?.getBoundingClientRect().top ?? 0) - size);
  const faceCenter = (state: Walk) => { state.facing = state.x < width() / 2 ? "right" : "left"; };
  const publish = () => {
    const { x, y, tilt, mood, facing } = state;
    pos.style.setProperty("--mascot-x", `${x}px`);
    pos.style.setProperty("--mascot-y", `${y}px`);
    pos.style.setProperty("--mascot-tilt", `${tilt}deg`);
    area.classList.toggle("is-free", mood === "held" || mood === "fall");
    area.classList.toggle("is-held", mood === "held");
    showPose(mood, facing);
  };

  // Queda livre até a borda de baixo, com o arremesso quicando nas paredes e no alto da área.
  let frame = 0;
  let last = 0;
  let previousX = state.x;
  const physics = (now: number) => {
    frame = 0;
    if (state.mood !== "held" && state.mood !== "fall") return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    const maxX = width();
    if (state.mood === "held") {
      // A velocidade vem do próprio arrasto; parado, o balanço volta ao centro.
      state.vx = state.vx * 0.7 + ((state.x - previousX) / Math.max(dt, 0.001)) * 0.3;
      previousX = state.x;
    } else {
      state.vy -= GRAVITY * dt;
      state.x += state.vx * dt;
      state.y += state.vy * dt;
      if (state.x < 0 || state.x > maxX) {
        state.x = clamp(state.x, 0, maxX);
        state.vx = -state.vx * 0.5;
      }
      const maxY = height();
      if (state.y > maxY) {
        state.y = maxY;
        state.vy = -state.vy * 0.5;
      }
      if (state.y <= 0) {
        state.y = 0;
        state.vx = 0;
        state.vy = 0;
        state.tilt = 0;
        state.mood = "land";
        state.until = performance.now() + 450;
        state.next = { mood: "shake", ms: 520 };
        return publish();
      }
    }
    // Pendurado pela cabeça, o corpo fica para trás do movimento. Com movimento reduzido, não balança.
    const swing = reduced.matches ? 0 : clamp(state.vx * 0.035, -MAX_TILT, MAX_TILT);
    state.tilt += (swing - state.tilt) * Math.min(1, dt * 12);
    publish();
    frame = requestAnimationFrame(physics);
  };
  const startPhysics = () => {
    if (reduced.matches && state.mood === "held") return;
    if (reduced.matches && state.mood === "fall") {
      // Sem animação: volta direto para a borda de baixo.
      Object.assign(state, { y: 0, vx: 0, vy: 0, tilt: 0, mood: "idle", until: 0, next: undefined, wait: ticks(2, 4) });
      return publish();
    }
    last = 0;
    previousX = state.x;
    if (!frame) frame = requestAnimationFrame(physics);
  };

  // Uso do app e cursor: só guardam o último valor; o relógio de 100 ms decide o que fazer com eles.
  let lastActivity = performance.now();
  let lastBored = -Infinity;
  let pointer: { x: number; y: number } | null = null;
  const onActivity = () => { lastActivity = performance.now(); };
  const watchPointer = (event: PointerEvent) => {
    if (event.pointerType === "mouse") pointer = { x: event.clientX, y: event.clientY };
  };
  window.addEventListener("pointerdown", onActivity, { passive: true });
  window.addEventListener("keydown", onActivity, { passive: true });
  window.addEventListener("pointermove", watchPointer, { passive: true });
  /** Lado do cursor quando ele está perto do mascote, ou nada. */
  const cursorSide = (state: Walk): Facing | null => {
    if (!pointer) return null;
    const rect = area.getBoundingClientRect();
    const x = rect.left + state.x + size / 2;
    const y = rect.bottom - state.y - size / 2;
    if (Math.hypot(pointer.x - x, pointer.y - y) > WATCH_RADIUS) return null;
    return pointer.x < x ? "left" : "right";
  };
  /** Boceja e depois dorme por `ms`; com movimento reduzido, dorme direto. */
  const fallAsleep = (state: Walk, ms: number) => {
    if (reduced.matches) {
      state.mood = "sleep";
      state.wait = Math.round(ms / TICK);
      return;
    }
    state.mood = "yawn";
    state.until = performance.now() + YAWN_MS;
    state.next = { mood: "sleep", ms };
  };

  const step = () => {
    if (state.mood === "held" || state.mood === "fall") return;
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
      faceCenter(state);
      state.wait = ticks(1, 3);
      return publish();
    }
    if (isNight?.()) {
      if (state.mood !== "sleep") fallAsleep(state, 60_000);
      return publish();
    }
    const side = state.mood === "walk" || state.mood === "sleep" ? null : cursorSide(state);
    if (reduced.matches) {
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
        if (state.mood === "look") faceCenter(state);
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
        faceCenter(state);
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
  state.x = Math.min(state.x, width());
  publish();
  // Com a janela oculta ou minimizada, o mascote para por completo: sem timer e sem física.
  let timer = document.hidden ? 0 : window.setInterval(step, TICK);
  const onVisibility = () => {
    window.clearInterval(timer);
    timer = 0;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!paused) timer = window.setInterval(step, TICK);
    // Voltar à janela não conta como tempo parado.
    lastActivity = performance.now();
    if (state.mood === "fall" || state.mood === "held") startPhysics();
  };
  document.addEventListener("visibilitychange", onVisibility);

  const place = (event: PointerEvent, current: Grab) => {
    const rect = area.getBoundingClientRect();
    state.x = clamp(event.clientX - rect.left - current.offsetX, 0, width());
    state.y = clamp(rect.bottom - (event.clientY - current.offsetY + size), 0, height());
    if (reduced.matches) publish();
    const at = performance.now();
    current.trail = [...current.trail.filter((point) => at - point.at <= THROW_WINDOW), { at, x: state.x, y: state.y }];
  };

  const startDrag = (current: Grab) => {
    current.dragging = true;
    Object.assign(state, { mood: "held", vx: 0, vy: 0, until: 0, next: undefined });
    startPhysics();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (paused || event.button !== 0 || grab) return;
    // Sem seleção de texto nem foco no botão enquanto o mascote é arrastado.
    event.preventDefault();
    const box = button.getBoundingClientRect();
    const current: Grab = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      offsetX: event.clientX - box.left, offsetY: event.clientY - box.top, dragging: false, trail: [],
    };
    grab = current;
    button.setPointerCapture(event.pointerId);
    // Pego no ar, volta a ficar pendurado na hora.
    if (state.mood === "fall") {
      state.tilt = 0;
      startDrag(current);
      place(event, current);
    }
  };

  const onDragMove = (event: PointerEvent) => {
    const current = grab;
    if (!current || current.id !== event.pointerId) return;
    if (!current.dragging) {
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_START) return;
      startDrag(current);
    }
    place(event, current);
  };

  const release = (event: PointerEvent, canceled: boolean) => {
    const current = grab;
    if (!current || current.id !== event.pointerId) return;
    grab = null;
    if (current.dragging) {
      const speed = canceled ? { vx: 0, vy: 0 } : throwSpeed(current.trail, performance.now());
      state.mood = "fall";
      Object.assign(state, releaseSpeed(speed));
      startPhysics();
      return;
    }
    if (canceled) return;
    poke();
  };

  const poke = () => {
    if (paused || grab || state.mood === "held" || state.mood === "fall") return;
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

  const events = new AbortController();
  const { signal } = events;
  reduced.addEventListener("change", () => {
    if (paused) return;
    if (state.mood !== "held" && state.mood !== "fall") {
      step();
    } else if (reduced.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      state.tilt = 0;
      startPhysics();
      publish();
    } else {
      startPhysics();
    }
  }, { signal });
  button.addEventListener("pointerdown", onPointerDown, { signal });
  button.addEventListener("pointermove", onDragMove, { signal });
  button.addEventListener("pointerup", (event) => release(event, false), { signal });
  button.addEventListener("pointercancel", (event) => release(event, true), { signal });
  button.addEventListener("lostpointercapture", (event) => release(event, true), { signal });
  button.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
  button.addEventListener("click", (event) => { if (event.detail === 0) poke(); }, { signal });

  return {
    react(kind: "create" | "complete") {
      if (paused || state.mood === "held" || state.mood === "fall") return;
      state.mood = kind === "complete" ? "party" : "look";
      faceCenter(state);
      state.until = performance.now() + (kind === "complete" ? 1900 : 1600);
      state.next = undefined;
      publish();
    },
    setPaused(next: boolean) {
      if (next === paused) return;
      paused = next;
      if (paused) {
        const id = grab?.id;
        grab = null;
        if (id !== undefined && button.hasPointerCapture(id)) button.releasePointerCapture(id);
        cancelAnimationFrame(frame);
        frame = 0;
        Object.assign(state, { y: 0, vx: 0, vy: 0, tilt: 0, mood: "idle", until: 0, next: undefined, wait: ticks(2, 5) });
      }
      if (area.clientWidth) state.x = Math.min(state.x, width());
      publish();
      onVisibility();
    },
    destroy() {
      events.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("pointermove", watchPointer);
      window.clearInterval(timer);
      cancelAnimationFrame(frame);
    },
  };
}
