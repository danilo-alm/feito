import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// O mesmo arquivo que o web serve de public/, gerado por scripts/generate-licenses.mjs.
const licenses = () => readFileSync(new URL("../web/public/third-party-licenses.txt", import.meta.url), "utf8");

export default defineConfig({
  base: "./",
  plugins: [{
    name: "third-party-licenses",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "third-party-licenses.txt", source: licenses() });
    },
    configureServer(server) {
      server.middlewares.use("/third-party-licenses.txt", (_request, response) => {
        response.setHeader("Content-Type", "text/plain; charset=utf-8").end(licenses());
      });
    },
  }],
  resolve: {
    dedupe: ["react", "react-dom", "@dnd-kit/core", "@js-temporal/polyfill", "zod"],
  },
  build: {
    rolldownOptions: {
      output: {
        // Dependências grandes e estáveis ficam em chunks próprios: o pacote do app muda a cada versão,
        // elas não, e nenhum chunk passa do limite de 500 kB.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: "zod", test: /node_modules[\\/]zod[\\/]/, priority: 20 },
            { name: "temporal", test: /node_modules[\\/](?:@js-temporal[\\/]polyfill|jsbi)[\\/]/, priority: 20 },
            { name: "tauri", test: /node_modules[\\/]@tauri-apps[\\/]/, priority: 20 },
          ],
        },
      },
      onLog(level, log, defaultHandler) {
        // O desktop é todo cliente; a diretiva continua necessária no Next.js do web.
        if (level === "warn" && log.code === "MODULE_LEVEL_DIRECTIVE" && log.message.includes('"use client"')) return;
        defaultHandler(level, log);
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
  },
  test: { include: ["src/**/*.test.ts"] },
});
