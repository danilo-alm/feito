import en from "./copy/en.json";
import ptBR from "./copy/pt-BR.json";

export type Copy = typeof ptBR;

/**
 * Idiomas com texto da página. A raiz é em inglês, o idioma de reserva do app; os outros ficam em /<idioma>/.
 * Um idioma novo do app entra aqui com o seu arquivo em copy/ e as fotos em scripts/shots.mjs.
 */
export const PAGES = { en, "pt-BR": ptBR } satisfies Record<string, Copy>;
export type PageLocale = keyof typeof PAGES;
export const PAGE_LOCALES = Object.keys(PAGES) as PageLocale[];
export const LANGUAGE_NAMES: Record<PageLocale, string> = { en: "English", "pt-BR": "Português (Brasil)" };

export const pagePath = (base: string, locale: PageLocale) => locale === "en" ? base : `${base}${locale}/`;
/** Prefixo dos nomes das fotos de cada idioma. */
export const shotLocale = (locale: PageLocale) => locale === "en" ? "en" : "pt";
