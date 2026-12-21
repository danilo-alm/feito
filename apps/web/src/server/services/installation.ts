import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { AdminInstallation } from "@feito/core/admin";
import { parseVersion, type Version } from "@feito/core/domain/version";
import packageJson from "../../../package.json";
import type { ObjectStore } from "@/server/attachments/object-store";
import type { Transaction } from "@/server/db/client";
import { backupStatus } from "@/server/db/schema";

export const version = packageJson.version;

const RELEASES = "https://api.github.com/repos/danilo-alm/feito/releases?per_page=50";
const RELEASE_TTL_MS = 12 * 60 * 60_000;
const RETRY_MS = 5 * 60_000;

type GitHubRelease = { tag_name: string; html_url: string; draft?: boolean; prerelease?: boolean };
type Latest = { version: string; url: string; checkedAt: string };

function isNewer(next: Version, current: Version) {
  for (const part of ["major", "minor", "patch"] as const) if (next[part] !== current[part]) return next[part] > current[part];
  if (next.prerelease === null || current.prerelease === null) return next.prerelease === null && current.prerelease !== null;
  return next.prerelease.localeCompare(current.prerelease, "en", { numeric: true }) > 0;
}

/** Newest `vX.Y.Z` release. A stable installation is only offered stable versions. */
export function newestRelease(list: GitHubRelease[], current: string) {
  const beta = parseVersion(current)?.prerelease !== null;
  let newest: { version: string; url: string; parsed: Version } | undefined;
  for (const item of list) {
    const parsed = item.tag_name.startsWith("v") ? parseVersion(item.tag_name.slice(1)) : null;
    if (!parsed || item.draft || ((item.prerelease || parsed.prerelease !== null) && !beta)) continue;
    if (!newest || isNewer(parsed, newest.parsed)) newest = { version: item.tag_name.slice(1), url: item.html_url, parsed };
  }
  return newest;
}

let cached: { value: Latest | null; until: number } | undefined;
let pending: Promise<Latest | null> | undefined;

async function fetchLatest(): Promise<Latest | null> {
  try {
    // Says nothing about this installation: not its version, its address or its accounts.
    const response = await fetch(RELEASES, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "feito" }, signal: AbortSignal.timeout(5_000), cache: "no-store",
    });
    if (!response.ok) return null;
    const newest = newestRelease(await response.json() as GitHubRelease[], version);
    return newest ? { version: newest.version, url: newest.url, checkedAt: new Date().toISOString() } : null;
  } catch {
    return null;
  }
}

/** Asked only when an administrator opens the page, at most twice a day. */
async function latestRelease() {
  if (cached && cached.until > Date.now()) return cached.value;
  pending ??= fetchLatest().then((value) => {
    cached = { value, until: Date.now() + (value ? RELEASE_TTL_MS : RETRY_MS) };
    return value;
  }).finally(() => { pending = undefined; });
  return pending;
}

const STORAGE_TIMEOUT_MS = 5_000;

/** The storage answers about an object that does not exist, so nothing is written or read. */
async function storageAnswers(store: ObjectStore) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      store.size(randomUUID()).then(() => true),
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), STORAGE_TIMEOUT_MS); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function readInstallationDatabase(tx: Transaction) {
  const { rows: [database] } = await tx.execute<{ version: string; bytes: string }>(
    sql`select current_setting('server_version') as version, pg_database_size(current_database())::text as bytes`,
  );
  const [backup] = await tx.select({ finishedAt: backupStatus.finishedAt }).from(backupStatus);
  return {
    // Some builds add the name of the distribution after the number.
    database: { version: database.version.split(" ")[0], bytes: Number(database.bytes) },
    backupAt: backup?.finishedAt.toISOString() ?? null,
  };
}

/** The services outside the database, asked without holding a transaction. */
export async function readInstallation(
  known: Awaited<ReturnType<typeof readInstallationDatabase>>, store: ObjectStore,
): Promise<AdminInstallation> {
  const [release, storage] = await Promise.all([latestRelease(), storageAnswers(store)]);
  const [current, latest] = [parseVersion(version), release && parseVersion(release.version)];
  return {
    version, ...known, storage,
    release: release && { ...release, newer: !!current && !!latest && isNewer(latest, current) },
  };
}
