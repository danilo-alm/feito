"use client";
import { useAmbience, type Mascot } from "../client/ambience";
import { seasonalAccessory, type SeasonalAccessory } from "../client/seasonal";
import { useApp } from "./app";

/**
 * A cabeça de cada mascote, no quadro de 80 px, vista como um círculo: centro, raio e onde o enfeite assenta.
 * `tilt` gira o enfeite em volta do centro da cabeça (negativo puxa para a esquerda, longe do broto e dos topetes),
 * e `scale` ajusta o tamanho ao da cabeça.
 */
type Head = { cx: number; cy: number; r: number; tilt: number; scale: number };

type Point = [number, number];
type Segment = [Point, Point, Point, Point];

// Os enfeites são desenhados "planos": `x` corre ao longo da cabeça e `y` é a altura, para baixo, a partir da
// superfície (y = 0 é o contorno; negativo fica para fora). `bend` enrola esse desenho no círculo da cabeça, então a
// aba abraça a curva e o contorno da cabeça some por baixo dela, como num desenho à mão.
function bend(head: Head) {
  const turn = (head.tilt * Math.PI) / 180;
  return ([x, y]: Point): Point => {
    const angle = turn + (x * head.scale) / head.r;
    const radius = head.r - y * head.scale;
    return [head.cx + radius * Math.sin(angle), head.cy - radius * Math.cos(angle)];
  };
}

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Corta uma curva em partes iguais, para que cada uma continue curva depois de enrolada. */
function split([p0, p1, p2, p3]: Segment, parts: number): Segment[] {
  const pieces: Segment[] = [];
  let rest: Segment = [p0, p1, p2, p3];
  for (let index = parts; index > 1; index -= 1) {
    const t = 1 / index;
    const [a, b, c, d] = rest;
    const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t), mid = lerp(abc, bcd, t);
    pieces.push([a, ab, abc, mid]);
    rest = [mid, bcd, cd, d];
  }
  pieces.push(rest);
  return pieces;
}

const fmt = (value: number) => String(Math.round(value * 100) / 100);
const pt = ([x, y]: Point) => `${fmt(x)} ${fmt(y)}`;

/** Enrola um caminho plano feito só de M, L, C e Z absolutos. */
function bendPath(d: string, place: (point: Point) => Point) {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+/g) ?? [];
  let out = "";
  let start: Point = [0, 0];
  let current: Point = [0, 0];
  let index = 0;
  const take = (): Point => [Number(tokens[index++]), Number(tokens[index++])];
  const curve = (segment: Segment) => {
    for (const [, a, b, c] of split(segment, 4)) out += `C${pt(place(a))} ${pt(place(b))} ${pt(place(c))}`;
    current = segment[3];
  };
  while (index < tokens.length) {
    const command = tokens[index++];
    if (command === "M") { start = current = take(); out += `M${pt(place(current))}`; }
    else if (command === "L") { const end = take(); curve([current, lerp(current, end, 1 / 3), lerp(current, end, 2 / 3), end]); }
    else if (command === "C") curve([current, take(), take(), take()]);
    else if (command === "Z") {
      if (current[0] !== start[0] || current[1] !== start[1]) curve([current, lerp(current, start, 1 / 3), lerp(current, start, 2 / 3), start]);
      out += "Z";
    }
  }
  return out;
}

// Gorro de Natal: o cone cai para a esquerda, para o lado em que o gorro tomba, e a sombra fica à direita, como no
// resto dos desenhos. A aba vai de y = 2.5 (por dentro da cabeça) a y = -4.5, cobrindo o contorno.
const HAT_CONE = "M11.5 0 C11.2 -11 6 -21 -3.5 -21.6 C-10 -22 -15.6 -18.4 -18.4 -11.6 C-15.4 -13.6 -12.6 -13.8 -10.4 -12.2 C-11.4 -8.4 -11.8 -4.2 -11.5 0Z";
const HAT_SHADE = "M1.6 -21.2 C7.4 -19.4 10.9 -11.4 11.1 -1 L5.4 -1 C6.6 -8.6 5.6 -15.8 1.6 -21.2Z";
const HAT_FOLD = "M-10.4 -12.2 C-12.6 -13.8 -15.4 -13.6 -18.4 -11.6 C-16.6 -15.6 -13.6 -18 -10.2 -18.6 C-9.6 -16.6 -9.8 -14.2 -10.4 -12.2Z";
const HAT_GLOSS = "M-6.4 -4.6 C-6.6 -9.6 -5 -14.4 -1.6 -17.8";
const HAT_BRIM = "M-12.5 -4.5 L12.5 -4.5 C14.4 -4.5 16 -2.9 16 -1 C16 0.9 14.4 2.5 12.5 2.5 L-12.5 2.5 C-14.4 2.5 -16 0.9 -16 -1 C-16 -2.9 -14.4 -4.5 -12.5 -4.5Z";
const HAT_CONTACT = "M-11 2.5 L11 2.5 C7 4.6 -7 4.6 -11 2.5Z";

function santaHat(head: Head) {
  const place = bend(head);
  const path = (d: string, attrs: string) => `<path d="${bendPath(d, place)}" ${attrs}/>`;
  const dot = (x: number, y: number, r: number, attrs: string) => {
    const [cx, cy] = place([x, y]);
    return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r * head.scale)}" ${attrs}/>`;
  };
  return path(HAT_CONTACT, `fill="rgba(42,41,38,.16)"`)
    + path(HAT_CONE, `fill="#D9483F" stroke="#8E2620" stroke-width="1.6" stroke-linejoin="round"`)
    + path(HAT_SHADE, `fill="#B8362F"`)
    + path(HAT_FOLD, `fill="#A8302A"`)
    + path(HAT_GLOSS, `fill="none" stroke="#F08A80" stroke-width="1.6" stroke-linecap="round" opacity=".8"`)
    + `<g class="mc-acc-tip">${dot(-18.4, -11.6, 3.9, `fill="#FFFDF8" stroke="#A99D8C" stroke-width="1.5"`)}${dot(-19.4, -12.8, 1.2, `fill="#FFFFFF"`)}</g>`
    + path(HAT_BRIM, `fill="#FFFDF8" stroke="#A99D8C" stroke-width="1.5" stroke-linejoin="round"`)
    + [-8, -2.6, 2.8, 8.2].map((x, index) => dot(x, index % 2 ? -1.6 : -0.6, 1, `fill="#E4DACB"`)).join("");
}

const ACCESSORIES: Record<SeasonalAccessory, { draw: (head: Head) => string; heads: Record<Mascot, Head> }> = {
  "santa-hat": {
    draw: santaHat,
    heads: {
      broto: { cx: 40, cy: 48.5, r: 27, tilt: -36, scale: 0.88 },
      novelo: { cx: 40, cy: 49, r: 27, tilt: -6, scale: 0.86 },
      castanha: { cx: 40, cy: 42, r: 24, tilt: -30, scale: 0.88 },
      pipoca: { cx: 40, cy: 49, r: 26.5, tilt: -34, scale: 0.86 },
      picole: { cx: 40, cy: 48.5, r: 27, tilt: -34, scale: 0.88 },
      tux: { cx: 40, cy: 38, r: 21, tilt: -14, scale: 0.8 },
    },
  },
};

/**
 * O desenho do enfeite já enrolado na cabeça da espécie, em coordenadas do quadro: sem `transform`, porque o CSS dos
 * mascotes usa `transform-box: fill-box` e giraria o enfeite em volta da própria caixa. Fica fora do alvo do
 * ponteiro: o arrasto continua no mascote.
 */
export function accessoryArt(accessory: SeasonalAccessory, species: Mascot) {
  const { draw, heads } = ACCESSORIES[accessory];
  return `<g class="mc-accessory mc-acc-${accessory}" pointer-events="none">${draw(heads[species])}</g>`;
}

/**
 * Põe o enfeite como último filho do corpo (`.mc-body`), o grupo que fecha o desenho: assim ele acompanha o corpo
 * em todos os humores (andar, pulo, cochilo, queda, sacudida) e fica por cima da cabeça.
 */
export function dressRig(rig: string, art: string) {
  if (!art) return rig;
  const end = rig.lastIndexOf("</g>");
  return rig.slice(0, end) + art + rig.slice(end);
}

export function useMascotAccessory() {
  const { seasonalAccessories } = useAmbience();
  const { reference } = useApp();
  return seasonalAccessories ? seasonalAccessory(reference) : null;
}
