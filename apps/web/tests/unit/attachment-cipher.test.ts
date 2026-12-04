import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BLOCK_SIZE, openAttachment, sealAttachment, sealedRange, sealedSize, type ByteRange } from "@/server/crypto/attachment";
import { CipherError } from "@/server/crypto/envelope";

const SEALED = BLOCK_SIZE + 16;
const file = (size: number) => ({ key: randomBytes(32), tenantId: randomUUID(), attachmentId: randomUUID(), size });

async function* chunks(data: Buffer, size = 10_007) {
  for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
}

async function collect(source: AsyncIterable<Buffer>) {
  const parts: Buffer[] = [];
  for await (const part of source) parts.push(part);
  return Buffer.concat(parts);
}

const seal = (cipher: ReturnType<typeof file>, data: Buffer) => collect(sealAttachment(cipher, chunks(data)));

/** Lê como o storage faria: só os bytes do intervalo cifrado. */
function open(cipher: ReturnType<typeof file>, sealed: Buffer, range: ByteRange = { start: 0, end: cipher.size - 1 }) {
  const { start, end } = sealedRange(cipher.size, range);
  return collect(openAttachment(cipher, range, chunks(sealed.subarray(start, end + 1))));
}

describe("formato em blocos dos anexos", () => {
  it.each([0, 1, BLOCK_SIZE - 1, BLOCK_SIZE, BLOCK_SIZE + 1, 3 * BLOCK_SIZE, 3 * BLOCK_SIZE + 777])(
    "cifra e abre %i bytes", async (size) => {
      const data = randomBytes(size);
      const cipher = file(size);
      const sealed = await seal(cipher, data);
      expect(sealed).toHaveLength(sealedSize(size));
      expect((await open(cipher, sealed)).equals(data)).toBe(true);
    });

  it("abre intervalos nas bordas lendo só os blocos necessários", async () => {
    const size = 3 * BLOCK_SIZE + 100;
    const data = randomBytes(size);
    const cipher = file(size);
    const sealed = await seal(cipher, data);
    for (const [start, end] of [
      [0, 0], [BLOCK_SIZE - 1, BLOCK_SIZE - 1], [BLOCK_SIZE - 1, BLOCK_SIZE], [BLOCK_SIZE, BLOCK_SIZE],
      [BLOCK_SIZE, 2 * BLOCK_SIZE - 1], [5, 2 * BLOCK_SIZE + 5], [3 * BLOCK_SIZE, size - 1], [size - 1, size - 1], [0, size - 1],
    ]) {
      expect((await open(cipher, sealed, { start, end })).equals(data.subarray(start, end + 1))).toBe(true);
    }
    expect(sealedRange(size, { start: BLOCK_SIZE, end: BLOCK_SIZE })).toEqual({ start: SEALED, end: 2 * SEALED - 1 });
    expect(sealedRange(size, { start: size - 1, end: size - 1 })).toEqual({ start: 3 * SEALED, end: sealedSize(size) - 1 });
  });

  it("recusa adulteração, reordenação, truncamento, extensão e troca de contexto", async () => {
    const size = 3 * BLOCK_SIZE;
    const cipher = file(size);
    const sealed = await seal(cipher, randomBytes(size));
    const block = (index: number) => sealed.subarray(index * SEALED, (index + 1) * SEALED);

    const altered = Buffer.from(sealed);
    altered[SEALED + 10] ^= 1;
    const alteredTag = Buffer.from(sealed);
    alteredTag[alteredTag.length - 1] ^= 1;
    for (const bad of [
      altered, alteredTag,
      Buffer.concat([block(1), block(0), block(2)]),
      Buffer.concat([block(0), block(0), block(2)]),
      sealed.subarray(0, 2 * SEALED), sealed.subarray(0, -1), Buffer.alloc(0),
    ]) await expect(open(cipher, bad)).rejects.toThrow(CipherError);
    await expect(collect(openAttachment(cipher, { start: 0, end: size - 1 }, chunks(Buffer.concat([sealed, block(2)])))))
      .rejects.toThrow(CipherError);

    // Um objeto truncado no limite de um bloco não passa por um arquivo menor.
    await expect(open({ ...cipher, size: 2 * BLOCK_SIZE }, sealed.subarray(0, 2 * SEALED))).rejects.toThrow(CipherError);
    for (const other of [{ tenantId: randomUUID() }, { attachmentId: randomUUID() }, { key: randomBytes(32) }]) {
      await expect(open({ ...cipher, ...other }, sealed)).rejects.toThrow(CipherError);
    }
  });

  it("exige que o envio tenha o tamanho declarado", async () => {
    await expect(seal(file(10), randomBytes(9))).rejects.toThrow(CipherError);
    await expect(seal(file(10), randomBytes(11))).rejects.toThrow(CipherError);
  });
});
