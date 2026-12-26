import type { Mascot } from "./ambience";
import type { MascotMood } from "./mascot-motion";

type Shape = { x?: number; y?: number; turn?: number; sx?: number; sy?: number; opacity?: number };
type Frame = readonly [at: number, shape?: Shape];
type Motion = { frames: readonly Frame[]; duration?: number; repeats?: number; delay?: number; linear?: boolean; hold?: boolean };
const loop = Infinity;

// The same viewBox poses and keyframe timings as the desktop .mascot rules.
const step: readonly Frame[] = [[0], [.25, { y: -3.5, turn: -14 }], [.5], [1]];
const waddle: readonly Frame[] = [
  [0, { sx: 1.025, sy: .975 }], [.25, { sx: .99, sy: 1.015, y: -1, turn: -2.5 }],
  [.5, { sx: 1.025, sy: .975 }], [.75, { sx: .99, sy: 1.015, y: -1, turn: 2.5 }], [1, { sx: 1.025, sy: .975 }],
];
const perk: readonly Frame[] = [[0], [.25, { turn: -16, sx: 1.15, sy: 1.15 }], [.55, { turn: 9, sx: 1.05, sy: 1.05 }], [.8, { turn: -4 }], [1]];
const hop: readonly Frame[] = [
  [0], [.14, { sx: 1.12, sy: .84 }], [.34, { y: -24, sx: .92, sy: 1.1 }], [.52, { y: -27 }],
  [.74, { sx: 1.1, sy: .88 }], [.88, { sx: .97, sy: 1.04 }], [1],
];
const pop: readonly Frame[] = [
  [0, { sx: 0, sy: 0, opacity: 0 }], [.2, { sx: 0, sy: 0, opacity: 0 }], [.4, { sx: 1.25, sy: 1.25 }],
  [1, { sx: .9, sy: .9, y: -7, opacity: 0 }],
];
const dream: readonly Frame[] = [[0, { y: 5, sx: .7, sy: .7, opacity: 0 }], [.3], [1, { x: 5, y: -8, sx: 1.1, sy: 1.1, opacity: 0 }]];
const yawning = (start: Shape, open: Shape, end = start): readonly Frame[] =>
  [[0, start], [.35, open], [.65, open], [1, end]];
const sway = (turn: number): readonly Frame[] => [[0, { turn: -turn }], [.5, { turn }], [1, { turn: -turn }]];
const travel = (duration: number, frames: readonly Frame[], repeats = 1, delay = 0): Motion =>
  ({ duration, frames, repeats, delay });
const still = (shape: Shape): Motion => ({ frames: [[0, shape]] });
const arms = (turn: number) => ({ "mc-armL": still({ turn }), "mc-armR": still({ turn: -turn }) });

const MOUTH = travel(1600, yawning({}, { sx: 1.7, sy: 2 }, { sx: .6, sy: .6 }));
const MOODS: Partial<Record<MascotMood, Record<string, Motion>>> = {
  walk: {
    "mc-legL": travel(460, step, loop), "mc-legR": travel(460, step, loop, -230),
    "mc-body": travel(460, waddle, loop), "mc-sprout": travel(920, sway(7), loop), "mc-tail": travel(920, sway(9), loop),
  },
  look: {
    "mc-face": still({ x: 3, y: -3 }), "mc-eyes": still({ sx: 1.14, sy: 1.14 }), "mc-body": still({ turn: -4 }),
    "mc-sprout": travel(700, perk), "mc-ears": travel(700, perk), "mc-tail": still({ turn: -14 }),
  },
  party: {
    ...arms(115), "mc-body": travel(950, hop, 2), "mc-sprout": travel(320, sway(7), 6),
    "mc-tail": still({ turn: -28 }), "mc-confetti-piece": travel(950, pop, 2),
  },
  sleep: {
    "mc-body": travel(3400, [[0, { sx: 1.07, sy: .9 }], [.5, { sx: 1.09, sy: .93 }], [1, { sx: 1.07, sy: .9 }]], loop),
    "mc-sprout": still({ turn: 30 }), "mc-ears": still({ sy: .82 }),
    "mc-z1": travel(2700, dream, loop), "mc-z2": travel(2700, dream, loop, 900), "mc-z3": travel(2700, dream, loop, 1800),
  },
  poke: {
    ...arms(40),
    "mc-body": travel(500, [[0], [.3, { sx: 1.16, sy: .82 }], [.6, { sx: .94, sy: 1.08 }], [1]]),
    "mc-sprout": travel(600, perk), "mc-ears": travel(600, perk), "mc-hearts-piece": { ...travel(900, pop), hold: true },
  },
  dizzy: {
    "mc-body": travel(700, sway(6), loop),
    "mc-orbit": { ...travel(1100, [[0], [1, { turn: 360 }]], loop), linear: true },
    "mc-sprout": still({ turn: -24 }), "mc-ears": still({ turn: -10 }),
  },
  held: {
    ...arms(150), "mc-legL": travel(680, sway(16), loop), "mc-legR": travel(680, sway(16), loop, -340),
    "mc-eyes": still({ sx: 1.18, sy: 1.18 }), "mc-sprout": travel(400, sway(7), loop), "mc-tail": still({ turn: 30 }),
  },
  fall: {
    ...arms(165), "mc-body": still({ sx: .94, sy: 1.07 }), "mc-eyes": still({ sx: 1.25, sy: 1.25 }),
    "mc-sprout": still({ turn: 12, sx: 1.08, sy: 1.08 }), "mc-ears": still({ sy: 1.12 }), "mc-tail": still({ turn: -30 }),
  },
  // De pano aberto: o tranco da abertura e a descida segurando as cordas, como as regras .mc-tug e .mc-glide.
  tug: {
    ...arms(105), "mc-body": travel(420, [[0], [.35, { sx: .9, sy: 1.14, y: -3 }], [.7, { sx: 1.04, sy: .97 }], [1]]),
    "mc-eyes": still({ sx: 1.25, sy: 1.25 }), "mc-sprout": travel(500, perk), "mc-ears": travel(500, perk),
  },
  glide: {
    ...arms(105), "mc-legL": travel(1900, sway(10), loop), "mc-legR": travel(1900, sway(10), loop, -950),
    "mc-sprout": travel(1900, sway(7), loop), "mc-tail": travel(1900, sway(9), loop),
  },
  land: {
    "mc-body": travel(450, [[0, { sx: 1.28, sy: .68 }], [.45, { sx: .92, sy: 1.1 }], [.75, { sx: 1.04, sy: .97 }], [1]]),
    "mc-sprout": travel(500, perk), "mc-ears": travel(500, perk),
  },
  shake: {
    "mc-body": travel(500, [[0], [.2, { turn: -9 }], [.4, { turn: 8 }], [.6, { turn: -6 }], [.8, { turn: 4 }], [1]]),
    "mc-sprout": travel(160, sway(7), 3),
  },
  yawn: {
    ...arms(150),
    "mc-body": { ...travel(1600, yawning({}, { sx: .95, sy: 1.1 }, { sx: 1.04, sy: .95 })), hold: true },
    "mc-sprout": travel(800, perk, 1, 200), "mc-ears": travel(800, perk, 1, 200),
    "mc-mo-o": { ...MOUTH, hold: true },
    "mc-beak-up": { ...travel(1600, yawning({}, { y: -.8 })), hold: true },
  },
  bored: {
    "mc-body": travel(3200, [[0], [.25, { sx: .98, sy: 1.04 }], [.45, { sx: 1.04, sy: .93 }], [.8, { sx: 1.04, sy: .93 }], [1]]),
    "mc-eyes": still({ sy: .55 }), "mc-sprout": still({ turn: 34 }), "mc-ears": still({ sy: .86 }), "mc-tail": still({ turn: 18 }),
    "mc-legR": travel(550, [[0], [.5, { turn: -12, y: -1 }], [1]], 4, 900),
  },
};

const BLINK = travel(5200, [[0], [.93], [.95, { sy: .12 }], [.97], [1]], loop);

export function mascotMotions(species: Mascot, mood: MascotMood, keepCheering = false): Record<string, Motion> {
  const motions: Record<string, Motion> = { "mc-blink": BLINK, ...MOODS[mood] };
  if (mood === "look" && species === "tux") {
    delete motions["mc-face"];
    delete motions["mc-eyes"];
    motions["mc-gaze"] = still({ x: 2, y: -1.5 });
  }
  // The end of the first launch goes on celebrating, as the `.onb-pet` rule on the web.
  if (keepCheering && mood === "party") {
    for (const part of ["mc-body", "mc-sprout", "mc-confetti-piece"]) motions[part] = { ...motions[part]!, repeats: loop };
  }
  if (mood === "yawn") {
    const drop = species === "picole" ? 1.4 : species === "pipoca" ? 2 : 3;
    const gape = species === "picole" ? 1.6 : species === "pipoca" ? 1 : 1.7;
    motions["mc-beak-low"] = { ...travel(1600, yawning({ y: -3 }, { y: drop })), hold: true };
    motions["mc-beak-gape"] = { ...travel(1600, yawning({ sy: .1 }, { sy: gape })), hold: true };
  }
  return motions;
}

function mix(a: number, b: number, time: number) {
  "worklet";
  return Math.round((a + (b - a) * time) * 1000) / 1000;
}

/** How far a part has moved from where the drawing puts it, in viewBox units and degrees. */
export type MascotPose = { x: number; y: number; turn: number; sx: number; sy: number; opacity: number };

/**
 * The pose of a part `elapsed` ms into its mood (`null` for a still figure). A worklet, so the phone can run it on the
 * UI thread each frame without rendering React.
 */
export function mascotPose(motion: Motion, elapsed: number | null, delay = 0): MascotPose {
  "worklet";
  const rest = { x: 0, y: 0, turn: 0, sx: 1, sy: 1, opacity: 1 };
  const { frames, duration, repeats = 1, hold, linear } = motion;
  let start: Frame = frames[0]!;
  let end = start;
  let time = 0;
  if (duration) {
    if (elapsed === null) return rest;
    const active = elapsed - (motion.delay ?? 0) - delay;
    if (active < 0 && !hold) return frames[0]?.[1]?.opacity === 0 ? { ...rest, opacity: 0 } : rest;
    if (active >= duration * repeats && !hold) return rest;
    const phase = active >= duration * repeats ? 1 : Math.max(0, active) % duration / duration;
    let next = 0;
    while (next < frames.length - 1 && frames[next]![0] < phase) next += 1;
    start = frames[Math.max(0, next - 1)]!;
    end = frames[next]!;
    const fraction = end[0] === start[0] ? 0 : (phase - start[0]) / (end[0] - start[0]);
    time = linear ? fraction : (1 - Math.cos(Math.PI * fraction)) / 2;
  }
  const a = start[1];
  const b = end[1];
  return {
    x: mix(a?.x ?? 0, b?.x ?? 0, time),
    y: mix(a?.y ?? 0, b?.y ?? 0, time),
    turn: mix(a?.turn ?? 0, b?.turn ?? 0, time),
    sx: mix(a?.sx ?? 1, b?.sx ?? 1, time),
    sy: mix(a?.sy ?? 1, b?.sy ?? 1, time),
    opacity: mix(a?.opacity ?? 1, b?.opacity ?? 1, time),
  };
}

/**
 * The pose as an SVG matrix `[a, b, c, d, e, f]` turning and scaling around `origin`, as the CSS transform-origin on
 * the web: translate(x + left, y + top) rotate(turn) scale(sx, sy) translate(-left, -top).
 */
export function mascotMatrix(pose: MascotPose, origin: readonly [number, number]): [number, number, number, number, number, number] {
  "worklet";
  const [left, top] = origin;
  const angle = (pose.turn * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const a = cos * pose.sx;
  const b = sin * pose.sx;
  const c = -sin * pose.sy;
  const d = cos * pose.sy;
  return [a, b, c, d, pose.x + left - a * left - c * top, pose.y + top - b * left - d * top];
}
