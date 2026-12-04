import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const composeFile = fileURLToPath(new URL("../../../../compose.prod.tunnel.yaml", import.meta.url));
const origin = "https://feito.example.org";

type Volume = { type: string; source: string; target: string };
type Service = {
  image: string;
  platform?: string;
  ports?: unknown[];
  networks?: Record<string, unknown>;
  network_mode?: string;
  environment: Record<string, string>;
  volumes?: Volume[];
  depends_on?: Record<string, { condition: string }>;
};

describe("compose.prod.tunnel.yaml", () => {
  let directory: string;
  let envFile: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "feito-compose-"));
    envFile = join(directory, "prod.env");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function writeEnv(overrides: Record<string, string | undefined> = {}) {
    const values: Record<string, string | undefined> = {
      FEITO_ORIGIN: origin,
      BETTER_AUTH_SECRET: "a".repeat(64),
      IMPORT_PREVIEW_SECRET: "b".repeat(64),
      DATA_KEK_ACTIVE_VERSION: "1",
      DATA_KEK_V1: "c".repeat(44),
      CLOUDFLARE_TUNNEL_TOKEN: "token-de-teste",
      POSTGRES_BOOTSTRAP_PASSWORD: "senha-bootstrap",
      POSTGRES_MIGRATOR_PASSWORD: "senha-migrator",
      POSTGRES_APP_PASSWORD: "senha-app",
      POSTGRES_AUTH_PASSWORD: "senha-auth",
      POSTGRES_IDENTITY_ADMIN_PASSWORD: "senha-admin",
      // O new-env.sh também grava URLs para execução no host; o Compose não deve usá-las.
      DOMAIN_DATABASE_URL: "postgresql://feito_app:x@127.0.0.1:5432/feito",
      ...overrides,
    };
    const lines = Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${key}='${value}'`);
    writeFileSync(envFile, `${lines.join("\n")}\n`);
  }

  function config(profiles = ["tools"]) {
    // Sem herdar variáveis do shell, o resultado depende só do arquivo de ambiente.
    return spawnSync(
      "docker",
      ["compose", "-f", composeFile, "--env-file", envFile, ...profiles.flatMap((name) => ["--profile", name]), "config", "--format", "json"],
      { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? directory } },
    );
  }

  function project(profiles?: string[]) {
    const result = config(profiles);
    expect(result.stderr).not.toMatch(/error/i);
    expect(result.status).toBe(0);
    return JSON.parse(result.stdout) as { name: string; services: Record<string, Service> };
  }

  const services = () => project().services;

  it("coloca o cloudflared na mesma rede do app e não publica portas no host", () => {
    writeEnv();
    const { postgres, app, cloudflared, migrate, cli } = services();

    // O 502 vinha de uma Service URL em 127.0.0.1, que dentro de um contêiner aponta para ele mesmo.
    for (const service of [postgres, app, cloudflared, migrate, cli]) {
      expect(service.ports ?? []).toEqual([]);
      expect(service.network_mode).toBeUndefined();
    }
    expect(Object.keys(cloudflared.networks ?? {})).toEqual(Object.keys(app.networks ?? {}));
    expect(cloudflared.depends_on).toEqual({ app: expect.objectContaining({ condition: "service_healthy" }) });
    expect(cloudflared.environment.TUNNEL_TOKEN).toBe("token-de-teste");
    expect(cloudflared.image).toMatch(/^cloudflare\/cloudflared:\d{4}\.\d+\.\d+$/);
  });

  it("mantém o domínio público e confia apenas no IP informado pela Cloudflare", () => {
    writeEnv();
    const { app } = services();

    expect(app.environment.FEITO_ORIGIN).toBe(origin);
    expect(app.environment.AUTH_CLIENT_IP_HEADER).toBe("cf-connecting-ip");
    expect(app.image).toBe("ghcr.io/danilo-alm/feito:latest");
    expect(app.platform).toBe("linux/amd64");
  });

  it("usa o PostgreSQL interno e o mesmo volume do compose.prod.yaml", () => {
    writeEnv();
    const { name, services: { postgres, app, migrate, cli, caddy } } = project();

    expect(name).toBe("feito");
    expect(caddy).toBeUndefined();
    expect(postgres.image).toBe("postgres:18");
    expect(postgres.volumes).toContainEqual(
      expect.objectContaining({ type: "volume", source: "pgdata", target: "/var/lib/postgresql" }),
    );
    expect(migrate.depends_on).toEqual({ postgres: expect.objectContaining({ condition: "service_healthy" }) });
    expect(app.depends_on).toEqual({
      migrate: expect.objectContaining({ condition: "service_completed_successfully" }),
    });
    expect(migrate.image).toBe("ghcr.io/danilo-alm/feito-tools:latest");
    expect(cli.image).toBe(migrate.image);
    expect(migrate.environment.MIGRATION_DATABASE_URL).toBe("postgresql://feito_migrator:senha-migrator@postgres:5432/feito");
    expect(app.environment.DOMAIN_DATABASE_URL).toBe("postgresql://feito_app:senha-app@postgres:5432/feito");
    expect(app.environment.AUTH_DATABASE_URL).toBe("postgresql://feito_auth:senha-auth@postgres:5432/feito");
    expect(cli.environment.IDENTITY_ADMIN_DATABASE_URL).toBe(
      "postgresql://feito_identity_admin:senha-admin@postgres:5432/feito",
    );
  });

  it("liga o Garage pelo perfil do arquivo de ambiente, só na rede interna", () => {
    writeEnv({
      COMPOSE_PROFILES: "attachments", GARAGE_RPC_SECRET: "segredo-rpc",
      ATTACHMENT_ACCESS_KEY: "GK1", ATTACHMENT_SECRET_KEY: "segredo-s3",
      // Também vem do new-env.sh, para execução no host.
      ATTACHMENT_STORAGE_URL: "http://127.0.0.1:3900/feito-attachments",
    });
    const { garage, app, migrate } = project([]).services;

    expect(garage.image).toMatch(/^dxflrs\/garage:v\d+\.\d+\.\d+$/);
    expect(garage.ports ?? []).toEqual([]);
    expect(Object.keys(garage.networks ?? {})).toEqual(Object.keys(app.networks ?? {}));
    expect(garage.volumes).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "volume", source: "garage-meta", target: "/var/lib/garage/meta" }),
      expect.objectContaining({ type: "volume", source: "garage-data", target: "/var/lib/garage/data" }),
    ]));
    expect(app.environment).toMatchObject({
      ATTACHMENT_STORAGE_URL: "http://garage:3900/feito-attachments", ATTACHMENT_ACCESS_KEY: "GK1", ATTACHMENT_SECRET_KEY: "segredo-s3",
    });
    expect(garage.environment.GARAGE_DEFAULT_SECRET_KEY).toBe("segredo-s3");
    expect(migrate.environment.ATTACHMENT_SECRET_KEY).toBeUndefined();
  });

  it("sobe sem anexos quando o arquivo de ambiente é anterior a eles", () => {
    writeEnv();
    const { garage, app } = project([]).services;

    expect(garage).toBeUndefined();
    expect(app.environment.ATTACHMENT_STORAGE_URL).toBe("");
  });

  it.each(["CLOUDFLARE_TUNNEL_TOKEN", "FEITO_ORIGIN", "POSTGRES_APP_PASSWORD"])(
    "recusa subir sem %s",
    (name) => {
      writeEnv({ [name]: undefined });
      const result = config();

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(name);
    },
  );
});
