import { describe, expect, it } from "vitest";
import { incompatibleServer, protocolCompatibility, readServerVersion, syncProtocol } from "@feito/core/domain/protocol";

describe("protocolo de sincronização", () => {
  it.each([
    [{ oldest: 1, current: 1 }, { oldest: 1, current: 1 }, { status: "compatible" }],
    // Um servidor à frente atende os apps que ainda aceita.
    [{ oldest: 1, current: 2 }, { oldest: 1, current: 5 }, { status: "compatible" }],
    [{ oldest: 1, current: 2 }, { oldest: 2, current: 5 }, { status: "compatible" }],
    [{ oldest: 1, current: 2 }, { oldest: 3, current: 5 }, { status: "incompatible", update: "app" }],
    // Um app à frente sincroniza enquanto ainda aceita o protocolo do servidor.
    [{ oldest: 1, current: 3 }, { oldest: 1, current: 2 }, { status: "server-behind" }],
    [{ oldest: 3, current: 3 }, { oldest: 1, current: 2 }, { status: "incompatible", update: "server" }],
  ] as const)("app %j com servidor %j", (app, server, expected) => {
    expect(protocolCompatibility(server, app)).toEqual(expected);
  });

  it("não depende das versões do app e do servidor", () => {
    expect(readServerVersion("7.2.0", { status: "ok", version: "1.4.0", protocol: syncProtocol }))
      .toEqual({ app: "7.2.0", server: "1.4.0", protocol: syncProtocol, compatibility: { status: "compatible" } });
  });

  it("entende o servidor 1.0, que ainda não informava o protocolo", () => {
    expect(readServerVersion("1.1.0", { status: "ok", version: "1.0.0" }).protocol).toEqual({ oldest: 1, current: 1 });
  });

  it.each([
    [null], [{ status: "ok" }], [{ version: "0.17.0-beta" }], [{ version: "1.1.0" }], [{ version: "1.1.0", protocol: 2 }],
    [{ version: "1.1.0", protocol: { oldest: 3, current: 2 } }], [{ version: "1.0.0", protocol: { oldest: 0, current: "1" } }],
  ])("pede para atualizar o servidor quando a resposta não traz um protocolo legível: %j", (health) => {
    expect(readServerVersion("1.1.0", health)).toMatchObject({ protocol: null, compatibility: { status: "incompatible", update: "server" } });
  });

  it("explica qual lado atualizar", () => {
    const version = { app: "1.1.0", server: "2.0.0", protocol: null };
    expect(incompatibleServer({ ...version, compatibility: { status: "incompatible", update: "app" } })).toContain("Atualize este app");
    expect(incompatibleServer({ ...version, compatibility: { status: "incompatible", update: "server" } })).toContain("Atualize o Feito no servidor");
    expect(incompatibleServer({ ...version, compatibility: { status: "server-behind" } })).toBeUndefined();
  });
});
