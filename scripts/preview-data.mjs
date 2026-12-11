// Gera os backups de exemplo usados em capturas de tela e prévias, em pt-BR e en, no formato atual do Feito.
// Restaure em Espaços de trabalho → Restaurar backup no desktop, de preferência num espaço novo. Com Node 24, na raiz:
//   node scripts/preview-data.mjs                 # "hoje" é a data atual em America/Sao_Paulo
//   node scripts/preview-data.mjs --date 2026-12-14
// As datas das tarefas são relativas a esse dia, às 10:40. A sessão de foco em andamento começou às 10:31.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { previewBackup } from "./preview-data/backup.mjs";

const argIndex = process.argv.indexOf("--date");
const today = argIndex > 0 ? process.argv[argIndex + 1]
  : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const outDir = resolve(import.meta.dirname, "../docs/preview-data");

mkdirSync(outDir, { recursive: true });
for (const locale of ["pt-BR", "en"]) {
  const document = previewBackup(locale, { today });
  writeFileSync(resolve(outDir, `feito-${locale}.json`), JSON.stringify(document, null, 1) + "\n");
  console.log(`docs/preview-data/feito-${locale}.json: ${document.tasks.length} tarefas, hoje ${today}`);
}
