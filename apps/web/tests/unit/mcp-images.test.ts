import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { reduceImage } from "@/server/services/images";

const limits = { maxEdge: 1568, maxBytes: 1024 * 1024 };

/** Ruído não se comprime: um PNG deste tamanho passa do limite de bytes. */
async function noisyPng(width: number, height: number, orientation?: number) {
  const raw = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < raw.length; offset += 65_536) {
    crypto.getRandomValues(raw.subarray(offset, offset + 65_536));
  }
  const image = sharp(raw, { raw: { width, height, channels: 4 } });
  return new Uint8Array(await (orientation ? image.withMetadata({ orientation }).jpeg({ quality: 100 }) : image.png()).toBuffer());
}

describe("redução de imagens do MCP", () => {
  it("entrega um JPEG dentro dos limites, sem transparência", async () => {
    const png = await noisyPng(3000, 2000);
    expect(png.byteLength).toBeGreaterThan(limits.maxBytes);
    const reduced = await reduceImage(png, limits);
    expect(reduced).toMatchObject({ width: 1568, height: 1045, sourceWidth: 3000, sourceHeight: 2000 });
    expect(reduced!.data.byteLength).toBeLessThanOrEqual(limits.maxBytes);
    const output = await sharp(reduced!.data).metadata();
    expect(output).toMatchObject({ format: "jpeg", width: 1568, height: 1045, hasAlpha: false });
  });

  it("aplica a orientação da câmera", async () => {
    const reduced = await reduceImage(await noisyPng(2000, 1000, 6), limits);
    expect(reduced).toMatchObject({ width: 784, height: 1568, sourceWidth: 1000, sourceHeight: 2000 });
  });

  it("devolve null para o que não é imagem", async () => {
    expect(await reduceImage(new Uint8Array([1, 2, 3]), limits)).toBeNull();
  });
});
