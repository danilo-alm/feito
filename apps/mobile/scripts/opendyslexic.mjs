// Gera as fontes OpenDyslexic do app a partir dos WOFF do @fontsource/opendyslexic, os mesmos que o
// web usa: o iOS só carrega TTF/OTF, e o WOFF é o mesmo arquivo com cada tabela comprimida em zlib.
// A fonte é da licença SIL OFL, que permite distribuí-la junto com o app. `node scripts/opendyslexic.mjs`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const require = createRequire(import.meta.url);
const files = join(dirname(require.resolve("@fontsource/opendyslexic/package.json", {
  paths: [fileURLToPath(new URL("../../../packages/ui", import.meta.url))],
})), "files");
const out = fileURLToPath(new URL("../assets/fonts/", import.meta.url));

/** The SFNT inside a WOFF 1.0 file: the same tables, uncompressed, behind a regular table directory. */
function woffToSfnt(woff) {
  if (woff.readUInt32BE(0) !== 0x774f4646) throw new Error("not a WOFF file");
  const flavor = woff.readUInt32BE(4);
  const count = woff.readUInt16BE(12);
  const tables = [];
  for (let index = 0; index < count; index++) {
    const at = 44 + index * 20;
    const [tag, offset, compressed, size, checksum] = [woff.readUInt32BE(at), woff.readUInt32BE(at + 4),
      woff.readUInt32BE(at + 8), woff.readUInt32BE(at + 12), woff.readUInt32BE(at + 16)];
    const raw = woff.subarray(offset, offset + compressed);
    tables.push({ tag, checksum, data: compressed < size ? inflateSync(raw) : Buffer.from(raw) });
  }
  const power = 2 ** Math.floor(Math.log2(count));
  const header = Buffer.alloc(12 + count * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(count, 4);
  header.writeUInt16BE(power * 16, 6);
  header.writeUInt16BE(Math.log2(power), 8);
  header.writeUInt16BE(count * 16 - power * 16, 10);
  let offset = header.length;
  const bodies = [];
  tables.forEach(({ tag, checksum, data }, index) => {
    const at = 12 + index * 16;
    header.writeUInt32BE(tag, at);
    header.writeUInt32BE(checksum, at + 4);
    header.writeUInt32BE(offset, at + 8);
    header.writeUInt32BE(data.length, at + 12);
    const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
    data.copy(padded);
    bodies.push(padded);
    offset += padded.length;
  });
  return Buffer.concat([header, ...bodies]);
}

mkdirSync(out, { recursive: true });
for (const [weight, name] of [["400", "Regular"], ["700", "Bold"]]) {
  const sfnt = woffToSfnt(readFileSync(join(files, `opendyslexic-latin-${weight}-normal.woff`)));
  const extension = sfnt.readUInt32BE(0) === 0x4f54544f ? "otf" : "ttf";
  writeFileSync(join(out, `OpenDyslexic-${name}.${extension}`), sfnt);
  console.log(`OpenDyslexic-${name}.${extension}`);
}
