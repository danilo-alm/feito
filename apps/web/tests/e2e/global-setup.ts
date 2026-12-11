import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { request, type FullConfig, type TestInfo } from "@playwright/test";

// Contas e sessões de teste ficam fora do Git e são recriadas a cada execução.
export const AUTH_DIR = join(process.cwd(), "tests", "e2e", ".auth");
export const ACCOUNTS_FILE = join(AUTH_DIR, "accounts.json");
export const sessionFile = (name: string) => join(AUTH_DIR, `state-${name}.json`);

// Cada worker de cada perfil tem a própria conta, para que os arquivos rodem em paralelo sem dividir dados.
const accountKey = (project: string, worker: number) => `${project}-${worker}`;
export const workerAccount = (info: Pick<TestInfo, "project" | "parallelIndex">) =>
  accountKey(info.project.name, info.parallelIndex);

const run = promisify(execFile);

async function create(email: string, password: string) {
  await run(process.execPath, ["--conditions=react-server", "--import=tsx", "tests/e2e/create-account.ts", email], {
    env: { ...process.env, FEITO_E2E_PASSWORD: password },
  });
}

async function activate(base: string, name: string, email: string, provisional: string, password: string) {
  const client = await request.newContext({
    baseURL: base, extraHTTPHeaders: { Origin: new URL(base).origin },
  });
  try {
    const login = await client.post("/api/v1/auth/login", { data: { email, password: provisional } });
    if (!login.ok()) throw new Error(`Login de preparação falhou: ${login.status()}`);
    const change = await client.post("/api/v1/auth/password", {
      data: { currentPassword: provisional, newPassword: password },
    });
    if (change.status() !== 204) throw new Error(`Troca de senha de preparação falhou: ${change.status()}`);
    // Existing interaction scenarios explicitly exercise Portuguese.
    const preferences = await client.patch("/api/v1/preferences", { data: { locale: "pt-BR" } });
    if (!preferences.ok()) throw new Error(`Preferências de preparação falharam: ${preferences.status()}`);
    writeFileSync(sessionFile(name), JSON.stringify(await client.storageState()), { mode: 0o600 });
  } finally {
    await client.dispose();
  }
}

export default async function globalSetup(config: FullConfig) {
  const base = process.env.FEITO_E2E_URL ?? "https://127.0.0.1:3100";
  const secret = () => randomBytes(18).toString("base64url");
  const fresh = { email: `novo-${randomUUID()}@feito.test`, password: secret() };
  const pending = config.projects.flatMap(({ name }) => Array.from({ length: config.workers }, (_, worker) => ({
    name: accountKey(name, worker), email: `${name}-${randomUUID()}@feito.test`, provisional: secret(), password: secret(),
  })));
  rmSync(AUTH_DIR, { recursive: true, force: true });
  mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
  await Promise.all([fresh, ...pending.map(({ email, provisional: password }) => ({ email, password }))]
    .map(({ email, password }) => create(email, password)));
  // O servidor aceita poucos logins simultâneos, então a ativação segue uma conta por vez.
  const active: Record<string, { email: string; password: string }> = {};
  for (const { name, email, provisional, password } of pending) {
    await activate(base, name, email, provisional, password);
    active[name] = { email, password };
  }
  writeFileSync(ACCOUNTS_FILE, JSON.stringify({ fresh, active }), { mode: 0o600 });
}
