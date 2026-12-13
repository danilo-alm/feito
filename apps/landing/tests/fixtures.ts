import { test as base, type Page } from "@playwright/test";

export { expect } from "@playwright/test";

export const RELEASES = "https://github.com/danilo-alm/feito/releases";
const API = "https://api.github.com/repos/danilo-alm/feito/releases?per_page=100";

/** Uma release sintética do GitHub, com os instaladores de macOS e o do Windows x64. */
export function release(tag: string, prerelease: boolean) {
  const version = tag.slice(1);
  const asset = (name: string) => ({
    name, digest: `sha256:${"ab".repeat(32)}`, browser_download_url: `${RELEASES}/download/${tag}/${name}`,
  });
  return {
    tag_name: tag, html_url: `${RELEASES}/tag/${tag}`, published_at: "2026-12-12T10:00:00Z", draft: false, prerelease,
    assets: [`Feito-${version}-macos-arm64.dmg`, `Feito-${version}-macos-x64.dmg`, `Feito-${version}-windows-x64-setup.exe`].map(asset),
  };
}

/**
 * A resposta da lista de releases: a lista, ou um status de erro. `answer` segura a resposta até o teste liberar.
 * A rota mais recente vale sobre a padrão da fixture.
 */
export async function github(page: Page, body: unknown, answer?: Promise<void>) {
  await page.route(API, async (route) => {
    await answer;
    await route.fulfill(typeof body === "number" ? { status: body, body: "{}" } : { json: body });
  });
}

/** Nenhum teste consulta o GitHub de verdade: por padrão, a página recebe uma release estável sintética. */
export const test = base.extend<{ releases: void }>({
  releases: [async ({ page }, use) => {
    await github(page, [release("v1.2.0", false)]);
    await use();
  }, { auto: true }],
});
