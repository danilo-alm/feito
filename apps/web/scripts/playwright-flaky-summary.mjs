// Lista no resumo do job do GitHub Actions os testes que só passaram na nova tentativa do CI.
// Uso: node scripts/playwright-flaky-summary.mjs <relatório JSON do Playwright> [título]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const [report, title = "Playwright"] = process.argv.slice(2);
if (!report) throw new Error("Informe o relatório JSON do Playwright.");
if (!existsSync(report)) {
  console.log(`Sem relatório em ${report}: a suíte não chegou a rodar.`);
  process.exit(0);
}

/** @param {any} suite @param {string[]} path */
function* tests(suite, path = []) {
  const here = suite.title && !suite.title.endsWith(".ts") ? [...path, suite.title] : path;
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) yield { file: spec.file, line: spec.line, title: [...here, spec.title].join(" › "), test };
  }
  for (const child of suite.suites ?? []) yield* tests(child, here);
}

const { config, suites = [] } = JSON.parse(readFileSync(report, "utf8"));
const source = (/** @type {string} */ file) => relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), join(config.rootDir, file));
const flaky = suites.flatMap((suite) => [...tests(suite)]).filter(({ test }) => test.status === "flaky");

for (const { file, line, title: name, test } of flaky) {
  console.log(`::warning file=${source(file)},line=${line},title=Teste instável::[${test.projectName}] ${name}`);
}
const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) {
  const lines = flaky.length
    ? [`### ${title}: ${flaky.length} teste(s) instável(is)`, "", "Falharam e passaram na nova tentativa. Corrija a causa em vez de contar com a repetição.", "",
      ...flaky.map(({ file, line, title: name, test }) => `- \`${source(file)}:${line}\` [${test.projectName}] ${name}`)]
    : [`### ${title}: nenhum teste instável`];
  appendFileSync(summary, `${lines.join("\n")}\n\n`);
}
console.log(`${flaky.length} teste(s) instável(is).`);
