// Gera os ícones do app desktop e do mobile a partir dos SVGs do Broto em docs/brand/svg. Só no macOS, com Xcode 26
// ou mais novo, por causa do iconutil e do actool. Na raiz do repositório, depois do pnpm install:
//   node scripts/app-icons.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const sharp = createRequire(join(root, "apps/web/package.json"))("sharp");
const brand = (name) => readFileSync(join(root, "docs/brand/svg", `${name}.svg`), "utf8");
const desktop = join(root, "apps/desktop/src-tauri/icons");
const mobile = join(root, "apps/mobile/assets");

const SIZE = 1024;
const light = brand("app-icon-broto");
const dark = brand("app-icon-broto-dark");
const small = brand("app-icon-broto-small");
const mono = brand("app-icon-broto-mono");

const png = (svg, size) => sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
/** Só o desenho, sem o fundo: o sistema pinta o fundo por baixo. */
const cutout = (svg) => svg.replace(/<rect id="fundo"[^>]*\/>/, "");

/** Placa de cantos arredondados, com `margin` de respiro em volta, para os sistemas que não recortam o ícone. */
async function plate(svg, size, margin = 0) {
  const side = SIZE - margin * 2;
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="${side}" height="${side}" rx="${side * 0.225}"/></svg>`);
  const tile = await sharp(await png(svg, side)).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  const full = await sharp(tile).extend({ top: margin, bottom: margin, left: margin, right: margin, background: "#0000" }).png().toBuffer();
  return sharp(full).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
}
/** Até 32 px entra o desenho simplificado. */
const forSize = (size) => (size <= 32 ? small : light);

function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

// Windows e Linux: a placa ocupa o quadro todo. O 32×32 também é a miniatura do arrasto de anexos.
for (const [name, size] of [["32x32", 32], ["128x128", 128], ["128x128@2x", 256], ["icon", 512]]) {
  writeFileSync(join(desktop, `${name}.png`), await plate(forSize(size), size));
}
const icoSizes = [32, 16, 24, 48, 64, 256];
writeFileSync(join(desktop, "icon.ico"), ico(await Promise.all(icoSizes.map(async (size) => ({ size, data: await plate(forSize(size), size) })))));

const temp = mkdtempSync(join(tmpdir(), "feito-icons-"));
try {
  // macOS até o 15: .icns com a margem da grade da Apple.
  const iconset = join(temp, "icon.iconset");
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(join(iconset, `icon_${size}x${size}.png`), await plate(forSize(size), size, 100));
    writeFileSync(join(iconset, `icon_${size}x${size}@2x.png`), await plate(forSize(size * 2), size * 2, 100));
  }
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", join(desktop, "icon.icns")]);

  // macOS 26 em diante: claro e escuro no Assets.car. Ele vai pronto para o repositório porque o Xcode do CI pode não
  // compilar o formato .icon.
  const icon = join(temp, "Icon.icon");
  mkdirSync(join(icon, "Assets"), { recursive: true });
  writeFileSync(join(icon, "Assets/light.png"), await png(cutout(light), SIZE));
  writeFileSync(join(icon, "Assets/dark.png"), await png(cutout(dark), SIZE));
  const color = (hex) => `srgb:${[1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(5)).join(",")},1.00000`;
  const lightFill = light.match(/<rect id="fundo"[^>]*fill="(#\w{6})"/)[1];
  const darkFill = [...dark.matchAll(/stop-color="(#\w{6})"/g)].map((match) => color(match[1]));
  writeFileSync(join(icon, "icon.json"), JSON.stringify({
    "fill-specializations": [
      { value: { solid: color(lightFill) } },
      { appearance: "dark", value: { "linear-gradient": darkFill, orientation: { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } } } },
    ],
    groups: [{
      layers: [{ name: "broto", glass: false, "image-name-specializations": [{ value: "light.png" }, { appearance: "dark", value: "dark.png" }] }],
      shadow: { kind: "none", opacity: 0.5 },
      specular: false,
      translucency: { enabled: false, value: 0.5 },
    }],
    "supported-platforms": { squares: ["macOS"] },
  }, null, 2));
  const compiled = join(temp, "out");
  mkdirSync(compiled);
  execFileSync("xcrun", ["actool", icon, "--compile", compiled, "--app-icon", "Icon", "--platform", "macosx", "--target-device", "mac",
    "--minimum-deployment-target", "26.0", "--output-partial-info-plist", join(temp, "info.plist"), "--errors", "--warnings"], { stdio: "inherit" });
  writeFileSync(join(desktop, "Assets.car"), readFileSync(join(compiled, "Assets.car")));
  if (process.env.KEEP_ICON) execFileSync("cp", ["-R", icon, process.env.KEEP_ICON]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// iOS: o sistema recorta os cantos. O monocromático é uma imagem em cinza, que o sistema colore.
const opaque = async (svg) => sharp(await png(svg, SIZE)).removeAlpha();
writeFileSync(join(mobile, "icon.png"), await (await opaque(light)).png({ compressionLevel: 9 }).toBuffer());
writeFileSync(join(mobile, "icon-dark.png"), await (await opaque(dark)).png({ compressionLevel: 9 }).toBuffer());
writeFileSync(join(mobile, "icon-tinted.png"), await (await opaque(dark)).grayscale().png({ compressionLevel: 9 }).toBuffer());

// Android: a máscara mostra 72 dos 108 dp, então o desenho encolhe e o cartão segue até a borda de baixo.
const VIEW = Math.round((SIZE * 108) / 72 / 0.92);
const adaptive = (svg) => svg.replace(/viewBox="[^"]*"/, `viewBox="${SIZE / 2 - VIEW / 2} ${500 - VIEW / 2} ${VIEW} ${VIEW}"`);
writeFileSync(join(mobile, "android-icon-foreground.png"), await png(adaptive(cutout(light)), SIZE));
writeFileSync(join(mobile, "android-icon-monochrome.png"), await png(adaptive(mono), SIZE));
