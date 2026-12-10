import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Inter_Tight } from "next/font/google";
import type { ReactNode } from "react";
import { LanguageProvider, SkipToContent } from "@feito/ui/components/language";
import { OfflineRegistration } from "@/components/offline-status";
import "@feito/ui/globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
// Fonte do nome "Feito" (docs/05-brand.md). Só o peso 600 é carregado.
const interTight = Inter_Tight({ subsets: ["latin"], weight: "600", variable: "--font-brand", display: "swap" });
// Fonte dos títulos na cara aconchegante (Ajustes › Aparência › Texto › Fonte).
const fraunces = Fraunces({ subsets: ["latin"], axes: ["opsz"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Feito", template: "%s · Feito" },
  description: "Your personal tasks, on this installation.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F4EF" },
    { media: "(prefers-color-scheme: dark)", color: "#1B1A18" },
  ],
};

// Pinta o tema, o tamanho do texto, a cara e a fonte dos títulos deste aparelho antes do React. Depois, valem `applyAppearance` e `applyAmbience` em packages/ui/src/client.
const deviceTheme = `{let a;try{a=JSON.parse(localStorage.getItem("feito:appearance"))}catch{}
const r=document.documentElement,d=a?.theme==="dark"||a?.theme!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches;
r.classList.toggle("dark",d);r.dataset.theme=(d?a?.darkTheme:a?.lightTheme)??(d?"feito-dark":"feito-light");
if(a?.accent&&a.accent!=="green"&&a.accent[0]!=="#")r.dataset.accent=a.accent;
const w=a?.contentWidth;if(w>=560&&w<=1600)r.style.setProperty("--content-width",Math.round(w)+"px");
const s=a?.fontSize;if(typeof s==="number"&&s>=10&&s<=24&&s!==14)r.style.fontSize=Math.round(s)*16/14+"px";
let b;try{b=JSON.parse(localStorage.getItem("feito:ambience"))}catch{}if(b?.face==="classic")r.dataset.face="classic";const f=b?.titleFont;if(f!=="classic")r.dataset.titleFont=f==="dyslexic"?f:"cozy"}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${interTight.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: deviceTheme }} /></head>
      <body>
        <LanguageProvider><SkipToContent /></LanguageProvider>
        <OfflineRegistration />
        {children}
      </body>
    </html>
  );
}
