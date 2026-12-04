import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // TAC-04 (ADR 000): the domain stays framework-free.
  {
    files: ["src/server/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["next", "next/*"], message: "Domain code must not import Next.js (TAC-04)." },
            { group: ["ai", "ai/*", "@ai-sdk/*"], message: "Domain code must not import the AI SDK (TAC-04)." },
            { group: ["@openrouter/*"], message: "Domain code must not import the OpenRouter provider (TAC-04)." },
            { group: ["node:sqlite"], message: "Domain code must not touch the database (TAC-04)." },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
