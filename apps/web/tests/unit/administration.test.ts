import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectiveLimits, type AdminAccount, type AdminEvent, type LimitGroup } from "@feito/core/admin";
import {
  accountEventText, accountsOver, backupLate, historyText, installationProblems, limitsSentence, overridesText, usedPercent,
} from "@feito/ui/client/admin";
import { setLocale } from "@feito/ui/client/locale";
import { newestRelease } from "@/server/services/installation";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const group: LimitGroup = { id: "g1", name: null, isDefault: true, attachments: true, storageBytes: 5 * GB, fileBytes: null, mcp: true, publicLinks: true };
const account = (email: string, bytes: number, more: Partial<AdminAccount> = {}): AdminAccount => ({
  id: email, email, enabled: true, admin: false, groupId: "g1", overrides: {}, createdAt: "2026-08-03T14:00:00.000Z", createdBy: null,
  lastSeenAt: null, usage: { bytes, attachments: 1, publicLinks: 0 }, ...more,
});
const event = (action: AdminEvent["action"], details: AdminEvent["details"] = {}): AdminEvent =>
  ({ id: 1, at: "2026-12-12T12:41:00.000Z", actorKind: "account", actor: "marina@example.org", action, target: "rafael@example.org", details });

describe("textos e contas da administração", () => {
  beforeEach(async () => {
    vi.stubGlobal("window", {});
    await setLocale("pt-BR");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a exceção vale sobre o grupo, e nada passa do máximo do servidor", () => {
    expect(effectiveLimits(group, {}, 50 * MB)).toMatchObject({ storageBytes: 5 * GB, fileBytes: 50 * MB });
    expect(effectiveLimits(group, { storageBytes: null, fileBytes: 200 * MB, mcp: false }, 50 * MB))
      .toMatchObject({ storageBytes: null, fileBytes: 50 * MB, mcp: false, publicLinks: true });
  });

  it("descreve o grupo e só o que a conta tem de diferente", () => {
    expect(limitsSentence(group, 50 * MB)).toBe("5 GB, 50 MB por arquivo, MCP e links públicos.");
    expect(overridesText(group, account("a@example.org", 0))).toBeUndefined();
    expect(overridesText(group, account("a@example.org", 0, { overrides: { storageBytes: 10 * GB } })))
      .toBe("Espaço total de 10 GB, em vez dos 5 GB do grupo.");
  });

  it("aponta quem passa do novo limite, menos quem tem espaço próprio", () => {
    const list = [
      account("beatriz@example.org", 4.9 * GB), account("helena@example.org", 300 * MB),
      account("rafael@example.org", 3 * GB, { overrides: { storageBytes: 10 * GB } }), account("outra@example.org", 4 * GB, { groupId: "g2" }),
    ];
    expect(JSON.stringify(accountsOver(list, group, 2 * GB))).toContain("beatriz@example.org");
    expect(JSON.stringify(accountsOver(list, group, 2 * GB))).not.toMatch(/helena|outra/);
    expect(usedPercent(4.9 * GB, 5 * GB)).toBe(98);
  });

  it("conta o que aconteceu na página da conta e no histórico", () => {
    const limits = event("account.limits", { change: { limit: "storageBytes", from: 5 * GB, to: 10 * GB } });
    expect(accountEventText(limits)).toBe("Espaço total passou de 5 GB para 10 GB");
    expect(historyText(limits)).toBe("Espaço de rafael@example.org: de 5 GB para 10 GB");
  });

  it("o backup atrasa depois de dois dias, e quem nunca ligou o serviço não tem problema", () => {
    vi.useFakeTimers({ now: new Date("2026-12-21T12:00:00.000Z") });
    expect(backupLate("2026-12-20T06:00:00.000Z")).toBe(false);
    expect(backupLate("2026-12-18T06:00:00.000Z")).toBe(true);
    expect(installationProblems({ storage: true, backupAt: null })).toBe(0);
    expect(installationProblems({ storage: false, backupAt: "2026-12-18T06:00:00.000Z" })).toBe(2);
  });
});

it("só oferece versões do servidor, e a uma instalação estável só as estáveis", () => {
  const release = (tag_name: string, more = {}) => ({ tag_name, html_url: `https://example.org/${tag_name}`, ...more });
  const list = [release("desktop-updater"), release("v1.9.0"), release("v1.10.0"), release("v2.0.0-beta.1", { prerelease: true }), release("v3.0.0", { draft: true })];
  expect(newestRelease(list, "1.8.0")?.version).toBe("1.10.0");
  expect(newestRelease(list, "2.0.0-beta.0")?.version).toBe("2.0.0-beta.1");
  expect(newestRelease([], "1.8.0")).toBeUndefined();
});
