import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { headHtml } from "./head";

it("pré-carrega a foto principal com as mesmas variantes usadas na página", () => {
  const html = headHtml({ locale: "pt-BR", base: "/feito/", site: "https://example.test", fonts: {} });
  const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1];
  const preloads: Partial<HTMLLinkElement>[] = [];
  const document = {
    documentElement: { dataset: { theme: "", face: "" } },
    head: { appendChild: (link: HTMLLinkElement) => preloads.push(link) },
    createElement: () => ({}),
  };
  const window = {} as { feitoShots: (root: { querySelectorAll: () => object[] }) => void };
  runInNewContext(script!, {
    document, window, navigator: {},
    localStorage: { getItem: (key: string) => key === "feito-face" ? "classic" : "dark" },
  });
  const images = ["mobile", "today", "detail", "cozy-light-today"].map((view) => ({
    getAttribute: () => view,
    srcset: "",
  }));
  window.feitoShots({ querySelectorAll: () => images });

  expect(images.map(({ srcset }) => srcset)).toEqual([
    "/feito/shots/pt-classic-dark-mobile.webp",
    "/feito/shots/pt-classic-dark-today.webp 1600w, /feito/shots/pt-classic-dark-today-full.webp 2560w",
    "/feito/shots/pt-classic-dark-detail.webp 1400w, /feito/shots/pt-classic-dark-detail-full.webp 1760w",
    "/feito/shots/pt-cozy-light-today.webp 1600w, /feito/shots/pt-cozy-light-today-full.webp 2560w",
  ]);
  expect(preloads).toMatchObject([
    { as: "image", media: "not all and (max-width: 760px)", imageSrcset: images[1].srcset, imageSizes: "min(calc(100vw - 80px), 1100px)" },
    { as: "image", media: "(max-width: 760px)", href: images[0].srcset },
  ]);

  document.documentElement.dataset.theme = "feito-light";
  window.feitoShots({ querySelectorAll: () => images });
  expect(images[1].srcset).toContain("pt-classic-light-today-full.webp");
  expect(images[3].srcset).toContain("pt-cozy-light-today-full.webp");
});

it("inclui o Umami do próprio domínio só quando há um site configurado", () => {
  const options = { locale: "en" as const, base: "/", site: "https://getfeito.app", fonts: {} };
  expect(headHtml(options)).not.toContain("u/script.js");
  expect(headHtml({ ...options, umami: "site-id" })).toContain(
    '<script defer src="/u/script.js" data-website-id="site-id" data-domains="getfeito.app" data-exclude-hash="true"></script>',
  );
});
