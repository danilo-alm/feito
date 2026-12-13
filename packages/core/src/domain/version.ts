/**
 * Compatibilidade entre a versão de um app e a do servidor Feito ao qual ele se conecta, em semver.
 *
 * - Versões principais diferentes são incompatíveis. Atualiza-se o lado com a versão menor.
 * - Servidor com versão secundária menor que a do app: compatível, com aviso. O app pode usar algo
 *   que o servidor ainda não oferece.
 * - Pré-lançamento (`-beta`) e metadados (`+build`) não entram na comparação: 0.9.0-beta e 0.9.0 são iguais.
 * - Um servidor sem versão legível é tratado como incompatível e anterior ao app.
 */
export type Version = { major: number; minor: number; patch: number; prerelease: string | null };

export type VersionCompatibility =
  | { status: "compatible" }
  | { status: "server-behind" }
  | { status: "incompatible"; update: "app" | "server" };

const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function parseVersion(input: string): Version | null {
  const match = pattern.exec(input);
  if (!match || match[0] !== input || match[4]?.split(".").some((part) => /^0\d+$/.test(part))) return null;
  const [major, minor, patch] = match.slice(1, 4).map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch, prerelease: match[4] ?? null };
}

export function versionCompatibility(app: string, server: string | null): VersionCompatibility {
  const appVersion = parseVersion(app);
  if (!appVersion) throw new Error(`Versão do app inválida: ${app}`);
  const serverVersion = server === null ? null : parseVersion(server);
  if (!serverVersion) return { status: "incompatible", update: "server" };

  if (appVersion.major !== serverVersion.major) {
    return { status: "incompatible", update: serverVersion.major < appVersion.major ? "server" : "app" };
  }
  return serverVersion.minor < appVersion.minor ? { status: "server-behind" } : { status: "compatible" };
}

/** Que parte da versão muda de `current` para `next`. Um pré-lançamento da mesma versão conta como correção. */
export type VersionChange = "major" | "minor" | "patch";

export function versionChange(current: string, next: string): VersionChange | null {
  const from = parseVersion(current);
  const to = parseVersion(next);
  if (!from || !to) return null;
  if (from.major !== to.major) return "major";
  if (from.minor !== to.minor) return "minor";
  return "patch";
}
