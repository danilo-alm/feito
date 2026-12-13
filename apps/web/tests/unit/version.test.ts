import { describe, expect, it } from "vitest";
import { parseVersion, versionChange, versionCompatibility } from "@feito/core/domain/version";

describe("versões do app e do servidor", () => {
  it("lê versões semver com pré-lançamento e metadados", () => {
    expect(parseVersion("0.9.0-beta")).toEqual({ major: 0, minor: 9, patch: 0, prerelease: "beta" });
    expect(parseVersion("1.12.3")).toEqual({ major: 1, minor: 12, patch: 3, prerelease: null });
    expect(parseVersion("2.0.0-rc.1+build.5")).toEqual({ major: 2, minor: 0, patch: 0, prerelease: "rc.1" });
    for (const input of ["", "1.0", "v1.0.0", "01.0.0", "1.0.0-", "1.0.0-beta..1", "1.0.0-01", " 1.0.0", "1.0.0\n", "9007199254740993.0.0"]) {
      expect(parseVersion(input), input).toBeNull();
    }
  });

  it.each([
    ["1.4.0", "1.4.0", { status: "compatible" }],
    ["1.4.2", "1.4.0", { status: "compatible" }],
    ["1.4.0", "1.6.1", { status: "compatible" }],
    ["1.4.0", "1.3.9", { status: "server-behind" }],
    ["2.0.0", "1.9.0", { status: "incompatible", update: "server" }],
    ["1.9.0", "2.0.0", { status: "incompatible", update: "app" }],
    ["0.9.0", "0.9.0", { status: "compatible" }],
    ["0.9.0", "0.9.3", { status: "compatible" }],
    ["0.9.2", "0.9.1", { status: "compatible" }],
    ["0.10.0", "0.9.5", { status: "server-behind" }],
    ["0.9.5", "0.10.0", { status: "compatible" }],
    ["1.0.0", "0.9.0", { status: "incompatible", update: "server" }],
    ["0.9.0", "1.0.0", { status: "incompatible", update: "app" }],
    // Pré-lançamento e metadados não contam.
    ["0.9.0-beta", "0.9.0", { status: "compatible" }],
    ["0.9.0", "0.9.0-beta", { status: "compatible" }],
    ["0.9.1-beta", "0.9.0-beta+abc", { status: "compatible" }],
    ["0.9.0-beta", "0.10.0-beta", { status: "compatible" }],
  ] as const)("app %s com servidor %s", (app, server, expected) => {
    expect(versionCompatibility(app, server)).toEqual(expected);
  });

  it("pede para atualizar o servidor quando ele não informa uma versão legível", () => {
    expect(versionCompatibility("0.9.0-beta", null)).toEqual({ status: "incompatible", update: "server" });
    expect(versionCompatibility("0.9.0-beta", "desconhecida")).toEqual({ status: "incompatible", update: "server" });
  });

  it("recusa uma versão do app inválida", () => {
    expect(() => versionCompatibility("beta", "0.9.0")).toThrow();
  });

  it("classifica a mudança entre duas versões", () => {
    expect(versionChange("0.14.0-beta", "0.14.1-beta")).toBe("patch");
    expect(versionChange("0.14.0-beta", "0.14.0")).toBe("patch");
    expect(versionChange("0.14.2", "0.15.0")).toBe("minor");
    expect(versionChange("0.14.0", "1.0.0")).toBe("major");
    expect(versionChange("0.14.0", "beta")).toBeNull();
  });
});
