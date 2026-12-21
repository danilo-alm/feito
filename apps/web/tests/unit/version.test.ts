import { describe, expect, it } from "vitest";
import { parseVersion, versionChange } from "@feito/core/domain/version";

describe("versões do Feito", () => {
  it("lê versões semver com pré-lançamento e metadados", () => {
    expect(parseVersion("0.9.0-beta")).toEqual({ major: 0, minor: 9, patch: 0, prerelease: "beta" });
    expect(parseVersion("1.12.3")).toEqual({ major: 1, minor: 12, patch: 3, prerelease: null });
    expect(parseVersion("2.0.0-rc.1+build.5")).toEqual({ major: 2, minor: 0, patch: 0, prerelease: "rc.1" });
    for (const input of ["", "1.0", "v1.0.0", "01.0.0", "1.0.0-", "1.0.0-beta..1", "1.0.0-01", " 1.0.0", "1.0.0\n", "9007199254740993.0.0"]) {
      expect(parseVersion(input), input).toBeNull();
    }
  });

  it("classifica a mudança entre duas versões", () => {
    expect(versionChange("0.14.0-beta", "0.14.1-beta")).toBe("patch");
    expect(versionChange("0.14.0-beta", "0.14.0")).toBe("patch");
    expect(versionChange("0.14.2", "0.15.0")).toBe("minor");
    expect(versionChange("0.14.0", "1.0.0")).toBe("major");
    expect(versionChange("0.14.0", "beta")).toBeNull();
  });
});
