// Monta as páginas estáticas a partir dos modelos HTML que o Vite gera. Roda na build e no servidor de desenvolvimento.
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspaceSkeleton, RouteSkeleton } from "@feito/ui/screens/skeletons";
import { headHtml, type HeadOptions } from "./head";
import { OpenGraph } from "./og";
import { Page, type PageProps } from "./page";
import type { PageLocale } from "./locales";

export { PAGE_LOCALES, pagePath } from "./locales";
export { fetchRelease } from "./release";

export function renderLanding(template: string, options: PageProps & HeadOptions) {
  return template
    .replace(/<html lang="[^"]*"/, `<html lang="${options.locale}"`)
    .replace("<!--head-->", headHtml(options))
    .replace("<!--body-->", renderToStaticMarkup(<Page {...options} />));
}

/** O esqueleto de carregamento do app, já no HTML da demo: aparece assim que o quadro abre, antes do JavaScript. */
export function renderDemo(template: string) {
  return template.replace("<!--skeleton-->", renderToStaticMarkup(<WorkspaceSkeleton screen={<RouteSkeleton path="/today" />} />));
}

/** A página da imagem de Open Graph, só para a captura: o mesmo modelo, sem o script do <head>. */
export function renderOpenGraph(template: string, locale: PageLocale) {
  return template
    .replace(/<html lang="[^"]*"/, `<html lang="${locale}" data-theme="feito-light" data-face="cozy"`)
    .replace("<!--head-->", "")
    .replace("<!--body-->", renderToStaticMarkup(<OpenGraph locale={locale} />));
}
