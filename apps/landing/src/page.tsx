// A landing page inteira, renderizada em HTML estático na build. O comportamento fica em main.ts, sem React no navegador.
import type { ReactNode } from "react";
import { MascotArt } from "@feito/ui/components/mascot";
import { WallpaperLayer } from "@feito/ui/components/wallpaper";
import * as I from "./icons";
import { LANGUAGE_NAMES, PAGE_LOCALES, PAGES, pagePath, type Copy, type PageLocale } from "./locales";
import { RELEASES_URL, REPOSITORY, type Installer, type InstallerKind, type Release } from "./release";
import { MOBILE_SHOT_MEDIA, SHOT_SIZE, WIDE_SHOT_SIZES } from "./shots";

export type PageProps = { locale: PageLocale; release: Release | null; base: string; demoSize: string | null };

const REPO_URL = `https://github.com/${REPOSITORY}`;
const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

function Ticks({ items }: { items: string[] }) {
  return <ul className="lp-ticks">{items.map((item) => <li key={item}><I.Check /><span>{item}</span></li>)}</ul>;
}

/** Foto do app. O head define as variantes pelo idioma, tema e estilo; `view` é a tela. */
function Shot({ view, alt, width = SHOT_SIZE.screen.width, height = SHOT_SIZE.screen.height, className = "lp-shot", sizes = `auto, ${WIDE_SHOT_SIZES}` }: {
  view: string; alt: string; width?: number; height?: number; className?: string; sizes?: string;
}) {
  return <figure className={className}><img data-shot={view} alt={alt} width={width} height={height} sizes={sizes} loading="lazy" decoding="async" /></figure>;
}

export function Page({ locale, release, base, demoSize }: PageProps) {
  const t = PAGES[locale];
  return (
    <>
      <a className="lp-skip" href="#topo">{t.skip}</a>
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <a className="lp-brand lp-word" href="#topo" aria-label="Feito"><I.Mark />Feito</a>
          <nav className="lp-links" aria-label={t.navLabel}>
            <a href="#recursos">{t.navFeatures}</a><a href="#jeitos">{t.navModes}</a><a href="#privacidade">{t.navPrivacy}</a>
            <a href="#perguntas">{t.navFaq}</a><a href="#demo" data-demo-link="">{t.navDemo}</a>
          </nav>
          <div className="lp-nav-ctl">
            <div className="lp-seg lp-seg-sm lp-face" role="group" aria-label={t.faceLabel}>
              <button type="button" data-face-pick="cozy" aria-pressed="true" title={t.cozyHint}><I.Sofa /><span className="lp-seg-txt">{t.cozy}</span></button>
              <button type="button" data-face-pick="classic" aria-pressed="false" title={t.classicHint}><I.List /><span className="lp-seg-txt">{t.classic}</span></button>
            </div>
            <button type="button" className="lp-icon-btn" data-theme-toggle="" aria-pressed="false" aria-label={t.darkTheme} title={t.darkTheme}><I.Moon /></button>
            <a className="lp-btn lp-btn-primary lp-nav-dl" href="#baixar">{t.download}</a>
          </div>
        </div>
      </header>

      <main id="topo" tabIndex={-1}>
        <Hero t={t} release={release} />
        <AppPreview t={t} />
        <Trust t={t} />
        <Features t={t} />
        <Modes t={t} />
        <Privacy t={t} />
        <Offline t={t} />
        <Faq t={t} />
        <section id="baixar" className="lp-sec" aria-labelledby="lp-dl-h">
          <div className="lp-wrap lp-dl">
            <div className="lp-sec-h" style={{ margin: 0 }}>
              <p className="lp-eyebrow">{t.dlEyebrow}</p>
              <h2 id="lp-dl-h" className="lp-display">{t.dlH}</h2>
              <p>{t.dlP}</p>
              <p className="lp-muted" style={{ margin: 0 }}>{t.dlSmall}</p>
            </div>
            <DownloadCard t={t} release={release} locale={locale} />
          </div>
        </section>
        <SelfHosting t={t} />
        <Demo t={t} demoSize={demoSize} />
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-links">
            <a className="lp-brand lp-word" href="#topo" style={{ fontSize: 18 }}><I.Mark size={22} />Feito</a>
            <a href={REPO_URL}>{t.repo}</a>
            <a href={`${REPO_URL}/blob/main/LICENSE`}>{t.license}</a>
            <a href={RELEASES_URL}>{t.releases}</a>
          </div>
          <div className="lp-foot-ctl">
            <div className="lp-field">
              <label htmlFor="lp-lang">{t.langLabel}</label>
              <select id="lp-lang" className="lp-select" defaultValue={locale} data-pages={JSON.stringify(Object.fromEntries(PAGE_LOCALES.map((page) => [page, pagePath(base, page)])))}>
                {PAGE_LOCALES.map((page) => <option key={page} value={page} lang={page}>{LANGUAGE_NAMES[page]}</option>)}
              </select>
            </div>
          </div>
        </div>
        <div className="lp-wrap"><p className="lp-foot-by">{t.by}</p></div>
      </footer>
    </>
  );
}

function Hero({ t, release }: { t: Copy; release: Release | null }) {
  return (
    <section className="lp-hero" aria-labelledby="lp-h1">
      <WallpaperLayer pattern="folhas" intensity={40} />
      <div className="lp-wrap lp-hero-copy">
        <h1 id="lp-h1" className="lp-display">{t.h1}</h1>
        <p className="lp-lead">{t.lead}</p>
        <DownloadHero t={t} release={release} />
      </div>
      <div className="lp-lane">
        <div className="lp-lane-track mascot-walk">
          <div className="mascot-pos">
            <button type="button" className="mascot-grab" aria-label={t.pokeMascot}>
              <MascotArt species="broto" size={72} />
            </button>
          </div>
        </div>
        <button type="button" className="lp-pause" aria-pressed="false" data-pause="" data-labels={JSON.stringify([t.pause, t.play])}>
          <span className="lp-pause-on"><I.Pause /></span><span className="lp-pause-off"><I.Play /></span>
          <span data-pause-label="">{t.pause}</span>
        </button>
      </div>
    </section>
  );
}

function AppPreview({ t }: { t: Copy }) {
  return (
    <div className="lp-wrap lp-app-preview">
      <figure className="lp-shot lp-shot-hero">
        <picture>
          <source media={MOBILE_SHOT_MEDIA} data-shot="mobile" {...SHOT_SIZE.mobile} />
          <img data-shot="today" alt={t.heroAlt} {...SHOT_SIZE.screen} sizes={WIDE_SHOT_SIZES} fetchPriority="high" />
        </picture>
      </figure>
      {/* A foto ganha o endereço logo que é lida, sem esperar o script da página. */}
      <script dangerouslySetInnerHTML={{ __html: "feitoShots(document)" }} />
    </div>
  );
}

function Trust({ t }: { t: Copy }) {
  return (
    <section className="lp-trust" aria-label={t.trustLabel}>
      <div className="lp-wrap">
        <ul className="lp-trust-list">
          {t.trust.map((item) => <li key={item.b}><I.Check /><span><b>{item.b}</b> <span>{item.p}</span></span></li>)}
        </ul>
      </div>
    </section>
  );
}

const VIEWS = ["board", "list", "calendar", "table"] as const;

function Features({ t }: { t: Copy }) {
  return (
    <section id="recursos" className="lp-sec lp-sec-alt" aria-labelledby="lp-feat-h">
      <div className="lp-wrap">
        <div className="lp-sec-h">
          <p className="lp-eyebrow">{t.featEyebrow}</p>
          <h2 id="lp-feat-h" className="lp-display">{t.featH}</h2>
          <p>{t.featP}</p>
        </div>
        <div className="lp-views">
          <div className="lp-tabs" role="tablist" aria-label={t.viewsLabel}>
            {VIEWS.map((view, index) => (
              <button key={view} type="button" role="tab" id={`lp-tab-${view}`} aria-selected={index === 0} aria-controls={`lp-view-${view}`} tabIndex={index === 0 ? 0 : -1}>
                {t.views[index].label}
              </button>
            ))}
          </div>
          {VIEWS.map((view, index) => (
            <div key={view} id={`lp-view-${view}`} className="lp-view-panel" role="tabpanel" aria-labelledby={`lp-tab-${view}`} hidden={index > 0}>
              <p className="lp-view-cap">{t.views[index].cap}</p>
              {/* No celular, object-fit recorta nas laterais uma imagem com o dobro da largura da caixa. */}
              <Shot view={view} alt={t.views[index].alt} sizes={`${MOBILE_SHOT_MEDIA} calc(200vw - 80px), ${WIDE_SHOT_SIZES}`} />
            </div>
          ))}
        </div>
        <div className="lp-rows">
          {t.rows.map((row, index) => (
            <article key={row.shot} className={`lp-row${index % 2 ? " lp-row-rev" : ""}`}>
              <div className="lp-row-txt">
                <p className="lp-eyebrow">{row.eyebrow}</p>
                <h3 className="lp-display">{row.h}</h3>
                <p>{row.p}</p>
                <Ticks items={row.l} />
              </div>
              <Shot view={row.shot} alt={row.alt} {...SHOT_SIZE[row.shot as keyof typeof SHOT_SIZE]} className="lp-shot lp-shot-crop" />
            </article>
          ))}
          <article className="lp-row lp-row-rev">
            <div className="lp-row-txt">
              <p className="lp-eyebrow">{t.styleEyebrow}</p>
              <h3 className="lp-display">{t.styleH}</h3>
              <p>{t.styleP}</p>
              <Ticks items={t.styleL} />
            </div>
            <div className="lp-faces" role="img" aria-label={t.facesAlt}>
              <Shot view="cozy-light-today" alt="" className="lp-shot lp-faces-a" />
              <Shot view="classic-dark-board" alt="" className="lp-shot lp-faces-b" />
            </div>
          </article>
        </div>
        <div className="lp-more">
          <h3>{t.moreH}</h3>
          <ul className="lp-more-list">{t.more.map((item) => <li key={item.b}><b>{item.b}</b><span>{item.p}</span></li>)}</ul>
        </div>
      </div>
    </section>
  );
}

function ModeCard({ icon, tag, h, p, items, children }: { icon: ReactNode; tag: string; h: string; p: string; items: string[]; children?: ReactNode }) {
  return (
    <article className="lp-card">
      <span className="lp-ico">{icon}</span>
      <span className="lp-tag">{tag}</span>
      <h3>{h}</h3>
      <p>{p}</p>
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
      {children}
    </article>
  );
}

function Node({ icon, b, s, className = "lp-node" }: { icon: ReactNode; b: string; s: string; className?: string }) {
  return <div className={className}>{icon}<span><b>{b}</b><span>{s}</span></span></div>;
}

function Modes({ t }: { t: Copy }) {
  return (
    <section id="jeitos" className="lp-sec" aria-labelledby="lp-modes-h">
      <div className="lp-wrap">
        <div className="lp-sec-h">
          <p className="lp-eyebrow">{t.modesEyebrow}</p>
          <h2 id="lp-modes-h" className="lp-display">{t.modesH}</h2>
          <p>{t.modesP}</p>
        </div>
        <div className="lp-modes">
          <ModeCard icon={<I.Monitor />} tag={t.m1tag} h={t.m1h} p={t.m1p} items={t.m1l} />
          <ModeCard icon={<I.Server />} tag={t.m2tag} h={t.m2h} p={t.m2p} items={t.m2l}>
            <a className="lp-card-link" href="#self-hosting">{t.m2link}</a>
          </ModeCard>
          <ModeCard icon={<I.Devices />} tag={t.m3tag} h={t.m3h} p={t.m3p} items={t.m3l} />
        </div>
        <div className="lp-map" role="group" aria-label={t.mapLabel}>
          <div className="lp-map-col">
            <Node icon={<I.Monitor />} b={t.n1} s={t.n1s} className="lp-node lp-map-alone" />
            <p className="lp-muted" style={{ margin: 0, paddingLeft: 4 }}>{t.n1note}</p>
          </div>
          <div className="lp-map-mid">
            <div className="lp-wire" aria-hidden="true"><span>HTTPS</span></div>
            <Node icon={<I.Server />} b={t.n2} s={t.n2s} className="lp-node lp-node-srv" />
            <div className="lp-wire" aria-hidden="true"><span>HTTPS</span></div>
          </div>
          <div className="lp-map-col">
            <Node icon={<I.Globe />} b={t.n3} s={t.n3s} />
            <Node icon={<I.Monitor />} b={t.n4} s={t.n4s} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Privacy({ t }: { t: Copy }) {
  return (
    <section id="privacidade" className="lp-sec lp-sec-alt" aria-labelledby="lp-priv-h">
      <div className="lp-wrap">
        <div className="lp-sec-h">
          <p className="lp-eyebrow">{t.privEyebrow}</p>
          <h2 id="lp-priv-h" className="lp-display">{t.privH}</h2>
          <p>{t.privP}</p>
        </div>
        <div className="lp-facts">
          {t.facts.map((fact) => <div key={fact.h} className="lp-fact"><I.Lock /><div><h3>{fact.h}</h3><p>{fact.p}</p></div></div>)}
        </div>
        <div className="lp-limit"><I.Info /><p style={{ margin: 0 }}><b>{t.limitB}</b> {t.limitP}</p></div>
      </div>
    </section>
  );
}

function Offline({ t }: { t: Copy }) {
  return (
    <section id="offline" className="lp-sec" aria-labelledby="lp-off-h">
      <div className="lp-wrap">
        <div className="lp-sec-h">
          <p className="lp-eyebrow">{t.offEyebrow}</p>
          <h2 id="lp-off-h" className="lp-display">{t.offH}</h2>
        </div>
        <div className="lp-three">
          {t.off.map((card) => (
            <article key={card.h} className="lp-card">
              <h3>{card.h}</h3><p>{card.p}</p>
              <div className="lp-chip-row">{card.chips.map((chip) => <span key={chip} className="lp-chip">{chip}</span>)}</div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq({ t }: { t: Copy }) {
  return (
    <section id="perguntas" className="lp-sec lp-sec-alt" aria-labelledby="lp-faq-h">
      <div className="lp-wrap lp-faq-wrap">
        <div className="lp-sec-h" style={{ margin: 0 }}>
          <p className="lp-eyebrow">{t.faqEyebrow}</p>
          <h2 id="lp-faq-h" className="lp-display">{t.faqH}</h2>
          <p className="lp-by">{t.by}</p>
        </div>
        <div className="lp-faq">
          {t.faq.map((item) => <details key={item.q} className="lp-q"><summary>{item.q}</summary><p>{item.a}</p></details>)}
        </div>
      </div>
    </section>
  );
}

const COMMANDS = (t: Copy) => <>
  <span className="c">{t.c1}</span>{`
git clone https://github.com/${REPOSITORY}.git
cd feito
scripts/new-env.sh ~/.config/feito/feito.env \\
  --origin https://feito.example.org
docker compose -f compose.prod.yaml \\
  --env-file ~/.config/feito/feito.env up -d --wait

`}<span className="c">{t.c2}</span>{`
docker compose -f compose.prod.yaml \\
  --env-file ~/.config/feito/feito.env \\
  run --rm cli pnpm admin account:create \\
  --email you@example.org`}
</>;

function SelfHosting({ t }: { t: Copy }) {
  return (
    <section id="self-hosting" className="lp-sec lp-sec-alt" aria-labelledby="lp-host-h">
      <div className="lp-wrap lp-host">
        <div className="lp-sec-h" style={{ margin: 0 }}>
          <p className="lp-eyebrow">Self-hosting</p>
          <h2 id="lp-host-h" className="lp-display">{t.hostH}</h2>
          <p className="lp-calm"><I.Monitor /><span>{t.hostCalm}</span></p>
          <p>{t.hostP}</p>
          <ul className="lp-req">{t.req.map((item) => <li key={item}><I.Check /><span>{item}</span></li>)}</ul>
          <p style={{ margin: "4px 0 0" }}><a href={`${REPO_URL}/blob/main/apps/web/README.md`} style={{ fontWeight: 600 }}>{t.hostLink}</a></p>
        </div>
        <details className="lp-cmds">
          <summary>{t.hostShow}</summary>
          <pre className="lp-code" aria-label={t.codeLabel} tabIndex={0}>{COMMANDS(t)}</pre>
        </details>
      </div>
    </section>
  );
}

const DEMO_TABS = ["inbox", "today", "list", "board"] as const;

function Demo({ t, demoSize }: { t: Copy; demoSize: string | null }) {
  const d = t.demo;
  return (
    <section id="demo" className="lp-sec" aria-labelledby="lp-demo-h">
      <div className="lp-wrap">
        <div className="lp-sec-h">
          <p className="lp-eyebrow">{t.demoEyebrow}</p>
          <h2 id="lp-demo-h" className="lp-display">{t.demoH}</h2>
          <p>{t.demoP}</p>
        </div>
        <div className="lp-demo-bar" data-demo-bar="">
          <div className="lp-seg" role="group" aria-label={d.viewLabel}>
            {DEMO_TABS.map((tab) => <button key={tab} type="button" data-demo-go={tab} aria-pressed={tab === "today"}>{d[tab]}</button>)}
          </div>
          <button type="button" className="lp-btn lp-btn-ghost" data-demo-reset=""><I.Restart />{d.reset}</button>
        </div>
        <div id="demo-app" className="lp-frame" data-phase="idle" role="region" aria-label={d.region} aria-busy="false">
          <div className="lp-frame-app" aria-hidden="true">
            <picture>
              <source media={MOBILE_SHOT_MEDIA} data-shot="mobile" />
              <img className="lp-poster" data-shot="today" alt="" {...SHOT_SIZE.screen} sizes={`max(1150px, ${WIDE_SHOT_SIZES})`} loading="lazy" decoding="async" />
            </picture>
          </div>
          <div className="lp-gate" data-gate="idle">
            <div className="lp-gate-card">
              <div className="lp-gate-mascot" aria-hidden="true"><MascotArt species="broto" size={64} /></div>
              <h3>{d.gateH}</h3>
              <p>{d.gateP}</p>
              <button type="button" className="lp-btn lp-btn-primary lp-btn-big" data-demo-load=""><I.PlayRound />{d.load}</button>
              {demoSize && <p className="lp-gate-size">{fill(d.size, { size: demoSize })}</p>}
            </div>
          </div>
          <div className="lp-gate" data-gate="error">
            <div className="lp-gate-card" role="alert">
              <h3>{d.errH}</h3>
              <p>{d.errP}</p>
              <button type="button" className="lp-btn lp-btn-primary" data-demo-load=""><I.Restart />{d.retry}</button>
            </div>
          </div>
        </div>
        <div className="lp-demo-status" role="status">
          <span className="lp-when-loading"><span className="spinner" aria-hidden="true" /><span>{d.loadingTxt}</span></span>
          <span className="lp-when-ready">{d.hint}</span>
        </div>
        <div className="lp-steps">
          {t.steps.map((step, index) => (
            <div key={step.n} className="lp-step">
              <span className="lp-step-n" aria-hidden="true">{step.n}</span>
              <span><b>{step.b}</b>{index === 3
                ? <><span className="lp-cozy-only">{step.p}</span><span className="lp-classic-only">{t.step4Classic}</span></>
                : step.p}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* Baixar. A página traz um bloco por sistema detectável; o script do <head> marca o sistema na raiz
   (data-dl) e o CSS mostra só o bloco dele, sem trocar nada depois da primeira pintura. */

type Variant = "mac-arm" | "mac-intel" | "mac" | "win" | "linux-x64" | "linux-arm" | "none";

function V({ on, children }: { on: Variant[]; children: ReactNode }) {
  return <div className={`lp-v ${on.map((variant) => `lp-v-${variant}`).join(" ")}`}>{children}</div>;
}

function installersOf(release: Release) {
  const find = (kind: InstallerKind): Installer | undefined => release.installers.find((item) => item.kind === kind);
  return { find, href: (kind: InstallerKind) => find(kind)?.url ?? release.url, file: (kind: InstallerKind) => find(kind)?.file ?? "" };
}

function Big({ href, title, sub, ghost, icon }: { href: string; title: string; sub: string; ghost?: boolean; icon?: boolean }) {
  return (
    <a className={`lp-btn ${ghost ? "lp-btn-ghost" : "lp-btn-primary"} lp-btn-big`} href={href}>
      {icon && <I.Download />}<span className="lp-btn-stack">{title}<span className="lp-btn-sub">{sub}</span></span>
    </a>
  );
}

function GitHubButton({ t }: { t: Copy }) {
  return (
    <a className="lp-btn lp-btn-primary lp-btn-big" href={RELEASES_URL}>
      <span className="lp-btn-stack">{t.dl.dlGithub}<span className="lp-btn-sub">github.com/{REPOSITORY}/releases</span></span><I.External />
    </a>
  );
}

function DownloadHero({ t, release }: { t: Copy; release: Release | null }) {
  const dl = t.dl;
  const demo = <a className="lp-btn lp-btn-ghost lp-btn-big" href="#demo" data-demo-start=""><I.ArrowDown />{dl.tryDemo}</a>;
  if (!release) {
    return (
      <div className="lp-hero-dl">
        <div className="lp-cta"><GitHubButton t={t} />{demo}</div>
        <p className="lp-ver">{dl.err} · <a href="#baixar">{dl.others}</a></p>
      </div>
    );
  }
  const { href } = installersOf(release);
  return (
    <div className="lp-hero-dl">
      <div className="lp-cta">
        <V on={["mac-arm"]}><Big icon href={href("mac-arm")} title={dl.dlMac} sub="Apple Silicon · .dmg" /></V>
        <V on={["mac-intel"]}><Big icon href={href("mac-intel")} title={dl.dlMac} sub="Intel · .dmg" /></V>
        <V on={["mac"]}>
          <Big href={href("mac-arm")} title={dl.macArm} sub={dl.macArmSub} />
          <Big ghost href={href("mac-intel")} title={dl.macIntel} sub={dl.macIntelSub} />
        </V>
        <V on={["win"]}><Big icon href={href("win-x64")} title={dl.dlWin} sub={`x64 · ${dl.installer} .exe`} /></V>
        <V on={["linux-x64"]}>
          <Big icon href={href("appimage-x64")} title={dl.dlLinux} sub="x86_64 · AppImage" />
          <Big ghost href={href("deb-x64")} title=".deb" sub="Debian, Ubuntu" />
        </V>
        <V on={["linux-arm"]}>
          <Big icon href={href("appimage-arm")} title={dl.dlLinux} sub="aarch64 · AppImage" />
          <Big ghost href={href("deb-arm")} title=".deb" sub="Debian, Ubuntu" />
        </V>
        <V on={["none"]}><a className="lp-btn lp-btn-primary lp-btn-big" href="#baixar"><I.Download />{dl.dlAll}</a></V>
        {demo}
      </div>
      <p className="lp-ver">{dl.version} {release.version} · <a href="#baixar">{dl.others}</a></p>
    </div>
  );
}

const shortSha = (sha: string) => `${sha.slice(0, 6)}…${sha.slice(-4)}`;

/** "12 dez 2026" em português, como nas datas curtas do app; "Dec 12, 2026" em inglês. */
function releaseDate(instant: string, locale: PageLocale) {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  if (locale !== "pt-BR") return format.format(new Date(instant));
  const part = (type: string) => format.formatToParts(new Date(instant)).find((item) => item.type === type)?.value ?? "";
  return `${part("day")} ${part("month").replace(".", "")} ${part("year")}`;
}

function DownloadCard({ t, release, locale }: { t: Copy; release: Release | null; locale: PageLocale }) {
  const dl = t.dl;
  if (!release) {
    return (
      <div className="lp-dl-card">
        <div className="lp-alert" role="status"><I.Warning /><span><b>{dl.errTitle}</b> {dl.errBody}</span></div>
        <GitHubButton t={t} />
      </div>
    );
  }
  const { href, file } = installersOf(release);
  const heading = (title: string, eyebrow = true) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {eyebrow && <p className="lp-eyebrow" style={{ margin: 0 }}>{dl.detected}</p>}
      <h3 className="lp-dl-title">{title}</h3>
    </div>
  );
  const published = releaseDate(release.publishedAt, locale);
  return (
    <div className="lp-dl-card">
      <V on={["mac-arm"]}>{heading(dl.mac)}<Big icon href={href("mac-arm")} title={dl.dlMac} sub={file("mac-arm")} /></V>
      <V on={["mac-intel"]}>{heading(dl.macIntelT)}<Big icon href={href("mac-intel")} title={dl.dlMac} sub={file("mac-intel")} /></V>
      <V on={["mac"]}>
        {heading(dl.macUnknownT)}
        <p style={{ margin: 0, color: "var(--text-2)", fontSize: 15 }}>{dl.macUnknown}</p>
        <div className="lp-dl-pair">
          <Big href={href("mac-arm")} title={dl.macArm} sub={dl.macArmSub} />
          <Big href={href("mac-intel")} title={dl.macIntel} sub={dl.macIntelSub} />
        </div>
        <p className="lp-muted" style={{ margin: 0 }}>{dl.macHow}</p>
      </V>
      <V on={["win"]}>
        {heading(dl.win)}
        <Big icon href={href("win-x64")} title={dl.dlWin} sub={file("win-x64")} />
        <p className="lp-muted" style={{ margin: 0 }}>{dl.winArm} <a href={href("win-arm")}>ARM64</a> · <a href={href("win-msi")}>.msi</a></p>
      </V>
      <V on={["linux-x64"]}>
        {heading(dl.linux)}
        <div className="lp-dl-pair">
          <Big href={href("appimage-x64")} title="AppImage" sub="x86_64" />
          <Big ghost href={href("deb-x64")} title=".deb" sub="Debian, Ubuntu · amd64" />
        </div>
      </V>
      <V on={["linux-arm"]}>
        {heading(dl.linuxArm)}
        <div className="lp-dl-pair">
          <Big href={href("appimage-arm")} title="AppImage" sub="aarch64" />
          <Big ghost href={href("deb-arm")} title=".deb" sub="Debian, Ubuntu · arm64" />
        </div>
      </V>
      <V on={["none"]}>{heading(dl.pick, false)}</V>
      <div className="lp-dl-meta">
        <span>{dl.version} <b>{release.version}</b></span>
        <span>{fill(dl.published, { date: published })}</span>
        <a href={release.url}>{dl.notes}</a>
      </div>
      <details className="lp-others" data-others="">
        <summary className="lp-others-tog">
          {dl.others} <span className="lp-muted" style={{ fontWeight: 500 }}>({release.installers.length === 11 ? dl.eleven : release.installers.length})</span><I.Chevron />
        </summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
          <div className="lp-table-box">
            <div className="lp-grid" role="table" aria-label={dl.others}>
              <div className="lp-grid-row lp-grid-head" role="row">
                <span role="columnheader">{dl.thOs}</span><span role="columnheader">{dl.thArch}</span>
                <span role="columnheader">{dl.thFile}</span><span role="columnheader">SHA-256</span>
              </div>
              {release.installers.map((item) => (
                <div key={item.kind} className="lp-grid-row" role="row">
                  <span role="cell" className="lp-os">{item.os}</span>
                  <span role="cell">{item.arch}</span>
                  <span role="cell"><a href={item.url} className="lp-mono">{item.file}</a></span>
                  <span role="cell" className="lp-sha lp-mono">
                    {item.sha256 ? <>
                      <span title={item.sha256}>{shortSha(item.sha256)}</span>
                      <button type="button" className="lp-copy" data-copy={item.sha256} aria-label={`${dl.copy} ${item.file}`}><I.Copy /></button>
                    </> : "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="lp-notes">
            <p className="lp-note" style={{ margin: 0 }}><b>macOS</b>{dl.noteMac}</p>
            <p className="lp-note" style={{ margin: 0 }}><b>Windows</b>{dl.noteWin}</p>
            <p className="lp-note" style={{ margin: 0 }}><b>Linux</b>{dl.noteLinux}</p>
          </div>
          <p className="lp-muted" style={{ margin: "8px 0 0" }}>{dl.shaNote}</p>
          <p className="lp-visually-hidden" role="status" data-copied={dl.copied} />
        </div>
      </details>
    </div>
  );
}
