// As fotos do app na página: cada tela em 2 idiomas × claro e escuro × aconchegante e clássica.
// scripts/shots.mjs captura no app de verdade; page.tsx declara as mesmas medidas para a página não pular ao carregar.

export const SHOT_VIEWPORT = { width: 1280, height: 800 } as const;
export const SHOT_SCALE = 2;

/** Recortes em pixels da captura original de 2560 × 1600. */
export const CROPS = {
  detail: { left: 400, top: 0, width: 1760, height: 1600 },
  focus: { left: 720, top: 120, width: 1640, height: 1480 },
  completed: { left: 560, top: 120, width: 1960, height: 1480 },
} as const;

export const SHOT_FULL_WIDTH = {
  screen: SHOT_VIEWPORT.width * SHOT_SCALE,
  detail: CROPS.detail.width,
  focus: CROPS.focus.width,
  completed: CROPS.completed.width,
} as const;

export const MOBILE_SHOT_MEDIA = "(max-width: 760px)";
// A imagem ocupa o conteúdo de .lp-wrap, com 40 px de margem interna de cada lado no desktop.
export const WIDE_SHOT_SIZES = "min(calc(100vw - 80px), 1180px)";

export const SHOT_SIZE = {
  screen: { width: 1600, height: 1000 },
  mobile: { width: 780, height: 1688 },
  detail: { width: 1400, height: 1273 },
  focus: { width: 1400, height: 1263 },
  completed: { width: 1400, height: 1057 },
} as const;
