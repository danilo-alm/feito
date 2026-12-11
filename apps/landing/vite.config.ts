import { readFileSync } from "node:fs";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { appCss } from "./app-css.ts";

// A landing é estática: o Vite gera o JavaScript e o CSS, e scripts/prerender.mjs escreve o HTML de cada idioma.
// LANDING_BASE é o caminho onde o site fica publicado, por exemplo /feito/ num GitHub Pages sem domínio próprio.
const base = process.env.LANDING_BASE ?? "/";
const VIRTUAL = "virtual:feito-app.css";
const globals = new URL("../../packages/ui/src/globals.css", import.meta.url);

/** Os blocos do globals.css que a página usa (temas, mascote, papel de parede), lidos na hora. */
function feitoAppCss(): Plugin {
  return {
    name: "feito-app-css",
    resolveId: (id) => id === VIRTUAL ? `\0${VIRTUAL}` : undefined,
    load(id) {
      if (id !== `\0${VIRTUAL}`) return;
      this.addWatchFile(globals.pathname);
      return appCss(globals);
    },
  };
}

/** No desenvolvimento, as páginas saem do mesmo render da build, com a versão lida uma vez do GitHub. */
function devPages(): Plugin {
  let release: Promise<unknown> | undefined;
  return {
    name: "feito-landing-pages",
    apply: "serve",
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (request, response, next) => {
        const path = (request.url ?? "/").split("?")[0];
        try {
          const render = await server.ssrLoadModule("/src/render.tsx") as typeof import("./src/render");
          if (path === `${base}demo.html`) {
            const html = render.renderDemo(readFileSync(new URL("demo.html", import.meta.url), "utf8"));
            response.setHeader("Content-Type", "text/html").end(await server.transformIndexHtml(request.url!, html));
            return;
          }
          const og = /^\/og-(.+)\.html$/.exec(path.slice(base.length - 1));
          if (og && render.PAGE_LOCALES.includes(og[1] as never)) {
            const template = await server.transformIndexHtml(path, readFileSync(new URL("index.html", import.meta.url), "utf8"));
            response.setHeader("Content-Type", "text/html").end(render.renderOpenGraph(template, og[1] as never));
            return;
          }
          const locale = render.PAGE_LOCALES.find((page) => render.pagePath(base, page) === path);
          if (!locale) return next();
          release ??= render.fetchRelease();
          const template = await server.transformIndexHtml(path, readFileSync(new URL("index.html", import.meta.url), "utf8"));
          const html = render.renderLanding(template, {
            locale, base, site: "", demoSize: null, fonts: {}, release: await release as never,
          });
          response.setHeader("Content-Type", "text/html").end(html);
        } catch (error) {
          server.ssrFixStacktrace(error as Error);
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  base,
  plugins: [feitoAppCss(), devPages()],
  resolve: {
    dedupe: ["react", "react-dom", "@dnd-kit/core", "@js-temporal/polyfill", "zod"],
  },
  build: {
    manifest: true,
    rolldownOptions: {
      input: { index: "index.html", demo: "demo.html" },
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: "zod", test: /node_modules[\\/]zod[\\/]/, priority: 20 },
            { name: "temporal", test: /node_modules[\\/](?:@js-temporal[\\/]polyfill|jsbi)[\\/]/, priority: 20 },
          ],
        },
      },
      onLog(level, log, defaultHandler) {
        if (level === "warn" && log.code === "MODULE_LEVEL_DIRECTIVE" && log.message.includes('"use client"')) return;
        defaultHandler(level, log);
      },
    },
  },
  server: { host: "127.0.0.1", port: 1440, strictPort: true },
  preview: { host: "127.0.0.1", port: 1441, strictPort: true },
});
