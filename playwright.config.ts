import * as path from "node:path";
import { defineConfig } from "@playwright/test";

const e2eDataDir = path.join(process.cwd(), ".data-e2e");

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    headless: true,
  },
  webServer: {
    command: "rm -rf .data-e2e && npx next dev -H 127.0.0.1 -p 3100",
    port: 3100,
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      APP_BASE_URL: "http://127.0.0.1:3100",
      PERSONAPULSE_DATA_DIR: e2eDataDir,
    },
  },
});
