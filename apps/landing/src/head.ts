// O <head> de cada página: metadados e o script curto que roda antes da primeira pintura.
import { PAGE_LOCALES, PAGES, pagePath, shotLocale, type PageLocale } from "./locales";
import { MOBILE_SHOT_MEDIA, SHOT_FULL_WIDTH, SHOT_SIZE, WIDE_SHOT_SIZES } from "./shots";

export type HeadOptions = {
  locale: PageLocale;
  base: string;
  /** Endereço público do site, sem barra no fim, para os links canônicos e a imagem do Open Graph. */
  site: string;
  /** Fontes latinas dos títulos, pré-carregadas conforme o estilo: a aconchegante usa Literata, a clássica Inter Tight. */
  fonts: { body?: string; cozy?: string; classic?: string };
  /** ID do site no Umami do servidor. Sem ele (desenvolvimento e testes), a página sai sem o script de contagem. */
  umami?: string;
};

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Sem escolha salva, o tema segue `prefers-color-scheme` e cai no claro; o estilo começa aconchegante.
 * Na raiz (inglês), quem nunca escolheu um idioma vai para a página no primeiro idioma do navegador que a landing tem.
 * O sistema detectado vai em `data-dl`; o Chromium ainda informa o chip do Mac e do Linux (os outros navegadores não).
 */
function bootScript({ locale, base, fonts }: HeadOptions) {
  const pages = Object.fromEntries(PAGE_LOCALES.map((page) => [page, pagePath(base, page)]));
  const config = {
    locale, pages, shots: `${base}shots/${shotLocale(locale)}-`, fonts,
    shotSizes: SHOT_SIZE, fullWidths: SHOT_FULL_WIDTH, mobileMedia: MOBILE_SHOT_MEDIA, wideSizes: WIDE_SHOT_SIZES,
  };
  return `(function(c){var d=document.documentElement,n=navigator;function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
var chosen=get("feito-locale");if(c.locale==="en"){var want=chosen;if(!want){var tags=n.languages||[n.language];for(var i=0;i<tags.length;i++){var l=String(tags[i]).toLowerCase().split("-")[0];if(l==="pt"){want="pt-BR";break}if(l==="en")break}}if(want&&want!==c.locale&&c.pages[want]){location.replace(c.pages[want]+location.hash);return}}
var t=get("feito-theme"),dark=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;d.dataset.theme=dark?"feito-dark":"feito-light";
var face=get("feito-face")==="classic"?"classic":"cozy";d.dataset.face=face;
var ua=n.userAgent,p=(n.userAgentData&&n.userAgentData.platform)||n.platform||"",dl="none";
if(/iPhone|iPad|iPod|Android/i.test(ua)||(/Mac/.test(p)&&n.maxTouchPoints>1))dl="none";else if(/Mac/i.test(p))dl="mac";else if(/Win/i.test(p))dl="win";else if(/Linux|X11|CrOS/i.test(p+" "+ua))dl=/aarch64|arm64|armv8/i.test(ua+" "+p)?"linux-arm":"linux-x64";
d.dataset.dl=dl;if(n.userAgentData&&(dl==="mac"||dl==="linux-x64")){n.userAgentData.getHighEntropyValues(["architecture"]).then(function(v){var arm=v.architecture==="arm";if(dl==="mac"&&v.architecture)d.dataset.dl=arm?"mac-arm":"mac-intel";else if(arm)d.dataset.dl="linux-arm"}).catch(function(){})}
function link(href,as,media,type,srcset){if(!href&&!srcset)return;var e=document.createElement("link");e.rel="preload";e.as=as;if(href)e.href=href;if(media)e.media=media;if(type){e.type=type;e.crossOrigin=""}if(as==="image")e.fetchPriority="high";if(srcset){e.imageSrcset=srcset;e.imageSizes=c.wideSizes}document.head.appendChild(e)}
link(c.fonts.body,"font",0,"font/woff2");link(face==="classic"?c.fonts.classic:c.fonts.cozy,"font",0,"font/woff2");
function shotSet(name){
  var view=name.slice(name.lastIndexOf("-")+1),path=c.shots+name;
  if(view==="mobile")return path+".webp";
  var size=c.shotSizes[view]||c.shotSizes.screen,full=c.fullWidths[view]||c.fullWidths.screen;
  return path+".webp "+size.width+"w, "+path+"-full.webp "+full+"w";
}
function shotLook(){return d.dataset.face+"-"+(d.dataset.theme==="feito-dark"?"dark":"light")}
window.feitoShots=function(root){
  var look=shotLook(),all=root.querySelectorAll("[data-shot]");
  for(var i=0;i<all.length;i++){
    var e=all[i],view=e.getAttribute("data-shot"),srcset=shotSet(view.indexOf("-")>0?view:look+"-"+view);
    if(e.srcset!==srcset)e.srcset=srcset;
  }
};
var look=shotLook();link(null,"image","not all and "+c.mobileMedia,0,shotSet(look+"-today"));link(shotSet(look+"-mobile"),"image",c.mobileMedia);
})(${JSON.stringify(config)});`;
}

export function headHtml(options: HeadOptions) {
  const { locale, base, site } = options;
  const t = PAGES[locale];
  const url = (path: string) => site + path;
  const og = url(`${base}og-${locale}.png`);
  return [
    `<title>${escape(t.meta.title)}</title>`,
    `<meta name="description" content="${escape(t.meta.description)}">`,
    `<link rel="canonical" href="${url(pagePath(base, locale))}">`,
    ...PAGE_LOCALES.map((page) => `<link rel="alternate" hreflang="${page}" href="${url(pagePath(base, page))}">`),
    `<link rel="alternate" hreflang="x-default" href="${url(base)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Feito">`,
    `<meta property="og:title" content="${escape(t.meta.title)}">`,
    `<meta property="og:description" content="${escape(t.meta.description)}">`,
    `<meta property="og:url" content="${url(pagePath(base, locale))}">`,
    `<meta property="og:locale" content="${locale.replace("-", "_")}">`,
    `<meta property="og:image" content="${og}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escape(t.meta.ogAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="color-scheme" content="light dark">`,
    `<meta name="theme-color" content="#F6F4EF" media="(prefers-color-scheme: light)">`,
    `<meta name="theme-color" content="#1B1A18" media="(prefers-color-scheme: dark)">`,
    `<link rel="icon" href="${base}favicon.svg" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="${base}apple-touch-icon.png">`,
    ...analytics(options),
    `<script>${bootScript(options)}</script>`,
  ].join("\n");
}

/** O Umami vem do mesmo domínio, em <base>u/, e só conta visitas ao próprio endereço público do site. */
function analytics({ base, site, umami }: HeadOptions) {
  if (!umami) return [];
  const domain = site ? ` data-domains="${escape(new URL(site).hostname)}"` : "";
  return [`<script defer src="${base}u/script.js" data-website-id="${escape(umami)}"${domain} data-exclude-hash="true"></script>`];
}
