// A imagem de Open Graph (1200 × 630), desenhada com os mesmos tokens e capturada por scripts/shots.mjs.
import { MascotArt } from "@feito/ui/components/mascot";
import { WallpaperLayer } from "@feito/ui/components/wallpaper";
import { Mark } from "./icons";
import { PAGES, type PageLocale } from "./locales";

export function OpenGraph({ locale }: { locale: PageLocale }) {
  const t = PAGES[locale];
  return (
    <div className="lp-og">
      <WallpaperLayer pattern="folhas" intensity={70} />
      <div className="lp-og-txt">
        <div className="lp-word lp-og-brand"><Mark size={48} />Feito</div>
        <h1 className="lp-display">{t.og.h}</h1>
        <p>{t.og.p}</p>
      </div>
      <div className="lp-og-mascot"><MascotArt species="broto" size={240} /></div>
    </div>
  );
}
