# Brief T22 — SQL guard, analytics runner and audit log

Plan row T22. Sources: [ADR 003 §3.3, §3.5, §3.6, §4, §5, §6 "Child process", §7 sequences, §8](../ADR/003-data-and-analytics.md), [PRD](../PRD.md) AC-58..AC-61, AC-63 and §11.6, TAC-003-03/04 (ADR 003 §8). Node docs: https://nodejs.org/docs/latest-v24.x/api/sqlite.html (`DatabaseSync` `readOnly`, `setAuthorizer`, `constants`, `StatementSync.sourceSQL`, `setReadBigInts`) and https://nodejs.org/docs/latest-v24.x/api/child_process.html (`fork`). node-sql-parser 5.4.0 is installed: look its API up in Context7 first (`astify`, `tableList`, `database: 'sqlite'`), then in `node_modules/node-sql-parser/types.d.ts`.

## Goal
Model-written SQL can only ever run as one read-only SELECT over allow-listed tables, with a row limit and a hard timeout in a child process, and every attempt (ok, rejected, error, timeout) is audited with the chat session ID. No route, prompt or UI in this task (T23 and T24 add them).

## Editable files
- `app/db/migrations/0002_analytics.sql` (new)
- `app/src/server/db/sql-guard.ts` (new)
- `app/src/server/db/analytics-runner.ts` (new)
- `app/src/server/db/audit-log.ts` (new)
- `app/scripts/sql-runner.mjs` (new, plain Node ESM, no imports from `src/`)
- `app/tests/unit/db/sql-guard.test.ts` (new)
- `app/tests/unit/db/analytics-runner.test.ts` (new)
- `app/tests/unit/db/migrate.test.ts` only if an existing assertion pins the number of migrations (cite the spec change in the test name)

Read but do not edit: `src/server/db/connections.ts` (writer, `readOnlyAuthorizer`, `closeAll`), `src/server/db/migrate.ts`, `db/migrations/0001_init.sql`, `src/server/config.ts` (`analyticsRowLimit` 200, `analyticsTimeoutMs` 5000), `tests/unit/db/helpers.ts` (`makeTempDir`, `seedOrThrow`, `makeBundle`, `removeDir`).

## Contracts
### Migration 0002 (forward-only; 0001 must not change)
- `analytics_messages(id TEXT, session_id TEXT NOT NULL, seq INT NOT NULL, ui_message_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (session_id, id), UNIQUE (session_id, seq))`
- `analytics_audit_log(id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, created_at TEXT NOT NULL, attempt INT NOT NULL, sql_text TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ok','rejected','error','timeout')), reject_reason TEXT, error TEXT, row_count INT, truncated INT NOT NULL DEFAULT 0 CHECK (truncated IN (0,1)), duration_ms INT NOT NULL)` + index `(session_id, created_at)`
- View `v_case_outcomes`: one row per case with `case_id, created_at, case_type, status, product_id, reason_category, equipment_category, initial_decision, initial_route` (from the proposal with `seq = 1`), `final_decision, decision_source, decided_at` (LEFT JOIN `final_decisions`, NULL while open). Base tables: `cases`, `proposals`, `final_decisions` only.

### `SqlGuard` (`sql-guard.ts`, pure, no DB)
`checkSql(sql: string): SqlGuardResult` = `{ ok: true, normalizedSql }` | `{ ok: false, code, messagePl }`.
- `normalizedSql` = trimmed input without one trailing `;`.
- Codes, in this order: `too_long` (> 5,000 chars), `parse_error`, `multiple_statements`, `not_select` (anything but a single SELECT; `WITH … SELECT` allowed; PRAGMA, ATTACH, DETACH, VACUUM, INSERT/UPDATE/DELETE/DROP/CREATE/ALTER/REPLACE → `not_select`), `forbidden_function` (`load_extension`, case-insensitive, anywhere), `forbidden_table`.
- Table allow-list: `products`, `customers`, `orders`, `order_items`, `complaints` (main/unqualified) and `app.cases`, `app.proposals`, `app.final_decisions`, `app.v_case_outcomes`. CTE names defined in the same statement are allowed. Anything else (`sqlite_master`, `app.chat_messages`, `app.analytics_*`, `app.jev_requests`, unqualified `cases`, `main.cases`, …) → `forbidden_table`.
- If the parser rejects valid SQLite SELECT syntax that the analytics agent will need (e.g. `strftime`, `date('now')`, window functions, `||`, `CASE`), report it as a contradiction with the exact SQL — do not loosen the guard to "allow when parse fails".
- Polish messages (`messagePl`): `not_select`/`multiple_statements` → "Dozwolone są tylko pojedyncze zapytania SELECT."; `forbidden_table` → "Zapytanie odwołuje się do niedozwolonej tabeli: <name>."; `forbidden_function` → "Zapytanie używa niedozwolonej funkcji."; `parse_error` → "Nie udało się przeanalizować zapytania SQL: <short parser message>."; `too_long` → "Zapytanie jest za długie (limit 5000 znaków)."

### `scripts/sql-runner.mjs` (forked child)
Receives one IPC message `{ labPath, appPath, sql, rowLimit }`, sends one `{ ok: true, columns, rows, rowCount, truncated, durationMs }` or `{ ok: false, code: 'error' | 'rejected', message }`, then exits.
1. `new DatabaseSync(labPath, { readOnly: true })`; `ATTACH` `appPath` as `app` read-only (URI `file:…?mode=ro` or equivalent — verify a write to `app.*` fails), **before** the authorizer is installed.
2. `setAuthorizer`: allow SELECT, RECURSIVE, FUNCTION (deny `load_extension`), READ only when (db `main` and table in the 5 lab tables) or (db `app` and table in `cases`, `proposals`, `final_decisions`, `v_case_outcomes`); deny everything else. Remember that reading a view triggers READ on its base tables.
3. Leftover-text check: `prepare(sql)` of the normalized SQL; `stmt.sourceSQL` must equal it, else `rejected` `multiple_statements`.
4. Run `SELECT * FROM (<sql>) LIMIT <rowLimit + 1>`; `truncated = rows.length > rowLimit`; return only `rowLimit` rows. Use `setReadBigInts(true)` (or catch `ERR_OUT_OF_RANGE`) and convert BigInt to number when safe, else string. Rows as arrays in column order (`stmt.columns()`).
5. Any SQLite error → `{ ok: false, code: 'error', message }`.

### `AnalyticsRunner` (`analytics-runner.ts`, `import 'server-only'`)
`createAnalyticsRunner({ dataDir?, rowLimit?, timeoutMs?, runnerPath? })` (defaults from `getConfig()`; `runnerPath` default `path.resolve(process.cwd(), 'scripts/sql-runner.mjs')`) with `run({ sessionId, sql, attempt }): Promise<AnalyticsRunResult>`:
- `{ ok: true, result: AnalyticsResult }` where `AnalyticsResult = { columns, rows, rowCount, truncated, durationMs, sql }` (ADR 003 §4; `sql` = the normalized SQL actually executed, before wrapping).
- `{ ok: false, code: 'rejected' | 'error' | 'timeout', reason?, messagePl }`. Timeout message: "Zapytanie przekroczyło limit czasu (N s) i zostało przerwane."
- Guard first; a rejection never forks. Otherwise `fork` the runner, send the message, start a kill timer (`timeoutMs`); on timer fire `child.kill()` and resolve `timeout`. The parent must never block (no sync waits).
- Every call writes exactly one audit row via `AuditLog` (status, reject reason, error text, row count, truncated, duration).
- Export the types.

### `AuditLog` (`audit-log.ts`, `import 'server-only'`)
`createAuditLog(dataDir?)` → `{ record(entry): number, listBySession(sessionId): AuditRow[] }`. Writes through `getWriter()`. Besides `CaseRepository`, this is the only module allowed to use the writer (TAC-003-02).

## TDD — red first (Vitest project `unit`, real temp SQLite files, no mocks)
Seed a temp DATA_DIR once per file (`seedOrThrow`), create a few app cases with `CaseRepository` for AC-63.
1. **Guard table** (`sql-guard.test.ts`): every row of ADR 003 §8 "SQL guard static" incl. `SELECT 1 /* */; DELETE FROM complaints`, plus: `select 1;` ok; `DROP TABLE complaints`, `PRAGMA table_info(orders)`, `ATTACH 'x.db' AS y`, `VACUUM`, `INSERT INTO app.cases …`, `UPDATE complaints SET …` → `not_select`; `SELECT * FROM sqlite_master`, `SELECT * FROM app.chat_messages`, `SELECT * FROM app.analytics_audit_log`, `SELECT * FROM cases` (unqualified) → `forbidden_table`; `SELECT load_extension('x')` → `forbidden_function`; 5,001 chars → `too_long`; the three analytics example shapes (Q3 returns of a product in a quarter with accepted count, Q4 complaints per supplier per month with `strftime`, a join of `app.v_case_outcomes` with `products`) → ok.
2. **Runner** (`analytics-runner.test.ts`):
   - `SELECT * FROM order_items LIMIT 200` → 200 rows, `truncated` false; `LIMIT 201` → 200 rows, `truncated` true (rowLimit 200).
   - Endless recursive CTE (`WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) SELECT count(*) FROM r`) with `timeoutMs: 1000` → `timeout` within 1,500 ms; the child PID no longer exists afterwards; while it runs, the parent event loop stays responsive (a `setTimeout(0)`/`setImmediate` probe and a call to `getMeta()` from `src/server/meta.ts`, if importable in the test, each answer in < 200 ms — TAC-003-04); an audit row with status `timeout`.
   - ATTACH write blocked: fork `scripts/sql-runner.mjs` directly (bypassing the guard) with `INSERT INTO app.cases (id) VALUES ('x')` and with `CREATE TEMP TABLE t(x)` → `ok: false`; the case count in `app.db` is unchanged.
   - `SELECT load_extension('x')` sent directly to the child → error (authorizer).
   - AC-63: a query joining `app.v_case_outcomes` (or `app.cases`) with `products` returns the cases created in the test.
   - `DROP TABLE complaints` via `run()` → `rejected`; `SELECT COUNT(*) FROM complaints` still 435; audit row `rejected` with `reject_reason` `not_select` (TAC-003-03 at the runner level).
   - Audit: one row per call, with the session ID, attempt number, SQL text, row count, truncated, duration; rejected and error attempts included.
   - A BigInt-sized value (`SELECT 9007199254740993 AS big`) comes back as a string, not an exception.
3. Migration: fresh `app.db` has both tables and the view; migrations still idempotent.

## Commands
From `app/`: `npx vitest run --project unit tests/unit/db/sql-guard.test.ts tests/unit/db/analytics-runner.test.ts tests/unit/db/migrate.test.ts`, then `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`. Do not run the full `npm test` (the orchestrator does). No model calls in this task, so no API key is needed.

## Concurrent tasks
None. T23 starts after this task is accepted.

## Forbidden
Editing files outside the list; mocks of `node:sqlite`, `child_process` or `fs`; loosening the guard to make a test pass; `git add`, `git commit`, `git stash`, branch switches; reading `course-materials/`; installing packages.

## Report
Files changed; red (with the failing reason) then green for each test group; exit codes of the commands above; the node-sql-parser behaviours you relied on (with the doc source); contradictions with ADR 003.
