import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const composeFile = fileURLToPath(new URL("../../../../compose.prod.yaml", import.meta.url));

type Port = { host_ip?: string; published: string; target: number };
type Caddy = { ports: Port[]; environment: Record<string, string> };

describe("compose.prod.yaml", () => {
  let directory: string;
  let envFile: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "feito-compose-"));
    envFile = join(directory, "prod.env");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function caddy(overrides: Record<string, string> = {}): Caddy {
    const values = {
      FEITO_ORIGIN: "https://feito.example.org",
      BETTER_AUTH_SECRET: "a".repeat(64),
      IMPORT_PREVIEW_SECRET: "b".repeat(64),
      DATA_KEK_ACTIVE_VERSION: "1",
      DATA_KEK_V1: "c".repeat(44),
      POSTGRES_BOOTSTRAP_PASSWORD: "senha-bootstrap",
      POSTGRES_MIGRATOR_PASSWORD: "senha-migrator",
      POSTGRES_APP_PASSWORD: "senha-app",
      POSTGRES_AUTH_PASSWORD: "senha-auth",
      POSTGRES_IDENTITY_ADMIN_PASSWORD: "senha-admin",
      POSTGRES_BACKUP_PASSWORD: "senha-backup",
      GARAGE_RPC_SECRET: "segredo-rpc",
      ATTACHMENT_ACCESS_KEY: "GK1",
      ATTACHMENT_SECRET_KEY: "segredo-s3",
      ...overrides,
    };
    writeFileSync(envFile, `${Object.entries(values).map(([key, value]) => `${key}='${value}'`).join("\n")}\n`);
    // Sem herdar variáveis do shell, o resultado depende só do arquivo de ambiente.
    const result = spawnSync("docker", ["compose", "-f", composeFile, "--env-file", envFile, "config", "--format", "json"], {
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? directory },
    });
    expect(result.stderr).not.toMatch(/error/i);
    expect(result.status).toBe(0);
    return (JSON.parse(result.stdout) as { services: { caddy: Caddy } }).services.caddy;
  }

  it("publica o Caddy nas portas 80 e 443 de todas as interfaces por padrão", () => {
    const { ports, environment } = caddy();

    expect(ports).toEqual([
      expect.objectContaining({ host_ip: "0.0.0.0", published: "80", target: 80 }),
      expect.objectContaining({ host_ip: "0.0.0.0", published: "443", target: 443 }),
    ]);
    expect(environment.FEITO_CADDY_TLS).toBe("");
    expect(environment.FEITO_TRUSTED_PROXIES).toBe("");
  });

  it("atrás de outro proxy, escuta só no loopback, em portas próprias", () => {
    const { ports, environment } = caddy({
      FEITO_BIND: "127.0.0.1",
      FEITO_HTTP_PORT: "3080",
      FEITO_HTTPS_PORT: "3443",
      FEITO_CADDY_TLS: "local_certs",
      FEITO_TRUSTED_PROXIES: "private_ranges",
    });

    expect(ports).toEqual([
      expect.objectContaining({ host_ip: "127.0.0.1", published: "3080", target: 80 }),
      expect.objectContaining({ host_ip: "127.0.0.1", published: "3443", target: 3443 }),
    ]);
    expect(environment).toMatchObject({
      FEITO_HTTPS_PORT: "3443",
      FEITO_CADDY_TLS: "local_certs",
      FEITO_TRUSTED_PROXIES: "private_ranges",
    });
  });
});
