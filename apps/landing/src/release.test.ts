import { describe, expect, it } from "vitest";
import { renderLanding } from "./render";
import { parseRelease } from "./release";

const asset = (name: string, digest: string | null = `sha256:${"ab".repeat(32)}`) => ({
  name, digest, browser_download_url: `https://github.com/danilo-alm/feito/releases/download/v1.2.0/${name}`,
});

const github = {
  tag_name: "v1.2.0", html_url: "https://github.com/danilo-alm/feito/releases/tag/v1.2.0", published_at: "2026-12-12T10:00:00Z",
  assets: [
    asset("feito-1.2.0-1.aarch64.rpm"), asset("feito-1.2.0-1.x86_64.rpm"), asset("Feito-1.2.0-linux-aarch64.AppImage"),
    asset("Feito-1.2.0-linux-x86_64.AppImage"), asset("Feito-1.2.0-macos-arm64.dmg"), asset("Feito-1.2.0-macos-x64.dmg", null),
    asset("Feito-1.2.0-windows-arm64-setup.exe"), asset("Feito-1.2.0-windows-x64-setup.exe"), asset("Feito-1.2.0-windows-x64.msi"),
    asset("feito_1.2.0_amd64.deb"), asset("feito_1.2.0_arm64.deb"), asset("latest.json"), asset("Feito-1.2.0-macos-arm64.app.tar.gz"),
  ],
};

describe("versão lida na build", () => {
  it("lista os 11 instaladores na ordem da tabela, com o SHA-256 do GitHub", () => {
    const release = parseRelease(github)!;
    expect(release.version).toBe("1.2.0");
    expect(release.installers.map(({ file }) => file)).toEqual([
      "Feito-1.2.0-macos-arm64.dmg", "Feito-1.2.0-macos-x64.dmg", "Feito-1.2.0-windows-x64-setup.exe", "Feito-1.2.0-windows-x64.msi",
      "Feito-1.2.0-windows-arm64-setup.exe", "Feito-1.2.0-linux-x86_64.AppImage", "feito_1.2.0_amd64.deb", "feito-1.2.0-1.x86_64.rpm",
      "Feito-1.2.0-linux-aarch64.AppImage", "feito_1.2.0_arm64.deb", "feito-1.2.0-1.aarch64.rpm",
    ]);
    expect(release.installers[0].sha256).toBe("ab".repeat(32));
    expect(release.installers[1].sha256).toBeNull();
  });

  it("sem instaladores reconhecidos, não há versão para oferecer", () => {
    expect(parseRelease({ ...github, assets: [asset("latest.json")] })).toBeNull();
  });
});

describe("página estática", () => {
  const template = '<!doctype html><html lang="en" class="lp"><head><!--head--></head><body><!--body--></body></html>';
  const options = { base: "/", site: "https://feito.example", demoSize: "600 KB", fonts: {} };

  it("aponta cada sistema para o instalador da versão e mostra a versão", () => {
    const html = renderLanding(template, { ...options, locale: "pt-BR", release: parseRelease(github) });
    expect(html).toContain('<html lang="pt-BR"');
    expect(html).toContain('Seu dia, <span class="lp-mark">Feito</span>.');
    expect(html).toContain('href="https://github.com/danilo-alm/feito/releases/download/v1.2.0/Feito-1.2.0-macos-arm64.dmg"');
    expect(html).toContain("Versão 1.2.0");
    // Outras versões: o formato na célula, o nome inteiro só na dica.
    expect(html).toContain('title="Feito-1.2.0-macos-arm64.dmg">.dmg</a>');
    expect(html).not.toContain(">Feito-1.2.0-macos-arm64.dmg<");
    expect(html).toContain('hreflang="en" href="https://feito.example/"');
  });

  it("sem a versão, cai na página de versões do GitHub", () => {
    const html = renderLanding(template, { ...options, locale: "en", release: null });
    expect(html).toContain('Your day, <span class="lp-mark">done</span>.');
    expect(html).toContain("We couldn’t check the latest version.");
    expect(html).toContain('href="https://github.com/danilo-alm/feito/releases"');
    expect(html).not.toContain("/releases/download/");
  });
});
