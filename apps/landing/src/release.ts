// A versão oferecida é consultada no navegador de quem visita, ao abrir a página: a landing não precisa ser refeita
// a cada release. Enquanto a consulta não volta, os botões apontam para a página de versões do GitHub.
export const REPOSITORY = "danilo-alm/feito";
export const RELEASES_URL = `https://github.com/${REPOSITORY}/releases`;
export const RELEASES_API = `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100`;

/** Instaladores na ordem da tabela "Outras versões" (apps/desktop/README.md#ci-and-releases). */
export const INSTALLERS = [
  { kind: "mac-arm", os: "macOS", arch: "Apple Silicon", format: ".dmg", pattern: /-macos-arm64\.dmg$/ },
  { kind: "mac-intel", os: "macOS", arch: "Intel", format: ".dmg", pattern: /-macos-x64\.dmg$/ },
  { kind: "win-x64", os: "Windows", arch: "x64", format: ".exe", pattern: /-windows-x64-setup\.exe$/ },
  { kind: "win-msi", os: "Windows", arch: "x64", format: ".msi", pattern: /-windows-x64\.msi$/ },
  { kind: "win-arm", os: "Windows", arch: "ARM64", format: ".exe", pattern: /-windows-arm64-setup\.exe$/ },
  { kind: "appimage-x64", os: "Linux", arch: "x86_64", format: ".AppImage", pattern: /-linux-x86_64\.AppImage$/ },
  { kind: "deb-x64", os: "Linux", arch: "x86_64", format: ".deb", pattern: /_amd64\.deb$/ },
  { kind: "rpm-x64", os: "Linux", arch: "x86_64", format: ".rpm", pattern: /\.x86_64\.rpm$/ },
  { kind: "appimage-arm", os: "Linux", arch: "aarch64", format: ".AppImage", pattern: /-linux-aarch64\.AppImage$/ },
  { kind: "deb-arm", os: "Linux", arch: "aarch64", format: ".deb", pattern: /_arm64\.deb$/ },
  { kind: "rpm-arm", os: "Linux", arch: "aarch64", format: ".rpm", pattern: /\.aarch64\.rpm$/ },
] as const;

export type InstallerKind = (typeof INSTALLERS)[number]["kind"];
export type Installer = { kind: InstallerKind; file: string; url: string; sha256: string | null };
export type Release = { version: string; url: string; publishedAt: string; installers: Installer[] };

export type GitHubRelease = {
  tag_name: string; html_url: string; published_at: string; draft?: boolean; prerelease?: boolean;
  assets: { name: string; browser_download_url: string; digest?: string | null }[];
};

/** `desktop-vX.Y.Z`, ou `vX.Y.Z` até a última versão compartilhada com o servidor. */
const tagPrefix = /^(?:desktop-)?v(?=\d+\.\d+\.\d+)/;

/** Os instaladores reconhecidos, na ordem da tabela; sem nenhum, não há o que oferecer. */
export function parseRelease(data: GitHubRelease): Release | null {
  const installers = INSTALLERS.flatMap(({ kind, pattern }) => {
    const asset = data.assets.find(({ name }) => pattern.test(name));
    if (!asset) return [];
    const sha256 = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7) : null;
    return [{ kind, file: asset.name, url: asset.browser_download_url, sha256 }];
  });
  if (!installers.length) return null;
  return { version: data.tag_name.replace(tagPrefix, ""), url: data.html_url, publishedAt: data.published_at, installers };
}

/**
 * A versão a oferecer, numa lista do GitHub da mais nova para a mais antiga: a última estável com instaladores e,
 * sem nenhuma, a última beta. As do servidor, as do mobile e as fixas do atualizador ficam de fora.
 */
export function pickRelease(list: GitHubRelease[]): Release | null {
  const versions = list.filter((item) => !item.draft && tagPrefix.test(item.tag_name));
  const first = (stable: boolean) => versions.filter((item) => !item.prerelease === stable).map(parseRelease).find(Boolean) ?? null;
  return first(true) ?? first(false);
}

/** A versão oferecida, ou null quando o GitHub não responde ou não há instaladores. */
export async function fetchRelease(): Promise<Release | null> {
  try {
    const response = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    return pickRelease(await response.json() as GitHubRelease[]);
  } catch {
    return null;
  }
}

/** "12 dez 2026" em português, como nas datas curtas do app; "Dec 12, 2026" em inglês. */
export function releaseDate(instant: string, locale: string) {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  if (locale !== "pt-BR") return format.format(new Date(instant));
  const part = (type: string) => format.formatToParts(new Date(instant)).find((item) => item.type === type)?.value ?? "";
  return `${part("day")} ${part("month").replace(".", "")} ${part("year")}`;
}

export const shortSha = (sha: string) => `${sha.slice(0, 6)}…${sha.slice(-4)}`;
