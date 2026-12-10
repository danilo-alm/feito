import "server-only";
import { createCipheriv, createDecipheriv } from "node:crypto";
import { CipherError } from "./envelope";

/**
 * Attachment objects are a sequence of fixed-size blocks, each sealed with AES-256-GCM as
 * `ciphertext || tag`. The key is random and used for a single object, so the block index can be
 * the nonce. The AAD binds account, attachment, index and whether it is the last block, which
 * makes swapped, reordered and truncated objects fail to open.
 */
export const BLOCK_SIZE = 64 * 1024;
const TAG_SIZE = 16;
const SEALED_BLOCK_SIZE = BLOCK_SIZE + TAG_SIZE;

export type AttachmentCipher = { key: Buffer; tenantId: string; attachmentId: string; size: number };

/** An empty file still has one sealed block. */
const countBlocks = (size: number) => Math.max(1, Math.ceil(size / BLOCK_SIZE));
export const sealedSize = (size: number) => size + countBlocks(size) * TAG_SIZE;

/** Size of the original file from the size of its object, or `undefined` when no file seals to it. */
export function originalSize(sealed: number) {
  const size = sealed - Math.max(1, Math.ceil(sealed / SEALED_BLOCK_SIZE)) * TAG_SIZE;
  return size >= 0 && sealedSize(size) === sealed ? size : undefined;
}

function blockParameters({ tenantId, attachmentId, size }: AttachmentCipher, index: number) {
  const nonce = Buffer.alloc(12);
  nonce.writeUInt32BE(index, 8);
  const last = index === countBlocks(size) - 1;
  return { nonce, aad: Buffer.from(JSON.stringify(["feito:attachment", 1, tenantId, attachmentId, index, last])) };
}

function sealBlock(file: AttachmentCipher, index: number, plaintext: Buffer) {
  const { nonce, aad } = blockParameters(file, index);
  const cipher = createCipheriv("aes-256-gcm", file.key, nonce, { authTagLength: TAG_SIZE });
  cipher.setAAD(aad);
  return Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

function openBlock(file: AttachmentCipher, index: number, sealed: Buffer) {
  const { nonce, aad } = blockParameters(file, index);
  try {
    const decipher = createDecipheriv("aes-256-gcm", file.key, nonce, { authTagLength: TAG_SIZE });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_SIZE));
    const unverified = decipher.update(sealed.subarray(0, sealed.length - TAG_SIZE));
    decipher.final(); // Authenticate before handing off the plaintext.
    return unverified;
  } catch {
    throw new CipherError();
  }
}

/** Regroups a stream into chunks of `size` bytes, plus the remainder. Holds at most one block and one input chunk. */
async function* regroup(source: AsyncIterable<Uint8Array>, size: number) {
  let pending: Buffer[] = [];
  let length = 0;
  for await (const chunk of source) {
    let rest = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    while (length + rest.length >= size) {
      const head = rest.subarray(0, size - length);
      yield Buffer.concat([...pending, head], size);
      rest = rest.subarray(head.length);
      pending = [];
      length = 0;
    }
    if (rest.length) {
      pending.push(rest);
      length += rest.length;
    }
  }
  if (length) yield Buffer.concat(pending, length);
}

/** Seals a stream that must have exactly `file.size` bytes. */
export async function* sealAttachment(file: AttachmentCipher, source: AsyncIterable<Uint8Array>) {
  let index = 0;
  let bytes = 0;
  for await (const block of regroup(source, BLOCK_SIZE)) {
    bytes += block.length;
    if (bytes > file.size) throw new CipherError();
    yield sealBlock(file, index++, block);
  }
  if (bytes !== file.size) throw new CipherError();
  if (!index) yield sealBlock(file, 0, Buffer.alloc(0));
}

export type ByteRange = { start: number; end: number };

/** Object bytes that hold the blocks covering an inclusive range of the original file. */
export function sealedRange(size: number, { start, end }: ByteRange): ByteRange {
  const last = Math.floor(Math.max(0, end) / BLOCK_SIZE);
  return {
    start: Math.floor(start / BLOCK_SIZE) * SEALED_BLOCK_SIZE,
    end: Math.min((last + 1) * SEALED_BLOCK_SIZE, sealedSize(size)) - 1,
  };
}

/** Opens the blocks returned for `sealedRange`, authenticating each one, and yields only the requested bytes. */
export async function* openAttachment(file: AttachmentCipher, { start, end }: ByteRange, source: AsyncIterable<Uint8Array>) {
  const sealed = sealedRange(file.size, { start, end });
  let index = sealed.start / SEALED_BLOCK_SIZE;
  let received = 0;
  for await (const block of regroup(source, SEALED_BLOCK_SIZE)) {
    received += block.length;
    if (received > sealed.end - sealed.start + 1 || block.length < TAG_SIZE) throw new CipherError();
    const offset = index * BLOCK_SIZE;
    const plaintext = openBlock(file, index++, block);
    yield plaintext.subarray(Math.max(0, start - offset), Math.min(plaintext.length, end + 1 - offset));
  }
  if (received !== sealed.end - sealed.start + 1) throw new CipherError();
}
