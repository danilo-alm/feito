import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:1421";

export default defineConfig({
  testDir: "tests/desktop",
  outputDir: "test-results/desktop",
  // Como em playwright.config.ts: no CI, mais uma tentativa e os instáveis no resumo do job.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["json", { outputFile: "test-results/desktop-report.json" }]] : [["list"]],
  use: {
    baseURL, viewport: { width: 1180, height: 800 }, locale: "pt-BR", reducedMotion: "reduce",
    trace: "retain-on-failure",
    storageState: { cookies: [], origins: [{ origin: baseURL, localStorage: [{ name: "feito:locale", value: "pt-BR" }, { name: "feito:onboarded", value: "1" }] }] },
  },
  // A interface compartilhada não muda por sistema: só a faixa de título, os atalhos dela e a bandeja de foco.
  // Linux roda a suíte inteira; Windows e macOS, só os testes marcados com @platform.
  projects: [
    { name: "linux", use: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" } },
    { name: "windows", grep: /@platform/, use: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" } },
    { name: "macos", grep: /@platform/, use: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" } },
  ],
  webServer: {
    command: process.env.FEITO_DESKTOP_PREVIEW === "1"
      ? "pnpm --filter @feito/desktop exec vite preview --host 127.0.0.1 --port 1421 --strictPort"
      : "pnpm --filter @feito/desktop dev --port 1421",
    url: baseURL,
  },
});
