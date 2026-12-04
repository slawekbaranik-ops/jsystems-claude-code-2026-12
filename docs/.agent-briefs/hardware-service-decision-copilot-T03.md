# Brief T03 — Test harness (`npm test`)

Plan row T03. Sources: [ADR 005 §3.1–3.2, §4, §8](../ADR/005-testing-and-evaluation.md), [ADR 006](../ADR/006-plan-clarifications.md) B-02, B-06, B-10, B-18, [ADR 000 §10 TAC-01..03](../ADR/000-main-architecture.md).

## Goal / observable outcome
`npm test` (from `app/`) runs ADR 005 stages 0–7 in order, stops at the first failing stage with a non-zero exit, enforces B-10 and B-18, and writes `app/test-results/real-endpoint-summary.json`. The no-fakes guard rejects a planted `vi.mock('@/server/jev/client')`.

## Editable files
- `app/scripts/test-runner.mjs`
- `app/scripts/no-fakes-guard.mjs`
- `app/scripts/real-endpoint-summary.mjs`
- `app/src/server/telemetry/real-call-log.ts` (new; orchestrator addition, see "Real-call log contract")
- `app/vitest.config.mts`
- `app/playwright.config.ts`
- `app/package.json` — `scripts` section only (`test` already points to `node scripts/test-runner.mjs`; you may add `test:guard`, nothing else)
- `app/tests/unit/harness.test.ts`
- `app/tests/unit/telemetry/real-call-log.test.ts`

## Stages (ADR 005 §3.1)
| # | Stage | Implementation |
|---|---|---|
| 0 | Preflight | If `OPENROUTER_API_KEY` is unset or empty: print exactly `Real-endpoint tests require OPENROUTER_API_KEY` and exit 1; no later stage runs. Else `GET https://openrouter.ai/api/v1/key` must return 200. Check `LLM_MODEL` (default `openai/gpt-6-luna`) appears in `GET https://openrouter.ai/api/v1/models` and `JEV_MODEL` (default `typesafe/jev-1.13`) appears in `GET https://openrouter.ai/api/v1/models?output_modalities=decisions` (match `id` or `canonical_slug` prefix; print what you matched). Then, **if `scripts/seed.mjs` exists**, build a template data dir once: `DATA_DIR=test-results/data-template node scripts/seed.mjs` (print "seed: not yet available" when the script does not exist — T08 adds it). Never print the key. |
| 1 | No-fakes guard | `node scripts/no-fakes-guard.mjs` scans `tests/` and `eval/` (`.ts .tsx .mts .js .mjs`) and fails on: `vi.mock`/`vi.doMock`/`vi.hoisted`-mock whose target contains `server/ai`, `server/jev` or `@openrouter/`; any import of `msw` or `nock`; `MockLanguageModel`; `simulateReadableStream`; assignments `globalThis.fetch =` / `global.fetch =` / `vi.stubGlobal('fetch'`/`vi.spyOn(globalThis, 'fetch'`. Prints file:line for each hit. Exports a function `scan(rootDirs) → hits[]` for the unit test. |
| 2 | Static | `npm run typecheck`, `npm run lint` |
| 3 | Unit | `vitest run --project unit` |
| 4 | Integration | `vitest run --project integration` with `passWithNoTests` while no test file exists (B-18) |
| 5 | Eval | `vitest run --project eval` with `passWithNoTests` while no test file exists |
| 6 | E2E | `playwright test` (`--pass-with-no-tests` while no spec exists). Playwright `webServer` runs `npm run build && npm run start -- -p 3100` with env `BUSINESS_DATE=2026-07-10` and `DATA_DIR` = a fresh copy of `test-results/data-template` (copy done by the runner before stage 6 when the template exists) |
| 7 | Summary | `node scripts/real-endpoint-summary.mjs` writes and prints the summary (below). |

Rules:
- Stage boundaries print a clear header (`== Stage 3: unit ==`), and each stage's duration.
- A stage with zero test files is reported as `empty` in the summary (B-18); detect it by globbing the project's include patterns before running.
- **B-10 cost gate:** after stages 4, 5 and 6, read the real-call log; if the cumulative cost of this run exceeds USD 5, print `Koszt przebiegu przekroczył USD 5 — zatrzymano (B-10)`, write the summary and exit 3.
- **TAC-005-06:** hash every file under `app/data/` (if present) before stage 0 and after stage 7; any difference fails the run (exit 4).
- Each run gets `RUN_ID` (ISO timestamp, filesystem-safe) and `REAL_CALL_LOG_DIR=test-results/real-calls/<RUN_ID>` passed to child processes.

## Real-call log contract (`src/server/telemetry/real-call-log.ts`)
Used later by the provider factory (T13) and Jev client (T12) — they will call it after each real call.
```ts
export type RealCall = { kind: 'llm' | 'jev'; model: string; snapshot: string | null; costUsd: number | null; at: string };
export function recordRealCall(call: Omit<RealCall,'at'>): void
// No-op when process.env.REAL_CALL_LOG_DIR is unset. Otherwise appends one JSON line to
// `${REAL_CALL_LOG_DIR}/${process.env.TEST_STAGE ?? 'dev'}.jsonl` (mkdir -p; appendFileSync). Never throws (swallow + console.warn).
```
The runner sets `TEST_STAGE` = `integration` | `eval` | `e2e` for stages 4/5/6 (for E2E, pass it via the webServer env).
This file must import `server-only`? **No** — it is used from test processes too; keep it plain Node (`node:fs`, `node:path`).

## Summary (`real-endpoint-summary.json`, ADR 005 §4 RealEndpointSummary)
`{ runId, startedAt, finishedAt, llmModel, llmSnapshotsSeen[], jevModel, jevSnapshotsSeen[], callsByStage: {integration, eval, e2e}, costByStage, totalCostUsd, stages: [{n, name, status: 'passed'|'failed'|'empty'|'not_run', durationMs}], eval: <contents of test-results/eval-summary.json if present, else null> }`.

## Vitest config (`vitest.config.mts`)
Use Context7 `/vitest-dev/vitest` for the v5 `projects` syntax. Plugins: `vite-tsconfig-paths`, `@vitejs/plugin-react`.
- `unit`: include `tests/unit/**/*.test.{ts,tsx}`; environment `node` by default (jsdom tests will use a `// @vitest-environment jsdom` docblock); testTimeout 5000.
- `integration`: include `tests/integration/**/*.test.ts`; testTimeout 120000; `maxConcurrency: 4`; `retry: 0`.
- `eval`: include `eval/**/*.eval.ts`; testTimeout 180000; `maxConcurrency: 4`; `retry: 0`.
- `server-only` must not throw in Vitest: alias `server-only` to an empty module in all projects (create the alias inline, e.g. resolve to a virtual module or `node_modules/server-only/empty.js` — check what the package ships).

## Playwright config
`testDir: tests/e2e`, timeout 240000, `retries: 0`, `workers: 1`, `use.baseURL: http://localhost:3100`, chromium only, `webServer` as in stage 6 (timeout 300000, `reuseExistingServer: false`). Reporter `list`. `outputDir: test-results/e2e`.

## TDD
1. Red: `tests/unit/harness.test.ts` writes a temp dir with a file containing `vi.mock('@/server/jev/client')` and expects `scan()` to return 1 hit; a clean file → 0 hits; also cases for `msw` import and `globalThis.fetch =`. Run `npx vitest run tests/unit/harness.test.ts` → fails (module missing). Then implement → green.
2. Red/green for `real-call-log.test.ts`: with `REAL_CALL_LOG_DIR` set to a temp dir and `TEST_STAGE=integration`, two calls append two lines; unset → no file.

## Verification (report each with exit code)
1. `npx vitest run --project unit` → green.
2. `npm test` with the key in env → stages 0–7 pass (stages 4–6 `empty`), summary file exists. The key is in the Windows **User** environment: in Git Bash load it with `export OPENROUTER_API_KEY=$(powershell.exe -NoProfile -Command '[Environment]::GetEnvironmentVariable("OPENROUTER_API_KEY","User")' | tr -d '\r')`. Never echo it.
3. `env -u OPENROUTER_API_KEY npm test` → exit 1, the exact message, nothing after stage 0.
4. Plant `vi.mock('@/server/jev/client')` in a temporary file `tests/unit/planted.test.ts`, run `npm test` → fails at stage 1; delete the file again.

## Forbidden
git add/commit/stash/branch switch; editing other files; mocking anything from OpenRouter; printing the key.

## Concurrent tasks
None.

## Report
Files, each command with exit code and key output lines (stage headers, summary JSON), contradictions.
