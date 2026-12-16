import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { LanguagePicker } from "@feito/ui/components/language-picker";
import type { PageLocale } from "./locales";
import { track } from "./analytics";

export function LandingLanguagePicker({ locale, pages }: { locale: PageLocale; pages: Record<string, string> }) {
  return <LanguagePicker id="lp-lang" value={locale} interfaceLocale={locale} locales={Object.keys(pages) as PageLocale[]}
    onChange={async (next) => {
      track("language_change", { to: next });
      try { localStorage.setItem("feito-locale", next); } catch { /* A escolha vale para a próxima página. */ }
      location.assign(pages[next] + location.hash);
    }} />;
}

export function mountLanguagePicker(host: HTMLElement) {
  const locale = document.documentElement.lang as PageLocale;
  const pages = JSON.parse(host.dataset.pages ?? "{}") as Record<string, string>;
  const focused = host.contains(document.activeElement);
  const root = createRoot(host);
  flushSync(() => root.render(<LandingLanguagePicker locale={locale} pages={pages} />));
  if (focused) host.querySelector("button")?.focus({ preventScroll: true });
}
