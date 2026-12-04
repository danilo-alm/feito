// Leitor mínimo de ZIP. Lê só os trechos pedidos do arquivo, que pode ter vários gigabytes.

export type ZipEntry = {
  size: number;
  /** O conteúdo, conferido pelo tamanho e pelo CRC. */
  read: () => Promise<Blob>;
};

const endBytes = 22;
const maxCommentBytes = 65_535;
const maxDirectoryBytes = 64 * 1024 * 1024;

const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) crc = (crc >>> 8) ^ table[(crc ^ bytes[index]) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

const invalid = () => new Error("Invalid ZIP file.");

async function view(file: Blob, start: number, length: number) {
  if (start < 0 || start + length > file.size) throw invalid();
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

/** Onde fica a lista de arquivos, no fim do ZIP. */
async function findDirectory(file: Blob) {
  const start = Math.max(0, file.size - endBytes - maxCommentBytes);
  const tail = await view(file, start, file.size - start);
  for (let at = tail.byteLength - endBytes; at >= 0; at--) {
    if (tail.getUint32(at, true) !== 0x06054b50 || at + endBytes + tail.getUint16(at + 20, true) !== tail.byteLength) continue;
    const locator = start + at - 20;
    // Acima de 4 GB ou de 65 mil arquivos, os valores ficam no registro ZIP64.
    if (locator >= 0) {
      const zip64 = await view(file, locator, 20);
      if (zip64.getUint32(0, true) === 0x07064b50) {
        const end = await view(file, Number(zip64.getBigUint64(8, true)), 56);
        if (end.getUint32(0, true) !== 0x06064b50) throw invalid();
        return { size: Number(end.getBigUint64(40, true)), offset: Number(end.getBigUint64(48, true)) };
      }
    }
    return { size: tail.getUint32(at + 12, true), offset: tail.getUint32(at + 16, true) };
  }
  throw invalid();
}

export async function readZip(file: Blob): Promise<Map<string, ZipEntry>> {
  const { size: directorySize, offset } = await findDirectory(file);
  if (directorySize > maxDirectoryBytes) throw invalid();
  const directory = await view(file, offset, directorySize);
  const entries = new Map<string, ZipEntry>();
  for (let at = 0; at < directorySize;) {
    if (directory.getUint32(at, true) !== 0x02014b50) throw invalid();
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const crc = directory.getUint32(at + 16, true);
    const nameBytes = directory.getUint16(at + 28, true);
    const extraEnd = at + 46 + nameBytes + directory.getUint16(at + 30, true);
    const values = [directory.getUint32(at + 24, true), directory.getUint32(at + 20, true), directory.getUint32(at + 42, true)];
    for (let extra = at + 46 + nameBytes; extra + 4 <= extraEnd;) {
      const next = extra + 4 + directory.getUint16(extra + 2, true);
      if (directory.getUint16(extra, true) === 1) {
        let field = extra + 4;
        for (const [index, value] of values.entries()) {
          if (value !== 0xffffffff) continue;
          values[index] = Number(directory.getBigUint64(field, true));
          field += 8;
        }
      }
      extra = next;
    }
    const [size, compressed, header] = values;
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, nameBytes));
    entries.set(name, {
      size,
      async read() {
        const local = await view(file, header, 30);
        // Guardado sem compressão ou com deflate, e sem senha.
        if (local.getUint32(0, true) !== 0x04034b50 || flags & 1 || (method !== 0 && method !== 8)) throw invalid();
        const start = header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        if (start + compressed > file.size) throw invalid();
        const packed = file.slice(start, start + compressed);
        const bytes = method === 0 ? new Uint8Array(await packed.arrayBuffer()) : await inflate(packed, size);
        if (bytes.length !== size || crc32(bytes) !== crc) throw invalid();
        return new Blob([bytes]);
      },
    });
    at = extraEnd + directory.getUint16(at + 32, true);
  }
  return entries;
}

/** Para ao passar do tamanho declarado, para um arquivo malicioso não ocupar a memória. */
async function inflate(packed: Blob, size: number) {
  const bytes = new Uint8Array(size);
  let length = 0;
  const reader = packed.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (length + part.value.length > size) {
      await reader.cancel();
      throw invalid();
    }
    bytes.set(part.value, length);
    length += part.value.length;
  }
  if (length !== size) throw invalid();
  return bytes;
}
