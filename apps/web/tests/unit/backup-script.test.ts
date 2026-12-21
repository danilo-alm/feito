import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../../../docker/backup/feito-backup.sh", import.meta.url));

describe("feito-backup run", () => {
  let directory: string;
  let state: string;
  let pings: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "feito-backup-"));
    state = join(directory, "state");
    pings = join(directory, "pings");
    const bin = join(directory, "bin");
    mkdirSync(state);
    mkdirSync(bin);
    // restic, rclone e pg_dump falsos: só o rclone pode falhar, sob comando do teste.
    const stub = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    stub("restic", "exit 0");
    stub("pg_dump", "exit 0");
    stub("psql", `printf '%s\\n' "$*" >> "${join(directory, "psql")}"; exit "\${PSQL_STATUS:-0}"`);
    stub("rclone", 'exit "${RCLONE_STATUS:-0}"');
    stub("curl", `for last; do :; done; echo "$last" >> "${pings}"; exit "\${CURL_STATUS:-0}"`);
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function run(env: Record<string, string> = {}) {
    const result = spawnSync("bash", [script, "run"], {
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        PATH: `${join(directory, "bin")}:${process.env.PATH ?? ""}`,
        FEITO_BACKUP_STATE_DIR: state,
        BACKUP_S3_URL: "https://conta.r2.cloudflarestorage.com/feito-backup",
        BACKUP_S3_ACCESS_KEY: "chave-r2",
        BACKUP_S3_SECRET_KEY: "segredo-r2",
        RESTIC_PASSWORD: "senha-restic",
        GARAGE_URL: "http://garage:3900/feito-attachments",
        GARAGE_ACCESS_KEY: "GK2",
        GARAGE_SECRET_KEY: "segredo-leitura",
        PGHOST: "postgres",
        PGUSER: "feito_backup",
        PGPASSWORD: "senha-backup",
        PGDATABASE: "feito",
        ...env,
      },
    });
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      pings: existsSync(pings) ? readFileSync(pings, "utf8").trim().split("\n") : [],
      succeeded: existsSync(join(state, "last-success")),
      recorded: existsSync(join(directory, "psql")) && readFileSync(join(directory, "psql"), "utf8").includes("identity.backup_status"),
    };
  }

  it("não avisa ninguém sem BACKUP_PING_URL", () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(result.succeeded).toBe(true);
    expect(result.pings).toEqual([]);
  });

  it("registra no banco quando terminou, só depois de dar certo, e não falha por causa do registro", () => {
    expect(run().recorded).toBe(true);
    rmSync(join(directory, "psql"));
    expect(run({ RCLONE_STATUS: "1" }).recorded).toBe(false);
    const result = run({ PSQL_STATUS: "1" });
    expect(result.status).toBe(0);
    expect(result.output).toContain("Could not record the backup");
  });

  it("avisa o início e o sucesso no formato do healthchecks.io, sem a URL no log", () => {
    const result = run({ BACKUP_PING_URL: "https://hc-ping.com/token-secreto/" });

    expect(result.status).toBe(0);
    expect(result.pings).toEqual(["https://hc-ping.com/token-secreto/start", "https://hc-ping.com/token-secreto/"]);
    expect(result.output).not.toContain("token-secreto");
  });

  it("avisa a falha e interrompe o backup no primeiro erro", () => {
    const result = run({ BACKUP_PING_URL: "https://hc-ping.com/token-secreto", RCLONE_STATUS: "1" });

    expect(result.status).not.toBe(0);
    expect(result.succeeded).toBe(false);
    expect(result.pings).toEqual(["https://hc-ping.com/token-secreto/start", "https://hc-ping.com/token-secreto/fail"]);
  });

  it("com query string, como o push do Uptime Kuma, envia só o sucesso", () => {
    const url = "https://kuma.example.org/api/push/token-secreto?status=up&msg=OK";
    const result = run({ BACKUP_PING_URL: url });

    expect(result.status).toBe(0);
    expect(result.pings).toEqual([url]);
  });

  it("conclui o backup mesmo com o monitor fora do ar", () => {
    const result = run({ BACKUP_PING_URL: "https://hc-ping.com/token-secreto", CURL_STATUS: "7" });

    expect(result.status).toBe(0);
    expect(result.succeeded).toBe(true);
    expect(result.output).toContain("Could not reach the monitor (start).");
    expect(result.output).toContain("Could not reach the monitor.");
    expect(result.output).not.toContain("token-secreto");
  });
});
