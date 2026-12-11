import { readFileSync } from "node:fs";

/**
 * A parte do globals.css do app que a página usa: os temas Feito Claro e Escuro, as variáveis da raiz,
 * o mascote, o papel de parede, o picker e o indicador de carregamento. A landing não carrega o resto do CSS do app,
 * mas lê estes blocos do mesmo arquivo, então as cores e os desenhos não se separam do app. Entram também as regras
 * de base dos elementos (box-sizing, svg, botões, links) e a de movimento reduzido.
 */
export function appCss(file: URL) {
  return pick(readFileSync(file, "utf8").replace(/^@import[^;]+;\s*/gm, ""));
}

const THEMES = /data-theme="([^"]+)"/g;
/** As regras de base dos elementos, como no app; o corpo de texto e as barras de rolagem ficam com a página. */
const BASE = new Set(["*,*::before,*::after", "svg", "button", "a", "h1,h2,h3,p", "html,body", ":focus-visible,.focus"]);
const KEEP = /\.mascot|\.mc-|\.wallpaper|\.(?:spinner|select|popover|pop|menu|mi|dialog(?:-wrap|-h)?|icon-btn|scrim)(?![\w-])/;

function wanted(prelude: string) {
  if (prelude.startsWith("@property")) return true;
  if (prelude.startsWith("@keyframes")) return /^@keyframes\s+(mc-|spin\b)/.test(prelude);
  if (KEEP.test(prelude) || BASE.has(prelude)) return true;
  const themes = [...prelude.matchAll(THEMES)].map((match) => match[1]);
  // Blocos de variáveis: a raiz e os dois temas do Feito, sem os temas de outras paletas.
  const onlyRoot = prelude.split(",").every((part) => /^\s*(:root|html\.dark|html)?(\[[^\]]+\]|:not\([^)]*\))*\s*$/.test(part));
  return onlyRoot && (themes.length === 0 || themes.some((theme) => theme === "feito-light" || theme === "feito-dark"));
}

function pick(css: string): string {
  const out: string[] = [];
  let index = 0;
  while (index < css.length) {
    const open = css.indexOf("{", index);
    if (open < 0) break;
    let depth = 0;
    let close = open;
    for (; close < css.length; close++) {
      if (css[close] === "{") depth++;
      else if (css[close] === "}" && --depth === 0) break;
    }
    const prelude = css.slice(index, open).replace(/\/\*[\s\S]*?\*\//g, "").trim();
    const body = css.slice(open + 1, close);
    if (/^@(media|supports|starting-style)/.test(prelude)) {
      const inner = pick(body);
      if (inner) out.push(`${prelude}{${inner}}`);
    } else if (wanted(prelude)) {
      out.push(`${prelude}{${body}}`);
    }
    index = close + 1;
  }
  return out.join("\n");
}
