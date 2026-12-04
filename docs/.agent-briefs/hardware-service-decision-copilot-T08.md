# Brief T08 — Database layer

Plan row T08. Sources: [ADR 003 §3.2–3.5, §4, §5](../ADR/003-data-and-analytics.md), [ADR 000 §5](../ADR/000-main-architecture.md), TAC-003-01/02/05 (ADR 003 §8), [ADR 006](../ADR/006-plan-clarifications.md) B-03, B-06. Node docs: https://nodejs.org/docs/latest-v24.x/api/sqlite.html (check `DatabaseSync` options `readOnly`, `timeout`, `setAuthorizer`, constants).

## Goal
`npm run db:seed` builds `app/data/lab.db` with indexes. Migrations create `app.db`. Read-only connections reject writes. `ReferenceQueries` and `CaseRepository` work.

## Editable files
`app/src/server/db/**` (except the Phase 2 files `sql-guard.ts`, `analytics-runner.ts`, `audit-log.ts`), `app/db/migrations/0001_init.sql`, `app/db/lab-indexes.sql`, `app/scripts/seed.mjs`, `app/scripts/migrate.mjs`, `app/tests/unit/db/**`.

## Contracts
Frozen shared types in `app/src/shared/` (case-dto, proposal, rules, jev, image-findings, order, enums). Config via `app/src/server/config.ts` (`getConfig()`), but every module must also accept an explicit `dataDir` so tests use temp dirs. If something is missing in shared, stop and report.

## Seed (`scripts/seed.mjs`, plain Node ESM)
ADR 003 §3.2 steps 1–4 exactly: run `../course-materials/exercise-data/load-sqlite.mjs` unchanged with cwd `DATA_DIR/seed-tmp/` (resolve `EXERCISE_DATA_DIR`, default `../course-materials/exercise-data` relative to `app/`; `DATA_DIR` default `./data`); apply `db/lab-indexes.sql` + `ANALYZE`; print counts (products 60, customers 800, orders 5042, order_items 6880, complaints 435) and fail if they differ; replace `DATA_DIR/lab.db` via rename; on failure because the file is held open (EBUSY/EPERM) print "Zatrzymaj aplikację przed ponownym zasileniem bazy", leave the old file, exit 1. Never touch `app.db`. Read the loader first to see what it expects (cwd, args).
`db/lab-indexes.sql`: the 4 indexes of ADR 003 §3.4 with names `idx_order_items_order`, `idx_orders_customer`, `idx_complaints_order`, `idx_complaints_product_type_date`.

## Migrations
`db/migrations/0001_init.sql`: Phase 1 tables of ADR 003 §3.3 (`cases`, `image_analyses`, `rule_results`, `jev_requests`, `jev_judgments`, `proposals`, `chat_messages`, `final_decisions`) with the listed columns, CHECK constraints on enums, indexes and the `final_decisions` CHECK. No Phase 2 tables/views (T22 adds 0002). `src/server/db/migrate.ts`: forward-only runner with `schema_migrations(version, name, checksum, applied_at)`, one transaction per file, a changed checksum of an applied file throws; runs automatically when the writer opens; `scripts/migrate.mjs` runs it from the CLI (plain .mjs; may duplicate the small runner logic or import compiled code — choose the simplest that works without a build step; Node 24 can run `.ts` with type stripping only if no TS-only syntax: verify).

## Connections (`connections.ts`, ADR 003 §3.5)
Writer (`app.db`: WAL, synchronous=NORMAL, timeout 5000, foreign_keys ON), reference reader (`lab.db`, readOnly, authorizer allowing only SELECT, READ, FUNCTION except `load_extension`, RECURSIVE), app reader (`app.db`, readOnly, same authorizer). Singletons cached on `globalThis` keyed by dataDir; `closeAll()` for tests. Startup check: `lab.db` exists with the 5 tables else throw "Brak bazy referencyjnej – uruchom npm run db:seed". All server modules `import 'server-only'`.

## ReferenceQueries (ADR 003 §4–5)
`orderWithItems(orderId)` → OrderWithItems | null (Q1); `customerHistory(customerId, limit = 20)` → merged lab.db complaints (via orders.customer_id) + app.db cases (with final decision if any), newest first (Q2); `customerHistoryCounts(customerId)` → `{ prior_returns, prior_complaints, prior_same_product(productId), prior_reason_categories[] }` (for Jev); `orderLookupView(orderId)` → shared `OrderLookupView` incl. earlier case counts; `product(productId)`; `categories()`, `reasonCategories()` (distinct, sorted).

## CaseRepository (only writer of case tables)
`createCase(bundle)` — one transaction inserting case, image analysis, 6 rules, jev request + judgments (or jev_status unavailable), initial proposal; returns caseId; on error rollback (upload deletion is the caller's job, but expose the failure). `appendMessages(caseId, messages)` idempotent by message id with increasing seq. `addProposal(caseId, routingResult, source, requestedByAgent)` supersedes the current one; throws `case_closed` on a closed case. `finalize(caseId, req)` → confirm (only when current proposal route = auto and decision non-null, else `confirm_not_allowed`) / override (reason ≥ 10 else `reason_required`); inserts `final_decisions` and sets `cases.status='closed'` in one transaction; second call → `already_decided`. `getCaseDTO(caseId)` (via app reader; JSON columns validated with shared zod schemas) and `listCases({limit, cursor})` → `CaseListRow[]` newest first. Errors are a typed `RepositoryError` with `code`.

## TDD — red first (Vitest project `unit`, real temp SQLite files, B-06)
Tests seed a temp DATA_DIR once per file (call the seed script with `DATA_DIR` env via `execFileSync('node', …)`; ~seconds).
- seed counts; re-seed leaves the `app.db` file hash unchanged; re-seed while `lab.db` is held open by a `DatabaseSync` in the test → exit 1 with the Polish message and the old file intact (Windows file lock behaviour — if Node opens SQLite without an exclusive lock and rename succeeds, report it as a contradiction instead of faking it).
- migrations idempotent (run twice → one row per version); changed checksum → throws.
- `EXPLAIN QUERY PLAN` for Q1, Q2, Q3, Q5 contains no `SCAN` on the indexed tables (Q3 = returns of a product in a quarter; Q5 = orders of a customer newest first; write them as in ADR 003 §3.4).
- writes via the reference reader and the app reader fail (INSERT/DROP/ATTACH denied).
- `finalize` twice → `already_decided`; confirm on route human → `confirm_not_allowed`; override with 9 chars → `reason_required`; `addProposal` on closed → `case_closed`.
- createCase round trip → getCaseDTO returns 6 rules, 4 judgments, 1 proposal; a constraint failure mid-transaction leaves no rows.
- customerHistory merges historical and app cases newest first.

## Verification
From `app/`: `npm run db:seed` (prints counts), `npm run db:migrate`, `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`. Report exit codes. `app/data/` must stay untracked (`*.db` is ignored; check `git status --short`).

## Concurrent tasks (G1)
T05, T06, T07, T09, R1 — disjoint files.

## Forbidden
git add/commit/stash/branch switch; editing other files; modifying anything in `course-materials/`.

## Report
Files, red excerpt, green counts, seed output, EXPLAIN plans, exit codes, contradictions.
