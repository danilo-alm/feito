#!/usr/bin/env node
// Monta o latest.json do atualizador do desktop a partir dos instaladores assinados da release.
//
// Uso: node scripts/updater-manifest.mjs <pasta-dos-instaladores> <tag> <owner/repo> <saída> [notas.md]
// A pasta tem uma subpasta installers-<alvo Rust> por alvo, com cada pacote ao lado do seu .sig.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { syncProtocol } from "../packages/core/src/domain/protocol.ts";

const platforms = {
  "x86_64-unknown-linux-gnu": "linux-x86_64",
  "aarch64-unknown-linux-gnu": "linux-aarch64",
  "x86_64-pc-windows-msvc": "windows-x86_64",
  "aarch64-pc-windows-msvc": "windows-aarch64",
  "x86_64-apple-darwin": "darwin-x86_64",
  "aarch64-apple-darwin": "darwin-aarch64",
};

const installers = [
  [".app.tar.gz", "app"],
  [".AppImage", "appimage"],
  [".deb", "deb"],
  [".rpm", "rpm"],
  ["-setup.exe", "nsis"],
  [".msi", "msi"],
];

/** Quando o tipo de instalação não é conhecido, o atualizador usa a entrada sem sufixo. */
const fallback = ["app", "appimage", "nsis"];

/**
 * @param {{ tag: string; repo: string; notes?: string; date: string;
 *   targets: Record<string, { file: string; signature: string }[]> }} input
 */
export function updaterManifest({ tag, repo, notes, date, targets }) {
  const result = {};
  for (const [target, files] of Object.entries(targets)) {
    const platform = platforms[target];
    if (!platform) throw new Error(`Alvo sem plataforma do atualizador: ${target}`);
    const entries = {};
    for (const { file, signature } of files) {
      const installer = installers.find(([suffix]) => file.endsWith(suffix))?.[1];
      if (!installer) throw new Error(`Pacote sem tipo de instalação conhecido: ${file}`);
      entries[installer] = {
        signature: signature.trim(),
        url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`,
      };
    }
    const preferred = fallback.find((installer) => entries[installer]);
    if (!preferred) throw new Error(`Nenhum pacote principal assinado para ${target}.`);
    result[platform] = entries[preferred];
    for (const [installer, entry] of Object.entries(entries)) result[`${platform}-${installer}`] = entry;
  }
  for (const target of Object.keys(platforms)) {
    if (!targets[target]) throw new Error(`Faltam os pacotes assinados de ${target}.`);
  }
  return {
    version: tag.replace(/^desktop-v/, ""),
    ...(notes?.trim() ? { notes: notes.trim() } : {}),
    pub_date: date,
    // Campo próprio do Feito: o app só instala a versão nova depois que o servidor conhece este protocolo.
    protocol: syncProtocol.current,
    platforms: Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b))),
  };
}

function readTargets(directory) {
  const targets = {};
  for (const folder of readdirSync(directory)) {
    const target = folder.replace(/^installers-/, "");
    const files = readdirSync(join(directory, folder));
    targets[target] = files.filter((file) => file.endsWith(".sig")).map((sig) => {
      const file = sig.slice(0, -".sig".length);
      if (!files.includes(file)) throw new Error(`Assinatura sem pacote: ${folder}/${sig}`);
      return { file, signature: readFileSync(join(directory, folder, sig), "utf8") };
    });
  }
  return targets;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [directory, tag, repo, output, notesFile] = process.argv.slice(2);
  if (!directory || !tag || !repo || !output) {
    console.error("Uso: node scripts/updater-manifest.mjs <pasta> <tag> <owner/repo> <saída> [notas.md]");
    process.exit(1);
  }
  const notes = notesFile ? readFileSync(notesFile, "utf8") : undefined;
  const manifest = updaterManifest({ tag, repo, notes, date: new Date().toISOString(), targets: readTargets(directory) });
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
}
