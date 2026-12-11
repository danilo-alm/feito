// A última versão é lida uma vez, na build. O navegador de quem visita nunca chama a API do GitHub.
export const REPOSITORY = "danilo-alm/feito";
export const RELEASES_URL = `https://github.com/${REPOSITORY}/releases`;

/** Instaladores na ordem da tabela "Outras versões" (apps/desktop/README.md#ci-and-releases). */
const KINDS = [
  ["mac-arm", "macOS", "Apple Silicon", /-macos-arm64\.dmg$/],
  ["mac-intel", "macOS", "Intel", /-macos-x64\.dmg$/],
  ["win-x64", "Windows", "x64", /-windows-x64-setup\.exe$/],
  ["win-msi", "Windows", "x64", /-windows-x64\.msi$/],
  ["win-arm", "Windows", "ARM64", /-windows-arm64-setup\.exe$/],
  ["appimage-x64", "Linux", "x86_64", /-linux-x86_64\.AppImage$/],
  ["deb-x64", "Linux", "x86_64", /_amd64\.deb$/],
  ["rpm-x64", "Linux", "x86_64", /\.x86_64\.rpm$/],
  ["appimage-arm", "Linux", "aarch64", /-linux-aarch64\.AppImage$/],
  ["deb-arm", "Linux", "aarch64", /_arm64\.deb$/],
  ["rpm-arm", "Linux", "aarch64", /\.aarch64\.rpm$/],
] as const;

export type InstallerKind = (typeof KINDS)[number][0];
export type Installer = { kind: InstallerKind; os: string; arch: string; file: string; url: string; sha256: string | null };
export type Release = { version: string; url: string; publishedAt: string; installers: Installer[] };

type GitHubRelease = {
  tag_name: string; html_url: string; published_at: string;
  assets: { name: string; browser_download_url: string; digest?: string | null }[];
};

/** Os instaladores reconhecidos, na ordem da tabela; sem nenhum, não há o que oferecer. */
export function parseRelease(data: GitHubRelease): Release | null {
  const installers = KINDS.flatMap(([kind, os, arch, pattern]) => {
    const asset = data.assets.find(({ name }) => pattern.test(name));
    if (!asset) return [];
    const sha256 = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7) : null;
    return [{ kind, os, arch, file: asset.name, url: asset.browser_download_url, sha256 }];
  });
  if (!installers.length) return null;
  return { version: data.tag_name.replace(/^v/, ""), url: data.html_url, publishedAt: data.published_at, installers };
}

/**
 * A última versão publicada. `FEITO_RELEASE_TAG` escolhe outra, por exemplo uma pré-versão em desenvolvimento.
 * Em caso de falha, a página sai no estado de erro, com o link para a página de versões.
 */
export async function fetchRelease(tag = process.env.FEITO_RELEASE_TAG): Promise<Release | null> {
  const path = tag ? `tags/${encodeURIComponent(tag)}` : "latest";
  try {
    const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
    return parseRelease(await response.json() as GitHubRelease);
  } catch (error) {
    console.warn(`Sem a versão ${tag ?? "mais recente"} do GitHub: ${String(error)}. A página sai no estado de erro.`);
    return null;
  }
}
