import { describe, expect, it } from "vitest";
import { renderLanding } from "./render";
import { parseRelease, pickRelease } from "./release";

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

  it("oferece a última estável e, sem nenhuma, a última beta", () => {
    const release = (tag: string, prerelease: boolean, assets = github.assets) => ({ ...github, tag_name: tag, prerelease, assets });
    const updater = release("updater", true);
    const empty = release("v1.4.0", false, [asset("latest.json")]);
    const beta = release("v1.3.0-beta", true);

    expect(pickRelease([updater, empty, beta, release("v1.2.0", false), release("v1.1.0", false)])?.version).toBe("1.2.0");
    expect(pickRelease([updater, beta, release("v1.2.0-beta", true)])?.version).toBe("1.3.0-beta");
    expect(pickRelease([{ ...release("v1.5.0", false), draft: true }, beta])?.version).toBe("1.3.0-beta");
    expect(pickRelease([updater])).toBeNull();
    // Servidor e mobile têm versões próprias, sem instaladores do desktop.
    expect(pickRelease([release("server-v3.0.0", false), release("mobile-v2.0.0", false), release("desktop-v1.6.0", false), release("v1.2.0", false)])?.version).toBe("1.6.0");
  });
});

describe("página estática", () => {
  const template = '<!doctype html><html lang="en" class="lp"><head><!--head--></head><body><!--body--></body></html>';
  const options = { base: "/", site: "https://feito.example", demoSize: "600 KB", fonts: {} };

  it("sai sem versão: os links levam à página de versões até a consulta no navegador", () => {
    const html = renderLanding(template, { ...options, locale: "pt-BR" });
    expect(html).toContain('<html lang="pt-BR"');
    expect(html).toContain('Seu dia, <span class="lp-mark">Feito</span>.');
    expect(html).toContain('href="https://github.com/danilo-alm/feito/releases" data-installer="mac-arm"');
    expect(html).toContain('data-installer-row="rpm-arm"');
    expect(html).not.toContain("/releases/download/");
    expect(html).toContain('hreflang="en" href="https://feito.example/"');
  });
});
