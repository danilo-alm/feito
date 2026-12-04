import { describe, expect, it } from "vitest";
import { attachmentName } from "@feito/core/validation/product";
import { attachmentKind, normalizeContentType } from "@feito/core/domain/attachments";
import { contentDisposition, parseRange } from "@/server/attachments/media";
import { signRequest } from "@/server/attachments/object-store";
import { ConfigurationError, readAttachmentConfig } from "@/server/crypto/config";

describe("tipos de anexo", () => {
  it.each([
    ["audio/webm;codecs=opus", "Gravação", "audio/webm", "audio"],
    ["audio/x-m4a", "voz.m4a", "audio/mp4", "audio"],
    ["IMAGE/JPG", "foto.jpg", "image/jpeg", "image"],
    ["", "nota.OPUS", "audio/ogg", "audio"],
    ["application/octet-stream", "filme.mov", "video/quicktime", "video"],
    ["image/svg+xml", "logo.svg", "image/svg+xml", "file"],
    ["text/html", "pagina.png", "text/html", "file"],
    ["application/pdf", "conta.pdf", "application/pdf", "file"],
    ["não é um tipo", "dados.constructor", "application/octet-stream", "file"],
    ["constructor/x", "x", "constructor/x", "file"],
  ])("%s de %s vira %s (%s)", (header, name, type, kind) => {
    expect(normalizeContentType(header, name)).toBe(type);
    expect(attachmentKind(type)).toBe(kind);
  });

  it("monta Content-Disposition sem injeção e preserva o nome em UTF-8", () => {
    expect(contentDisposition("reunião \"1\".pdf", false))
      .toBe("attachment; filename=\"reuni_o _1_.pdf\"; filename*=UTF-8''reuni%C3%A3o%20%221%22.pdf");
    expect(contentDisposition("it's (a*).png", true)).toBe("inline; filename=\"it's (a*).png\"; filename*=UTF-8''it%27s%20%28a%2A%29.png");
  });

  it("recusa nomes vazios, com separadores, controles ou longos demais", () => {
    for (const name of ["", "  ", "a/b", "a\\b", "a\nb", "a\0b", "x".repeat(256)]) expect(attachmentName.safeParse(name).success).toBe(false);
    expect(attachmentName.parse(" férias 🏖️.jpg ")).toBe("férias 🏖️.jpg");
  });
});

it("interpreta Range com um intervalo", () => {
  expect(parseRange("bytes=0-", 10)).toEqual({ start: 0, end: 9 });
  expect(parseRange("bytes=2-4", 10)).toEqual({ start: 2, end: 4 });
  expect(parseRange("bytes=9-50", 10)).toEqual({ start: 9, end: 9 });
  expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
  expect(parseRange("bytes=-30", 10)).toEqual({ start: 0, end: 9 });
  for (const header of ["bytes=10-", "bytes=-0"]) expect(parseRange(header, 10)).toBeNull();
  expect(parseRange("bytes=0-0", 0)).toBeNull();
  for (const header of [null, "", "bytes=-", "bytes=4-2", "bytes=0-1,3-4", "items=0-1"]) expect(parseRange(header, 10)).toBeUndefined();
});

describe("configuração do storage", () => {
  const env = {
    ATTACHMENT_STORAGE_URL: "http://garage:3900/feito-attachments", ATTACHMENT_ACCESS_KEY: "GK1", ATTACHMENT_SECRET_KEY: "s",
  };

  it("é opcional e tem 50 MiB como padrão", () => {
    expect(readAttachmentConfig({})).toBeUndefined();
    expect(readAttachmentConfig({ ...env, ATTACHMENT_STORAGE_URL: "" })).toBeUndefined();
    expect(readAttachmentConfig(env)).toMatchObject({ maxBytes: 50 * 1024 * 1024, region: "garage" });
    expect(readAttachmentConfig({ ...env, ATTACHMENT_MAX_BYTES: String(200 * 1024 * 1024) })?.maxBytes).toBe(200 * 1024 * 1024);
  });

  it.each([
    { ATTACHMENT_STORAGE_URL: "http://garage:3900" }, { ATTACHMENT_STORAGE_URL: "ftp://garage/b" },
    { ATTACHMENT_STORAGE_URL: "http://a:b@garage/bucket" }, { ATTACHMENT_ACCESS_KEY: "" }, { ATTACHMENT_SECRET_KEY: "" },
    { ATTACHMENT_MAX_BYTES: "0" }, { ATTACHMENT_MAX_BYTES: "50MB" }, { ATTACHMENT_MAX_BYTES: String(200 * 1024 * 1024 + 1) },
  ])("recusa %j", (override) => {
    expect(() => readAttachmentConfig({ ...env, ...override })).toThrow(ConfigurationError);
  });

  it("assina por requisição sem expor o segredo", () => {
    const url = new URL("http://garage:3900/bucket/key");
    const now = new Date("2026-01-02T03:04:05.678Z");
    const signed = signRequest({ accessKey: "GK1", secretKey: "segredo", region: "garage" }, "GET", url, now);
    expect(signed).toMatchObject({ host: "garage:3900", "x-amz-date": "20260102T030405Z" });
    expect(signed.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=GK1\/20260102\/garage\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(JSON.stringify(signed)).not.toContain("segredo");
  });
});
