import "server-only";
import { createHmac } from "node:crypto";
import { userInfo } from "node:os";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import pino from "pino";
import { languages } from "@feito/core/domain/languages";
import type { InitialPreferences } from "@feito/core/domain/preferences";
import { deviceTimezone, fold, listZones, zoneKey } from "@feito/core/domain/timezones";
import { preferences } from "@feito/core/validation/preferences";
import { email as canonicalEmail } from "@/validation/account";
import { readAuthConfig } from "@/server/crypto/config";
import { connectDatabase } from "@/server/db/client";
import { ApiError } from "@/server/errors";
import { administerAccount, createAccount, listAccounts, type AccountAction } from "@/server/services/admin";
import { select } from "./select";

const commands = [
  "account:create", "account:list", "account:reset-password", "account:revoke-sessions",
  "account:disable", "account:enable",
] as const;
type Command = typeof commands[number];
const audit = pino({ base: null }, process.stderr);

function usage() {
  process.stderr.write(`Uso: pnpm admin <${commands.join(" | ")}> [--email endereço]\n`
    + "account:create também aceita --language idioma e --timezone fuso. Sem eles, o comando mostra as opções.\n");
}

function requireTerminal() {
  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    throw new ApiError(400, "TTY_REQUIRED", "Execute o comando em um terminal interativo.");
  }
}

async function choose<Value extends string>(title: string, options: Parameters<typeof select<Value>>[0]["options"], initial?: Value) {
  requireTerminal();
  const value = await select({ title, options, initial, input: process.stdin, output: process.stderr });
  if (value === undefined) throw new ApiError(400, "CANCELLED", "Operação cancelada.");
  return value;
}

async function chooseInitial({ locale, timezone }: Partial<InitialPreferences>): Promise<InitialPreferences> {
  locale ??= await choose("Idioma", languages.map(({ value, label }) => ({ value, label, detail: value, search: fold(`${label} ${value}`) })));
  if (!timezone) {
    const zones = listZones("pt-BR");
    const device = deviceTimezone();
    timezone = await choose("Fuso horário", zones.map((zone) => ({
      value: zone.id, label: zone.city, detail: [zone.offsetLabel, zone.region, zone.name].filter(Boolean).join(" · "), search: zone.haystack,
    })), zones.find(({ id }) => device && zoneKey(id) === zoneKey(device))?.id);
  }
  return { locale, timezone };
}

function promptPassword() {
  requireTerminal();
  const silent = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 });
  process.stderr.write("Senha provisória: ");
  return new Promise<string>((resolve, reject) => {
    terminal.once("close", () => {
      process.stderr.write("\n");
      reject(new ApiError(400, "CANCELLED", "Operação cancelada."));
    });
    terminal.once("SIGINT", () => terminal.close());
    terminal.question("", (answer) => {
      resolve(answer);
      terminal.close();
    });
  });
}

async function main() {
  const options = { email: { type: "string" }, language: { type: "string" }, timezone: { type: "string" } } as const;
  const parse = () => parseArgs({ allowPositionals: true, options });
  let args: ReturnType<typeof parse>;
  try {
    args = parse();
  } catch {
    usage();
    return 1;
  }

  const action = commands.find((command) => command === args.positionals[0]);
  const email = canonicalEmail.safeParse(args.values.email);
  if (!action || args.positionals.length !== 1 ||
      (action === "account:list" ? args.values.email !== undefined : !email.success)) {
    usage();
    return 1;
  }

  const { language, timezone } = args.values;
  if (action !== "account:create" && (language !== undefined || timezone !== undefined)) {
    usage();
    return 1;
  }
  const locale = languages.find(({ value }) => value === language)?.value;
  if (language !== undefined && !locale) {
    process.stderr.write(`Idioma inválido. Use um destes: ${languages.map(({ value }) => value).join(", ")}.\n`);
    return 1;
  }
  if (timezone !== undefined && !preferences.shape.timezone.safeParse(timezone).success) {
    process.stderr.write("Fuso horário inválido. Use um nome como America/Sao_Paulo ou omita --timezone para escolher na lista.\n");
    return 1;
  }

  return runCommand(action, email.data, { locale, timezone });
}

async function runCommand(action: Command, email?: string, chosen: Partial<InitialPreferences> = {}) {
  const operator = userInfo().username;
  let targetRef: string | undefined;
  let targetId: string | undefined;
  let close: (() => Promise<void>) | undefined;
  try {
    const config = readAuthConfig();
    if (email) targetRef = createHmac("sha256", config.secret).update(`audit:${email}`).digest("hex");
    const connection = connectDatabase("IDENTITY_ADMIN_DATABASE_URL", 1);
    close = connection.close;
    const store = { db: connection.db, config };

    if (action === "account:list") {
      // Explicit CLI output for the operator. Pino audit entries contain no email.
      for (const row of await listAccounts(store)) {
        process.stdout.write(`${row.email}\t${row.enabled ? "ativa" : "desativada"}\t${row.createdAt.toISOString()}\n`);
      }
    } else if (action === "account:create") {
      const initial = await chooseInitial(chosen);
      targetId = await createAccount(store, email!, await promptPassword(), initial);
    } else {
      const password = action === "account:reset-password" ? await promptPassword() : undefined;
      targetId = await administerAccount(store, action as AccountAction, email!, password);
    }

    audit.info({ operation: action, operator, targetId, result: "ok" });
    return 0;
  } catch (error) {
    const known = error instanceof ApiError;
    audit.warn({ operation: action, operator, targetRef, result: "failed", code: known ? error.code : "ADMIN_ERROR" });
    process.stderr.write(`${known ? error.message : "Não foi possível executar o comando administrativo."}\n`);
    return 1;
  } finally {
    await close?.();
  }
}

main().then((status) => {
  process.exitCode = status;
}).catch(() => {
  process.stderr.write("Não foi possível executar o comando administrativo.\n");
  process.exitCode = 1;
});
