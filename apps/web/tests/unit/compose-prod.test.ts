import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const composeFile = fileURLToPath(new URL("../../../../compose.prod.yaml", import.meta.url));
const metricsCaddyfile = fileURLToPath(new URL("../../../../docker/metrics.Caddyfile", import.meta.url));

type Port = { host_ip?: string; published: string; target: number };
type Networks = Record<string, { aliases?: string[] } | null>;
type Caddy = { ports: Port[]; environment: Record<string, string>; networks?: Networks };
type Service = { image: string; networks?: Networks; environment?: Record<string, string> };
type Services = Record<string, Service> & { caddy: Caddy };
type Project = { services: Services; networks: Record<string, { name: string; external?: boolean }> };

describe("compose.prod.yaml", () => {
  let directory: string;
  let envFile: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "feito-compose-"));
    envFile = join(directory, "prod.env");
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function project(overrides: Record<string, string> = {}): Project {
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
    return JSON.parse(result.stdout) as Project;
  }

  const services = (overrides: Record<string, string> = {}) => project(overrides).services;

  const caddy = (overrides: Record<string, string> = {}) => services(overrides).caddy;

  it("publica o Caddy nas portas 80 e 443 de todas as interfaces por padrão", () => {
    const { ports, environment } = caddy();

    expect(ports).toEqual([
      expect.objectContaining({ published: "80", target: 80 }),
      expect.objectContaining({ published: "443", target: 443 }),
    ]);
    expect(ports.every((port) => !port.host_ip || port.host_ip === "0.0.0.0")).toBe(true);
    expect(environment.FEITO_CADDY_SITE).toBe("site");
  });

  it("atrás de outro proxy, publica só HTTP no loopback, na porta escolhida", () => {
    const { ports, environment } = caddy({ FEITO_PROXY_PORT: "3000" });

    expect(ports).toEqual([expect.objectContaining({ host_ip: "127.0.0.1", published: "3000", target: 3000 })]);
    expect(environment.FEITO_CADDY_SITE).toBe("site-behind-proxy");
  });

  it("publica o PostgreSQL só no loopback, na 5434 ou na porta escolhida", () => {
    const published = (overrides: Record<string, string> = {}) =>
      (services(overrides).postgres as Service & { ports: Port[] }).ports;

    expect(published()).toEqual([expect.objectContaining({ host_ip: "127.0.0.1", published: "5434", target: 5432 })]);
    // O POSTGRES_PORT do new-env.sh é do desenvolvimento e não muda a porta de produção.
    expect(published({ POSTGRES_PORT: "5432" })).toEqual([expect.objectContaining({ published: "5434" })]);
    expect(published({ POSTGRES_HOST_PORT: "6543" })).toEqual([
      expect.objectContaining({ host_ip: "127.0.0.1", published: "6543" }),
    ]);
  });

  it("usa latest por padrão e fixa todas as imagens do Feito em FEITO_VERSION", () => {
    const images = (overrides?: Record<string, string>) => {
      const { app, migrate, backup } = services(overrides);
      return [app.image, migrate.image, backup?.image].filter(Boolean);
    };

    expect(images()).toEqual(["ghcr.io/danilo-alm/feito:latest", "ghcr.io/danilo-alm/feito-tools:latest"]);
    expect(images({ FEITO_VERSION: "0.14.0-beta" })).toEqual([
      "ghcr.io/danilo-alm/feito:0.14.0-beta",
      "ghcr.io/danilo-alm/feito-tools:0.14.0-beta",
    ]);
  });

  it("sem o perfil metrics, nenhum serviço usa a rede compartilhada de métricas", () => {
    const { services: all, networks } = project();

    expect(Object.keys(all)).not.toEqual(expect.arrayContaining(["metrics-gateway"]));
    expect(Object.keys(networks)).toEqual(["default"]);
    expect(all.app.environment?.FEITO_METRICS_PORT).toBe("9464");
  });

  it("com o perfil metrics, só o gateway entra na rede compartilhada, com o alias feito-metrics", () => {
    const metrics = (overrides: Record<string, string> = {}) =>
      project({ COMPOSE_PROFILES: "metrics", POSTGRES_MONITORING_PASSWORD: "senha-monitoring", ...overrides });
    const { services: all, networks } = metrics();

    expect(all["postgres-exporter"].environment?.DATA_SOURCE_USER).toBe("feito_monitoring");
    expect(networks.metrics).toEqual(expect.objectContaining({ name: "metrics", external: true }));
    expect(all["metrics-gateway"].networks?.metrics).toEqual({ aliases: ["feito-metrics"] });
    const shared = Object.entries(all).filter(([, service]) => service.networks && "metrics" in service.networks);
    expect(shared.map(([name]) => name)).toEqual(["metrics-gateway"]);
    expect(metrics({ FEITO_METRICS_NETWORK: "observabilidade" }).networks.metrics.name).toBe("observabilidade");
  });

  it("o gateway chama cada componente por um alias feito-* da rede interna", () => {
    const { services: all } = project({ COMPOSE_PROFILES: "metrics", POSTGRES_MONITORING_PASSWORD: "senha-monitoring" });
    // A rede compartilhada pode ter nomes genéricos de outros projetos (caddy, app), e o DNS do
    // Docker escolhe entre as redes do contêiner pela ordem alfabética dos nomes.
    const internal = new Set(Object.values(all).flatMap((service) => service.networks?.default?.aliases ?? []));
    const upstreams = [...readFileSync(metricsCaddyfile, "utf8").matchAll(/reverse_proxy (\S+):\d+/g)].map(([, host]) => host);

    expect(upstreams).toEqual(["feito-app", "feito-caddy", "feito-garage", "feito-postgres-exporter"]);
    for (const host of upstreams) expect(internal).toContain(host);
  });
});
