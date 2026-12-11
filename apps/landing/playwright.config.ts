import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:1441";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.e2e.ts",
  use: { baseURL: url },
  webServer: {
    command: "pnpm preview",
    url,
    reuseExistingServer: !process.env.CI,
  },
});
