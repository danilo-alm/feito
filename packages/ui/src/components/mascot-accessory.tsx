"use client";
import { useAmbience, type Mascot } from "../client/ambience";
import { seasonalAccessory, type SeasonalAccessory } from "../client/seasonal";
import { useApp } from "./app";

/** Onde o enfeite assenta na cabeça de cada mascote, no quadro de 80 px: o meio da base, a inclinação e o tamanho. */
type Anchor = { x: number; y: number; rotate: number; scale: number };

// Gorro de Natal desenhado com a base no ponto (0, 0) e a ponta caída para a direita. A ponta fica num grupo próprio
// para balançar enquanto o mascote anda ou está pendurado.
const SANTA_HAT = "<path d=\"M-11.5 -4 C-11 -14 -5 -22.5 4 -23 C10 -23.3 15.5 -20 18.5 -13.5 C15.6 -15.6 12.5 -16 10.6 -14.2 C11.6 -10.5 11.8 -7 11.5 -4Z\" fill=\"#D9483F\" stroke=\"#8E2620\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M4.5 -21.8 C9.5 -21.6 13.6 -19 16.4 -15.4 C14 -16.2 11.8 -16 10.6 -14.2 C11.3 -11.6 11.6 -8.6 11.5 -5.6 C9 -5.3 6.8 -5.2 5 -5.3 C7.2 -10.8 7.4 -16.6 4.5 -21.8Z\" fill=\"#B8362F\"/><path d=\"M-6.5 -16 C-4.5 -19 -1.5 -20.6 1.5 -21\" fill=\"none\" stroke=\"#F08A80\" stroke-width=\"1.6\" stroke-linecap=\"round\" opacity=\".8\"/><g class=\"mc-acc-tip\"><circle cx=\"18.6\" cy=\"-12.6\" r=\"3.9\" fill=\"#FFFDF8\" stroke=\"#A99D8C\" stroke-width=\"1.5\"/><circle cx=\"17.4\" cy=\"-13.9\" r=\"1.2\" fill=\"#FFFFFF\"/></g><path d=\"M-13.8 -1.2 C-14.6 -4.2 -13.2 -6.8 -10.4 -7 C-3.4 -7.8 3.4 -7.8 10.4 -7 C13.2 -6.8 14.6 -4.2 13.8 -1.2 C13.2 1 11.6 1.4 10 1.2 C3.4 0.4 -3.4 0.4 -10 1.2 C-11.6 1.4 -13.2 1 -13.8 -1.2Z\" fill=\"#FFFDF8\" stroke=\"#A99D8C\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/><path d=\"M-8 -3.4 h.1 M-2.5 -4 h.1 M3 -3.8 h.1 M8.4 -3.2 h.1\" stroke=\"#E4DACB\" stroke-width=\"2\" stroke-linecap=\"round\"/>";

const ACCESSORIES: Record<SeasonalAccessory, { art: string; anchors: Record<Mascot, Anchor> }> = {
  "santa-hat": {
    art: SANTA_HAT,
    anchors: {
      broto: { x: 32, y: 26, rotate: -22, scale: 0.92 },
      novelo: { x: 40, y: 25.5, rotate: -6, scale: 0.78 },
      castanha: { x: 33, y: 20, rotate: -18, scale: 0.92 },
      pipoca: { x: 31.5, y: 27, rotate: -22, scale: 0.9 },
      picole: { x: 31.5, y: 26, rotate: -22, scale: 0.9 },
      tux: { x: 35, y: 22, rotate: -16, scale: 0.88 },
    },
  },
};

/** O desenho do enfeite já posicionado na cabeça da espécie. Fica fora do alvo do ponteiro: o arrasto continua no mascote. */
export function accessoryArt(accessory: SeasonalAccessory, species: Mascot) {
  const { art, anchors } = ACCESSORIES[accessory];
  const { x, y, rotate, scale } = anchors[species];
  return `<g class="mc-accessory mc-acc-${accessory}" pointer-events="none" transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">${art}</g>`;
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
