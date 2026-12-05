import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    headless: true,
  },
  webServer: {
    command: "npx next dev -H 127.0.0.1 -p 3100",
    port: 3100,
    reuseExistingServer: false,
    timeout: 60000,
  },
});
