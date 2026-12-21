import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

type Environment = Record<string, string | undefined>;

export class ConfigurationError extends Error {
  constructor(readonly setting: string) {
    super(`Configuração ausente, inválida ou duplicada (${setting}).`);
  }
}

export function secret(name: string, env: Environment = process.env): string {
  let value = env[name];
  if (env.APP_SECRETS_DIR) {
    if (value) throw new ConfigurationError(name);
    try {
      value = readFileSync(join(env.APP_SECRETS_DIR, name), "utf8").replace(/\r?\n$/, "");
    } catch {
      throw new ConfigurationError(name);
    }
  }
  if (!value) throw new ConfigurationError(name);
  return value;
}

/** Whether an optional secret was given. `secret` still refuses an invalid or duplicated one. */
export function hasSecret(name: string, env: Environment = process.env) {
  return !!env[name] || (!!env.APP_SECRETS_DIR && existsSync(join(env.APP_SECRETS_DIR, name)));
}

export function databaseUrl(name: string, env: Environment = process.env) {
  const value = secret(name, env);
  const url = z.url({ protocol: /^postgres(?:ql)?$/ }).safeParse(value);
  if (!url.success) throw new ConfigurationError(name);
  return value;
}

export function readAuthConfig(env: Environment = process.env) {
  const secretValue = secret("BETTER_AUTH_SECRET", env);
  if (secretValue.length < 32) throw new ConfigurationError("BETTER_AUTH_SECRET");
  const origin = z.url({ protocol: /^https$/ }).safeParse(env.FEITO_ORIGIN);
  if (!origin.success || new URL(origin.data).origin !== origin.data) {
    throw new ConfigurationError("FEITO_ORIGIN");
  }
  const clientIpHeader = env.AUTH_CLIENT_IP_HEADER?.toLowerCase() || undefined;
  if (clientIpHeader && !/^[a-z0-9-]+$/.test(clientIpHeader)) {
    throw new ConfigurationError("AUTH_CLIENT_IP_HEADER");
  }
  return { secret: secretValue, origin: origin.data, clientIpHeader };
}

export function readPortabilityConfig(env: Environment = process.env) {
  const previewSecret = secret("IMPORT_PREVIEW_SECRET", env);
  if (previewSecret.length < 32) throw new ConfigurationError("IMPORT_PREVIEW_SECRET");
  const size = env.IMPORT_MAX_BYTES || String(32 * 1024 * 1024);
  const maxBytes = Number(size);
  if (!/^[1-9]\d*$/.test(size) || maxBytes > 64 * 1024 * 1024) {
    throw new ConfigurationError("IMPORT_MAX_BYTES");
  }
  return { previewSecret, maxBytes };
}

const MiB = 1024 * 1024;

export function readAttachmentConfig(env: Environment = process.env) {
  // http://host:port/bucket
  const url = z.url({ protocol: /^https?$/ }).safeParse(env.ATTACHMENT_STORAGE_URL);
  if (!url.success || !/^https?:\/\/[^/?#@]+\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(url.data)) {
    throw new ConfigurationError("ATTACHMENT_STORAGE_URL");
  }
  const size = env.ATTACHMENT_MAX_BYTES || String(50 * MiB);
  const maxBytes = Number(size);
  if (!/^[1-9]\d*$/.test(size) || maxBytes > 200 * MiB) throw new ConfigurationError("ATTACHMENT_MAX_BYTES");
  return {
    storageUrl: url.data,
    region: env.ATTACHMENT_STORAGE_REGION || "garage",
    accessKey: secret("ATTACHMENT_ACCESS_KEY", env),
    secretKey: secret("ATTACHMENT_SECRET_KEY", env),
    maxBytes,
  };
}

const keyName = /^DATA_KEK_V([1-9]\d*)$/;

export function readKeyConfig(env: Environment = process.env) {
  const activeVersion = Number(env.DATA_KEK_ACTIVE_VERSION);
  if (!/^[1-9]\d*$/.test(env.DATA_KEK_ACTIVE_VERSION ?? "") || activeVersion > 2147483647) {
    throw new ConfigurationError("DATA_KEK_ACTIVE_VERSION");
  }

  const environmentKeys = Object.keys(env).filter((name) => keyName.test(name) && env[name]);
  let names = environmentKeys;
  if (env.APP_SECRETS_DIR) {
    if (environmentKeys.length) throw new ConfigurationError("DATA_KEK_V*");
    try {
      names = readdirSync(env.APP_SECRETS_DIR).filter((name) => keyName.test(name));
    } catch {
      throw new ConfigurationError("APP_SECRETS_DIR");
    }
  }

  const keys = new Map<number, Buffer>();
  const seen = new Set<string>();
  for (const name of names) {
    const version = Number(keyName.exec(name)![1]);
    const value = secret(name, env);
    const key = Buffer.from(value, "base64");
    if (version > 2147483647 || key.length !== 32 || key.toString("base64") !== value || seen.has(value)) {
      key.fill(0);
      throw new ConfigurationError(name);
    }
    seen.add(value);
    keys.set(version, key);
  }
  if (!keys.has(activeVersion)) throw new ConfigurationError(`DATA_KEK_V${activeVersion}`);
  return { activeVersion, keys };
}

export type AttachmentConfig = ReturnType<typeof readAttachmentConfig>;
export type AuthConfig = ReturnType<typeof readAuthConfig>;
export type KeyConfig = ReturnType<typeof readKeyConfig>;
