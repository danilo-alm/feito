import { afterEach, describe, expect, it, vi } from "vitest";
import { createThumbnail } from "@feito/ui/client/thumbnail";

const sourceUrl = "blob:thumbnail-test";
const jpegPrefix = "data:image/jpeg;base64,";
const jpeg = "/9j/AAAA";

function imageEnvironment(encode: (width: number, quality: number) => string) {
  const decode = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const drawImage = vi.fn();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect: vi.fn(), drawImage }),
    toDataURL: vi.fn((type: string, quality: number) => {
      expect(type).toBe("image/jpeg");
      return encode(canvas.width, quality);
    }),
  };
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue(sourceUrl);
  const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("createImageBitmap", undefined);
  vi.stubGlobal("Image", class {
    naturalWidth = 800;
    naturalHeight = 400;
    decode = decode;
  });
  return { canvas, createObjectURL, decode, drawImage, revokeObjectURL };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("miniaturas de anexos", () => {
  it("decodifica uma captura sem createImageBitmap e recorta no tamanho da galeria", async () => {
    const env = imageEnvironment(() => jpegPrefix + jpeg);
    const capture = new Blob(["captura"], { type: "image/png" });
    await expect(createThumbnail(capture)).resolves.toBe(jpeg);
    expect(env.createObjectURL).toHaveBeenCalledWith(capture);
    expect(env.decode).toHaveBeenCalledOnce();
    expect(env.drawImage).toHaveBeenCalledWith(expect.objectContaining({ src: sourceUrl }), -80, 0, 480, 240);
    expect(env.canvas.toDataURL.mock.calls).toEqual([["image/jpeg", 0.7]]);
    expect(env.revokeObjectURL).toHaveBeenCalledWith(sourceUrl);
  });

  it("reduz as dimensões quando baixar a qualidade ainda excede o limite", async () => {
    const attempts: [number, number][] = [];
    const fitting = "/9j/" + "A".repeat(32_764);
    const { canvas } = imageEnvironment((width, quality) => {
      attempts.push([width, quality]);
      return jpegPrefix + (width === 320 ? fitting + "AAAA" : fitting);
    });
    await expect(createThumbnail(new Blob())).resolves.toBe(fitting);
    expect(attempts).toEqual([[320, 0.7], [320, 0.4], [160, 0.7]]);
    expect([canvas.width, canvas.height]).toEqual([160, 120]);
  });

  it("libera a URL quando a captura não pode ser decodificada", async () => {
    const env = imageEnvironment(() => jpegPrefix + jpeg);
    env.decode.mockRejectedValueOnce(new DOMException("Imagem inválida", "EncodingError"));
    await expect(createThumbnail(new Blob())).resolves.toBeNull();
    expect(env.canvas.toDataURL).not.toHaveBeenCalled();
    expect(env.revokeObjectURL).toHaveBeenCalledWith(sourceUrl);
  });
});
