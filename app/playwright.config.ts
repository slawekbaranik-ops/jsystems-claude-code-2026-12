import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

// The runner (scripts/test-runner.mjs) sets E2E_DATA_DIR to a fresh copy of the seeded template.
const dataDir = path.resolve(process.env.E2E_DATA_DIR ?? "test-results/e2e-data");

const env = Object.fromEntries(
  Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === "string"),
);

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  timeout: 240000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://localhost:3100" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run build && npm run start -- -p 3100",
    url: "http://localhost:3100",
    timeout: 300000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...env, BUSINESS_DATE: "2026-07-10", DATA_DIR: dataDir, TEST_STAGE: "e2e" },
  },
});
