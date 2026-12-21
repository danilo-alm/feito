import { describe, expect, it } from "vitest";
// @ts-expect-error O script do CI é JavaScript puro, sem declarações de tipo.
import { updaterManifest } from "../../../scripts/updater-manifest.mjs";
import { syncProtocol } from "@feito/core/domain/protocol";

const signed = (file: string) => ({ file, signature: `sig:${file}\n` });
const targets = {
  "x86_64-unknown-linux-gnu": [signed("Feito-1.2.0-beta-linux-x86_64.AppImage"), signed("feito_1.2.0-beta_amd64.deb"), signed("feito-1.2.0-beta-1.x86_64.rpm")],
  "aarch64-unknown-linux-gnu": [signed("Feito-1.2.0-beta-linux-aarch64.AppImage"), signed("feito_1.2.0-beta_arm64.deb"), signed("feito-1.2.0-beta-1.aarch64.rpm")],
  "x86_64-pc-windows-msvc": [signed("Feito-1.2.0-beta-windows-x64.msi"), signed("Feito-1.2.0-beta-windows-x64-setup.exe")],
  "aarch64-pc-windows-msvc": [signed("Feito-1.2.0-beta-windows-arm64-setup.exe")],
  "x86_64-apple-darwin": [signed("Feito-1.2.0-beta-macos-x64.app.tar.gz")],
  "aarch64-apple-darwin": [signed("Feito-1.2.0-beta-macos-arm64.app.tar.gz")],
};
const input = { tag: "v1.2.0-beta", repo: "owner/feito", notes: "## What's New\n", date: "2026-12-10T00:00:00.000Z", targets };
const url = (file: string) => `https://github.com/owner/feito/releases/download/v1.2.0-beta/${file}`;

describe("manifesto do atualizador", () => {
  it("aponta cada tipo de instalação para o pacote assinado da release", () => {
    const manifest = updaterManifest(input);
    expect(manifest).toMatchObject({ version: "1.2.0-beta", notes: "## What's New", pub_date: input.date, protocol: syncProtocol.current });
    expect(manifest.platforms["linux-x86_64-deb"]).toEqual({ url: url("feito_1.2.0-beta_amd64.deb"), signature: "sig:feito_1.2.0-beta_amd64.deb" });
    expect(manifest.platforms["linux-aarch64-rpm"].url).toBe(url("feito-1.2.0-beta-1.aarch64.rpm"));
    expect(manifest.platforms["windows-x86_64-msi"].url).toBe(url("Feito-1.2.0-beta-windows-x64.msi"));
    expect(manifest.platforms["darwin-aarch64-app"].url).toBe(url("Feito-1.2.0-beta-macos-arm64.app.tar.gz"));
  });

  it("usa AppImage, NSIS e o app do macOS quando o tipo de instalação é desconhecido", () => {
    const { platforms } = updaterManifest(input);
    expect(platforms["linux-x86_64"]).toEqual(platforms["linux-x86_64-appimage"]);
    expect(platforms["windows-x86_64"]).toEqual(platforms["windows-x86_64-nsis"]);
    expect(platforms["darwin-x86_64"]).toEqual(platforms["darwin-x86_64-app"]);
  });

  it("recusa uma release sem os pacotes assinados de algum alvo", () => {
    const { "aarch64-pc-windows-msvc": _, ...missing } = targets;
    expect(() => updaterManifest({ ...input, targets: missing })).toThrow("aarch64-pc-windows-msvc");
    expect(() => updaterManifest({ ...input, targets: { ...targets, "aarch64-apple-darwin": [] } })).toThrow("aarch64-apple-darwin");
  });
});
