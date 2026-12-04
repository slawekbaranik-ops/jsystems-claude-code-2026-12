import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// `server-only` throws outside React Server Components; map it to the package's empty module.
const serverOnlyEmpty = fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true, alias: { "server-only": serverOnlyEmpty } },
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.{ts,tsx}"],
          environment: "node",
          testTimeout: 5000,
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          testTimeout: 120000,
          maxConcurrency: 4,
          retry: 0,
        },
      },
      {
        test: {
          name: "eval",
          include: ["eval/**/*.eval.ts"],
          environment: "node",
          testTimeout: 180000,
          maxConcurrency: 4,
          retry: 0,
        },
      },
    ],
  },
});
