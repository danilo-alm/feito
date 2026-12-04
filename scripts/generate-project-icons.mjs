// Gera a lista de ids e os traços dos ícones de projeto a partir de packages/ui/src/client/project-icon-names.ts.
// Os desenhos vêm do Tabler Icons, que não é dependência do app. Com Node 24, na raiz do repositório:
//   npm pack @tabler/icons@3.55.0 --pack-destination <dir> && tar xzf <dir>/tabler-icons-3.55.0.tgz -C <dir>
//   node scripts/generate-project-icons.mjs <dir>/package
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PROJECT_ICON_GROUPS } from "../packages/ui/src/client/project-icon-names.ts";

const source = process.argv[2];
if (!source) throw new Error("Informe o diretório do pacote @tabler/icons.");
const { version } = JSON.parse(readFileSync(resolve(source, "package.json"), "utf8"));
const nodes = JSON.parse(readFileSync(resolve(source, "tabler-nodes-outline.json"), "utf8"));
const root = resolve(import.meta.dirname, "..");

const icons = PROJECT_ICON_GROUPS.flatMap((group) => group.icons);
const seen = new Set();
const paths = icons.map(({ value, tabler }) => {
  if (seen.has(value)) throw new Error(`Id repetido: ${value}`);
  seen.add(value);
  if (!nodes[tabler]) throw new Error(`O Tabler ${version} não tem o ícone ${tabler}.`);
  const d = nodes[tabler].map(([tag, attributes]) => {
    // Um único <path> por ícone: cada traço precisa começar com uma posição absoluta.
    if (tag !== "path" || !attributes.d.startsWith("M")) throw new Error(`Traço não previsto em ${tabler}.`);
    return attributes.d;
  }).join("");
  return `  ${JSON.stringify(value)}: ${JSON.stringify(d)},`;
});

const note = "// Gerado por scripts/generate-project-icons.mjs. Não edite à mão.";
writeFileSync(resolve(root, "packages/core/src/validation/project-icons.ts"),
  `${note}\nexport const PROJECT_ICONS = [\n${icons.map(({ value }) => `  ${JSON.stringify(value)},`).join("\n")}\n] as const;\n`);
const license = readFileSync(resolve(source, "LICENSE"), "utf8").trim();
writeFileSync(resolve(root, "packages/ui/src/client/project-icon-paths.ts"),
  `${note}\n/*! Tabler Icons ${version}\n\n${license}\n*/\nimport type { ProjectIcon } from "@feito/core/validation/project-style";\n\n`
  + `export const PROJECT_ICON_PATHS: Record<ProjectIcon, string> = {\n${paths.join("\n")}\n};\n`);
console.log(`${icons.length} ícones do Tabler ${version}.`);
