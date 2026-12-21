export type Version = { major: number; minor: number; patch: number; prerelease: string | null };

const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function parseVersion(input: string): Version | null {
  const match = pattern.exec(input);
  if (!match || match[0] !== input || match[4]?.split(".").some((part) => /^0\d+$/.test(part))) return null;
  const [major, minor, patch] = match.slice(1, 4).map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch, prerelease: match[4] ?? null };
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
