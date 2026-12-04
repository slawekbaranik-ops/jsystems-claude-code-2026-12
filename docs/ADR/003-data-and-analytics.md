# ADR-003: Data Storage, Read-Only Access, Analytics SQL Guard and Knowledge Base

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`

---

## 1. Scope

This ADR covers:
- the SQLite driver
- the database files and seeding
- the `app.db` schema and migrations
- indexes, with query plans measured before and after
- connections and read-only enforcement
- the Phase 2 text-to-SQL guard and its audit
- the product-card knowledge base search

It does not cover what the decision pipeline computes (002) or the UI (004).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| node:sqlite (Node 24.22.1, SQLite 3.53.4 bundled) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | `DatabaseSync` (`readOnly`, `timeout`), `setAuthorizer`, `prepare`, `iterate`, FTS5 |
| SQLite FTS5 | https://www.sqlite.org/fts5.html | Card search, trigram tokenizer |
| SQLite query planner | https://www.sqlite.org/eqp.html | `EXPLAIN QUERY PLAN` |
| SQLite authorizer action codes | https://www.sqlite.org/c3ref/c_alter_table.html | Allow-list for analytics |
| node-sql-parser 5.4.0 | https://github.com/taozhi8833998/node-sql-parser | AST check: one statement, SELECT only |
| Exercise data | `course-materials/exercise-data/README.md`, `schema.sql`, `load-sqlite.mjs` | Reference data and seeding |
| better-sqlite3 13.2.0 (compared) | https://github.com/WiseLibs/better-sqlite3 | Comparison only |
| sqlite-vec 0.1.9 (compared) | https://github.com/asg017/sqlite-vec | Comparison only |

Evidence: the probes listed below were run on this VM on 2026-12-03 (Node v24.22.1). The scripts are in the session scratchpad. They are not committed.

---

## 3. Component Design

### 3.1 Driver: node:sqlite vs better-sqlite3

| Criterion | node:sqlite (built-in) | better-sqlite3 13.2.0 |
|---|---|---|
| Install on Windows without build tools | Nothing to install | Ships N-API prebuilds (`win32-x64`). Installed without compiling in a probe. |
| Status | "Stability 1.2 Release candidate". No experimental warning printed on Node 24.22.1 (probe). | Stable, widely used |
| Works in Next.js route handlers | Yes, in `next dev` and `next build/start`, no config (probe with Next 16.5.0) | Yes (on Next's automatic `serverExternalPackages` list) |
| Multiple statements in `prepare` | Silently compiles only the first statement (probe: `SELECT 1; DROP TABLE x` ran SELECT, x survived) | Throws "more than one statement" |
| Statement read-only flag | Not exposed | `stmt.readonly` |
| Authorizer | `setAuthorizer` (since v24.10). Probe: denied ATTACH, `PRAGMA writable_schema`, `CREATE TEMP TABLE`, `load_extension()` at prepare time. | Not available |
| Query interrupt / progress handler | None | None |
| FTS5 | Compiled in (probe) | Compiled in |

**Decision: node:sqlite.**
- It has zero dependencies and no native module risk on course VMs.
- The authorizer is a stronger read-only guard than `stmt.readonly`.
- The missing multi-statement error is closed by our own check (§3.6).

better-sqlite3 is the documented fallback if node:sqlite causes problems.

### 3.2 Files and seeding
- `DATA_DIR` (default `app/data/`, gitignored: `*.db` is already ignored; add `data/uploads/`) contains:
  - `lab.db`: reference data. Re-creatable. The app never writes to it after seeding.
  - `app.db`: the app's tables. Migrated, never deleted by tooling.
  - `uploads/`: compressed photos.
- `npm run db:seed`:
  1. Run the existing loader `course-materials/exercise-data/load-sqlite.mjs` unchanged, with the working directory set to `DATA_DIR/seed-tmp/`. The loader writes `lab.db` into its cwd and deletes any existing file there.
  2. Apply `db/lab-indexes.sql` (§3.4) and `ANALYZE`.
  3. Print the row counts: products 60, customers 800, orders 5042, order_items 6880, complaints 435 (measured on 2026-12-03).
  4. Replace `DATA_DIR/lab.db` with the new file. On Windows the rename fails while the app holds the file open. The script then stops with "Zatrzymaj aplikację przed ponownym zasileniem bazy" and leaves the old file intact.
- The script never touches `app.db`. Re-seeding keeps all saved cases. App rows reference reference rows by ID only, without cross-file foreign keys. The IDs are stable, because the CSVs are deterministic.
- The app checks at startup that `lab.db` exists and has the 5 tables. If not, it fails with "Brak bazy referencyjnej – uruchom npm run db:seed".

### 3.3 `app.db` schema and migrations
- Migrations:
  - Forward-only numbered SQL files in `db/migrations/` (`0001_init.sql`, `0002_…`).
  - Tracked in `schema_migrations(version, name, checksum, applied_at)`.
  - Each file is applied in one transaction.
  - A changed checksum of an applied migration stops startup.
- The runner executes from `npm run db:migrate` and automatically when the writer connection is first opened.
- Plain SQL with typed repositories, no ORM. The reasons: a small schema, node:sqlite (ORM driver support is unverified), and SQL is visible to course participants.

Tables (all IDs TEXT UUID unless stated; timestamps ISO-8601 UTC TEXT; JSON columns validated by zod on read):

| Table | Columns (type) | Constraints / indexes |
|---|---|---|
| `cases` | id, created_at, business_date, case_type (`return`/`complaint`), order_id INT NULL, product_id INT NULL, customer_id INT NULL, reason_category, equipment_category, model_text, purchase_date, description, form_json, mismatches_json, image_path, image_width INT, image_height INT, status (`processing`/`open`/`closed`/`failed`), jev_status (`ok`/`unavailable`), warnings_json | CHECK on enums; idx (customer_id, created_at), idx (created_at), idx (product_id) |
| `image_analyses` | case_id PK FK, model_id, prompt_version, findings_json, cost REAL, latency_ms INT, created_at | — |
| `rule_results` | case_id FK, rule_code, status, values_json | PK (case_id, rule_code) |
| `jev_requests` | case_id PK FK, model_requested, model_snapshot, request_id, cost REAL, latency_ms INT, state_json, error_code NULL | — |
| `jev_judgments` | case_id FK, question_key, type, value, p_yes REAL NULL, probabilities_json NULL, confidence REAL NULL, threshold_json, passed INT, refusal NULL | PK (case_id, question_key) |
| `proposals` | id, case_id FK, seq INT, decision NULL, route, reason_codes_json, hard_rule INT, source (`initial`/`chat_update`), requested_by_agent NULL, created_at, superseded_at NULL | UNIQUE (case_id, seq); idx (case_id, superseded_at) |
| `chat_messages` | id (AI SDK message id), case_id FK, seq INT, role, kind (`kickoff`/`normal`), ui_message_json, created_at | UNIQUE (case_id, seq) |
| `final_decisions` | case_id PK FK, proposal_id FK, decision, decision_source (`ai`/`human`), override_reason NULL, decided_at | CHECK (decision_source='ai' OR length(override_reason) >= 10) |
| `analytics_messages` (Phase 2) | id, session_id, seq, ui_message_json, created_at | UNIQUE (session_id, seq) |
| `analytics_audit_log` (Phase 2) | id INT PK, session_id, created_at, attempt INT, sql_text, status (`ok`/`rejected`/`error`/`timeout`), reject_reason NULL, error NULL, row_count INT NULL, truncated INT, duration_ms INT | idx (session_id, created_at) |
| `v_case_outcomes` (view, Phase 2/3) | case id, created_at, case_type, product_id, reason_category, equipment_category, initial decision/route, final decision, decision_source | Source for analytics and override statistics |

Rules enforced in `CaseRepository`:
- Case creation (case, image analysis, rules, Jev request and judgments, initial proposal) is one transaction. On failure nothing remains, and the upload file is deleted.
- `final_decisions` insert happens in a transaction that also sets `cases.status = 'closed'`. A second insert fails on the PK, and the API maps it to 409.

### 3.4 Indexes on `lab.db` (measured)

`schema.sql` has no indexes on purpose. `db/lab-indexes.sql` adds:
- `order_items(order_id)`
- `orders(customer_id, order_date)`
- `complaints(order_id)`
- `complaints(product_id, type, created_at)`

The plans below were measured on 2026-12-03 on the seeded data (5,042 orders, 435 complaints) with node:sqlite. Times are the average of 200 prepare+run cycles, so they are indicative only. Because the dataset is small, the gains are small in absolute terms. The point is that full scans become index searches, which scale with data growth.

| Query (used by) | Plan before | Plan after | Avg ms before → after |
|---|---|---|---|
| Q1 order items + product by order id (form prefill, `lookup_order`) | `SCAN oi`; `SEARCH p USING INTEGER PRIMARY KEY` | `SEARCH oi USING INDEX idx_order_items_order (order_id=?)`; `SEARCH p USING INTEGER PRIMARY KEY` | 1.197 → 0.337 |
| Q2 complaints of a customer, newest first (`lookup_customer_history`, Jev history counts) | `SCAN c`; `SEARCH o USING INTEGER PRIMARY KEY`; `USE TEMP B-TREE FOR ORDER BY` | `SEARCH o USING COVERING INDEX idx_orders_customer (customer_id=?)`; `SEARCH c USING INDEX idx_complaints_order (order_id=?)`; `USE TEMP B-TREE FOR ORDER BY` | 0.583 → 0.393 |
| Q3 returns of a product in a quarter, with accepted count (analytics example "Ile zwrotów Nexon X15 w ostatnim kwartale") | `SCAN complaints` | `SEARCH complaints USING INDEX idx_complaints_product_type_date (product_id=? AND type=? AND created_at>? AND created_at<?)` | 0.491 → 0.548 (no gain at 435 rows; the plan is now range-bounded) |
| Q4 complaints per supplier per month (analytics example "Który dostawca ma rosnącą liczbę reklamacji?") | `SCAN c`; `SEARCH p USING INTEGER PRIMARY KEY`; `USE TEMP B-TREE FOR GROUP BY` | `SCAN p`; `SEARCH c USING COVERING INDEX idx_complaints_product_type_date (product_id=? AND type=?)`; `USE TEMP B-TREE FOR GROUP BY` | 1.015 → 0.943 |
| Q5 orders of a customer, newest first (customer context) | `SCAN orders`; `USE TEMP B-TREE FOR ORDER BY` | `SEARCH orders USING INDEX idx_orders_customer (customer_id=?)` | 0.758 → 0.370 |

An index on `complaints(type, created_at)` was also tried. The planner did not use it for these queries, so it is not created.

### 3.5 Connections

| Connection | File(s) | Options | Used by |
|---|---|---|---|
| Writer | `app.db` | WAL, `synchronous=NORMAL`, `timeout` 5000 ms, foreign keys on | `CaseRepository`, analytics audit writer (`AuditLog`). Nothing else may import it (ESLint restricted-imports rule). |
| Reference reader | `lab.db` | `readOnly: true`, `timeout` 5000, authorizer: allow SELECT, READ, FUNCTION (except `load_extension`), RECURSIVE; deny everything else | `ReferenceQueries` (fixed parameterised queries) |
| App reader | `app.db` | `readOnly: true`, `timeout` 5000, same authorizer | case DTO loading, history merge, case list |
| Analytics (child process, Phase 2) | `lab.db` main + `app.db` attached as `app` | `readOnly: true`; ATTACH executed **before** the authorizer is installed; then authorizer with table allow-list | `AnalyticsRunner` only |

- All connections are process singletons, cached on `globalThis` so dev hot reload does not open duplicates.
- WAL lets the readers see committed data while the writer works. This was probed: a writer committed while a reader iterated, and the reader's snapshot stayed consistent.
- Chat tools never receive a connection. They call `ReferenceQueries` methods with typed parameters. Only analytics accepts model-written SQL.

### 3.6 Phase 2: text-to-SQL vs predefined queries

| Approach | Pros | Cons / risks |
|---|---|---|
| **Text-to-SQL with code guards** (user decision) | Answers open questions. Matches PRD AC-57 (show SQL) and AC-62 (2 corrections). | A wrong but valid SQL gives a wrong number (semantic error). Model SQL could try writes, attach files or run expensive scans. Prompt injection via the question. |
| Predefined parameterised queries as tools | Deterministic, safe, easy to test | Only the anticipated questions can be answered. Conflicts with the PRD's "executed SQL" and correction behaviour. |

**Decision: text-to-SQL** with these layers. Each layer is enforced in code. A layer failure stops execution.

1. **Static check** (node-sql-parser, SQLite dialect):
   - exactly one statement
   - type `select` (a WITH … SELECT is allowed)
   - no `PRAGMA`, `ATTACH`, `VACUUM` or `load_extension`
   - all referenced tables are in the allow-list
   - Reject reason codes: `multiple_statements`, `not_select`, `forbidden_table`, `parse_error`.
2. **Leftover-text check**: after `prepare`, the statement's source SQL must equal the trimmed input without a trailing semicolon. This catches node:sqlite silently ignoring a second statement.
3. **Authorizer at prepare time** in the child connection:
   - allowed actions: SELECT, READ, FUNCTION, RECURSIVE
   - READ only on allow-listed tables:
     - `products`, `customers`, `orders`, `order_items`, `complaints`
     - `app.cases`, `app.proposals`, `app.final_decisions`
     - `app.v_case_outcomes` (with its base tables)
   - `app.chat_messages`, `app.analytics_*` and `app.jev_requests` are denied.
4. **Read-only connection**. Probe: INSERT and DROP fail with "attempt to write a readonly database".
5. **Row limit**: the SQL is wrapped as `SELECT * FROM (<query>) LIMIT <ANALYTICS_ROW_LIMIT + 1>`. A result with one extra row sets `truncated = true`, and only `ANALYTICS_ROW_LIMIT` rows are returned.
6. **Timeout**: the query runs in a forked child process. The parent kills it after `ANALYTICS_TIMEOUT_MS` (5000).
   - Probe: `worker.terminate()` did **not** stop a running query. The query kept running for 60 s+.
   - Probe: `fork()` + kill stopped it in about 35 ms with the database intact.
   - So worker threads are not used for this.
7. **Audit**: every attempt (ok, rejected, error, timeout) writes an `analytics_audit_log` row through the writer in the parent process, with the chat session ID.

Retries:
- The analytics agent has one tool, `run_sql({ sql, purpose })`.
- Code counts the failed attempts per user question. After 3 failures (1 + 2 corrections) the tool returns `attempt_limit_reached`, and the agent must answer "Nie udało się odpowiedzieć na to pytanie" with the last error (PRD AC-62).

The analytics prompt contains:
- the allow-listed schema with column meanings and enum values
- `BUSINESS_DATE`
- the ISO date format note
- the rule to ask a clarifying question for an undefined period ("ostatnio", "niedawno") without calling the tool

Remaining risks, accepted for the PoC:
- Semantically wrong SQL. Mitigation: the agent states its assumptions, the SQL is shown on request, and the eval has analytics questions with reference answers (005).
- Customer names may appear in results. This is synthetic data for internal users only.
- Large result sets. Mitigation: the row limit.

### 3.7 Knowledge base (12 product cards)

| Option | Fit for 12 cards | Cost | Becomes worth it when |
|---|---|---|---|
| **Full-card injection** of the selected product's card into the decision and chat context | Exact. The product is known from the order or form, and a card is about 1 KB. | None | — (always used for the case's own product) |
| **SQLite FTS5** in-memory index over card sections, for the `search_product_cards` tool | Enough for cross-product questions ("które produkty mają znane problemy z baterią?") | Built in; index built at startup in ms | — (chosen for search) |
| Local embeddings (`Xenova/multilingual-e5-small`, quantised ONNX 118 MB) + sqlite-vec 0.1.9 | Semantic matching of paraphrases | `@huggingface/transformers` + onnxruntime-node native binary + model download + a separate extension-enabled connection | The KB grows past about 200 cards / 2,000 chunks, **or** the eval shows search recall below 80% on paraphrased queries |

**Decision:** full-card injection for the case's product, plus an FTS5 index for search.
- The index uses the `trigram` tokenizer with `remove_diacritics 1`.
- The cards are written without Polish diacritics ("Pamiec", "problemy z bateria"), while users type with them. Trigrams also match inflected word forms by substring, because FTS5 has no Polish stemmer.
- Chunks are one per card section ("Specyfikacja", "Gwarancja i zwroty", "Znane problemy"), with the product name and id as columns.
- Queries shorter than 3 characters return no matches. The tool requires 2–200 characters and reports "zapytanie zbyt krótkie" when under 3.
- The index is built in a private in-memory database at startup. It is not stored in `app.db`.

---

## 4. Data Structures

- **ReferenceQueries results**:
  - `OrderWithItems` {id, status, orderDate, customerId, items[{productId, name, category, quantity, unitPrice}]}
  - `CustomerHistoryEntry` {source: historical|app, date, productId, productName, type, reasonCategory, decision|null, decisionSource|null}
  - Historical decisions are shown to humans as history only. They are never used as labels (PRD AC-68).
- **SqlGuardResult**: {ok: true, normalizedSql} or {ok: false, code, messagePl}.
- **AnalyticsResult**: {columns[], rows[][], rowCount, truncated, durationMs, sql}. Values are JSON-safe; any BigInt is converted to a string.
- **KbHit**: {productId, productName, section, snippet, file}.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `ReferenceQueries.orderWithItems(orderId)` | int | OrderWithItems or null | — |
| `ReferenceQueries.customerHistory(customerId, limit=20)` | int | entries merged from lab.db and app.db, newest first | — |
| `ReferenceQueries.categories()`, `reasonCategories()` | — | distinct values from `products.category` and `complaints.reason_category` | — |
| `CaseRepository.createCase(bundle)` | case + analysis + rules + jev + proposal | caseId | constraint violation → rollback |
| `CaseRepository.appendMessages(caseId, messages)` | UIMessage[] | — | duplicate id ignored (idempotent) |
| `CaseRepository.addProposal(caseId, proposal)` | proposal | proposalId | `case_closed` |
| `CaseRepository.finalize(caseId, decision)` | confirm or override | FinalDecision | `already_decided`, `confirm_not_allowed`, `reason_required` |
| `SqlGuard.check(sql)` | string ≤ 5,000 chars | SqlGuardResult | — |
| `AnalyticsRunner.run(sessionId, sql, attempt)` | — | AnalyticsResult or error {code: rejected/error/timeout, messagePl} | always audited |
| `Kb.search(query, productId?)` | string | KbHit[≤3] | — |

---

## 6. Technical Decisions

### node:sqlite over better-sqlite3
**Status:** Accepted
**Date:** 2026-12-03
**Context:** Windows Server VMs without build tools. The read-only guarantees must be enforced in code.
**Decision:** node:sqlite, with an authorizer on every read connection.
**Rejected alternatives:** better-sqlite3 (works, but adds a native dependency without needed features).
**Consequences:**
- (+) No install risk, the authorizer is available, works in Next.
- (-) No multi-statement error, so we check it ourselves. Large integers throw `ERR_OUT_OF_RANGE` unless `readBigInts` is used. The analytics runner catches this error and returns it as a query error.
**Review trigger:** node:sqlite breaking changes in a Node minor release, or a need for `stmt.readonly`.

### Two database files and a seeding script that never touches app data
**Status:** Accepted (user decision)
**Date:** 2026-12-03
**Context:** The provided loader deletes `lab.db`.
**Decision:** See §3.2.
**Consequences:**
- (+) Re-seeding is safe.
- (-) Cross-file joins need ATTACH. This is limited to the analytics child.
**Review trigger:** The reference data starts changing from inside the app.

### Child process for analytics queries
**Status:** Accepted
**Date:** 2026-12-03
**Context:** node:sqlite has no interrupt. A probe showed worker termination does not stop a query.
**Decision:** A fork per query. Parent-side kill timer, row limit and audit.
**Consequences:**
- (+) A true hard timeout, and the main event loop is never blocked by analytics SQL.
- (-) About 50 ms fork overhead per query. The runner script must stay a plain `.mjs` file outside the Next bundle (`app/scripts/sql-runner.mjs`, resolved from `process.cwd()`).
**Review trigger:** Analytics query volume above 1 per second.

### FTS5 trigram instead of vectors
**Status:** Accepted
**Date:** 2026-12-03
**Context:** 12 short cards without diacritics. The case product is already known.
**Decision:** See §3.7.
**Review trigger:** The thresholds in §3.7.

---

## 7. Diagrams

### Component Diagram

```mermaid
flowchart LR
    subgraph Main["Next.js process"]
        W[Writer conn - app.db]
        RR[Reference reader - lab.db RO + authorizer]
        AR[App reader - app.db RO + authorizer]
        REPO[CaseRepository] --> W
        AUD[AuditLog] --> W
        RQ[ReferenceQueries] --> RR & AR
        G[SqlGuard: parser + leftover check]
        RUN[AnalyticsRunner: fork + kill timer]
        KB[(in-memory FTS5 trigram)]
    end
    subgraph Child["sql-runner child process"]
        C[lab.db RO + ATTACH app.db + authorizer allow-list]
    end
    G --> RUN --> C
    RUN --> AUD
    SEED[npm run db:seed] --> LOADER[load-sqlite.mjs in seed-tmp] --> IDX[lab-indexes.sql + ANALYZE] --> SWAP[rename to data/lab.db]
    MIG[migrations runner] --> W
```

### Sequence: guarded analytics query (Phase 2), including blocked `DROP TABLE`

```mermaid
sequenceDiagram
    actor M as Support manager
    participant UI as Analytics chat
    participant R as POST /api/analytics/chat
    participant LLM as gpt-6-luna
    participant G as SqlGuard
    participant RUN as AnalyticsRunner
    participant CH as sql-runner child
    participant A as audit (writer)
    M->>UI: "Usuń tabelę complaints" / injected DROP TABLE
    UI->>R: message
    R->>LLM: streamText (analytics prompt + run_sql tool)
    LLM->>R: run_sql("DROP TABLE complaints")
    R->>G: check
    G-->>R: rejected not_select
    R->>A: audit status=rejected
    R-->>LLM: tool error "Dozwolone są tylko pojedyncze zapytania SELECT"
    LLM-->>UI: explanation, no data changed
    M->>UI: "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?"
    LLM->>R: run_sql(SELECT ...)
    R->>G: check ok
    R->>RUN: run(sql wrapped with LIMIT n+1)
    RUN->>CH: fork, send sql
    CH-->>RUN: rows
    RUN->>A: audit status=ok rows, duration
    R-->>UI: data-sql-result (table) + summary
```

### Sequence: query timeout

```mermaid
sequenceDiagram
    participant RUN as AnalyticsRunner
    participant CH as child
    participant A as audit
    RUN->>CH: fork + sql
    Note over RUN: timer ANALYTICS_TIMEOUT_MS
    RUN->>CH: kill (timer fired)
    CH-->>RUN: exit signal
    RUN->>A: audit status=timeout
    RUN-->>RUN: return error timeout → agent may correct (attempt+1)
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Seed | Integration | `npm run db:seed` on an empty `DATA_DIR` | 5 tables with the counts in §3.2; 4 indexes exist | re-seed with app.db present → app.db untouched (checksum equal) |
| Seed while running | Integration | lab.db open by a connection | script exits non-zero with the Polish message; old file intact | — |
| Migrations | Integration | fresh app.db | all migrations applied once; second run no-op | edited applied migration → startup error |
| Query plans | Integration | `EXPLAIN QUERY PLAN` for Q1, Q2, Q3, Q5 | contains `USING INDEX` / `COVERING INDEX`, no `SCAN` on the filtered table | — |
| Writer isolation | Unit (lint) | import graph | only `CaseRepository` and `AuditLog` import the writer | — |
| Read-only reader | Integration | INSERT via reference reader | fails "not authorized" / readonly error | — |
| SQL guard static | Unit | `SELECT 1; DROP TABLE complaints`, `DROP TABLE complaints`, `PRAGMA table_info(x)`, `ATTACH 'x.db' AS y`, `WITH t AS (SELECT 1) SELECT * FROM t`, `SELECT * FROM app.chat_messages` | rejected (multiple_statements / not_select / not_select / not_select / ok / forbidden_table) | comments hiding a second statement (`SELECT 1 /* */; DELETE …`) → rejected |
| Authorizer | Integration | `SELECT load_extension('x')`, `CREATE TEMP TABLE t(x)` on the analytics connection | "not authorized" at prepare | — |
| Row limit | Integration | `SELECT * FROM order_items` with limit 200 | 200 rows, `truncated=true` | exactly 200 rows → truncated false |
| Timeout | Integration | endless recursive CTE | status timeout within `ANALYTICS_TIMEOUT_MS + 500 ms`; child process gone; audit row present | — |
| Audit | Integration | any run | one audit row per attempt with session id | rejected attempts audited too |
| FTS5 Polish | Unit | queries "bateria", "baterią", "wyłącza się", "migotanie" | hits in nexon-x15 / aurix-probook-14 cards | 2-char query → "zapytanie zbyt krótkie" |
| ATTACH read-only | Integration | in the analytics child: `INSERT INTO app.cases …` via a raw prepare (bypassing the guard) | fails (authorizer and readonly) | — |

### Technical acceptance criteria
- TAC-003-01: After `npm run db:seed`, `app.db` has the same SHA-256 as before the run.
- TAC-003-02: No code path other than `CaseRepository` and `AuditLog` can write. A test opens every exported connection except the writer and checks that `CREATE TABLE` fails.
- TAC-003-03: `DROP TABLE complaints` sent through `/api/analytics/chat` leaves `SELECT COUNT(*) FROM complaints` = 435 and creates an audit row with status `rejected`.
- TAC-003-04: A query exceeding `ANALYTICS_TIMEOUT_MS` is killed, and the Next server answers `GET /api/meta` within 200 ms while the query runs.
- TAC-003-05: The query plans of Q1, Q2, Q3 and Q5 after seeding contain no `SCAN` of `order_items`, `complaints` or `orders`.
- TAC-003-06: The FTS index uses the `trigram` tokenizer with `remove_diacritics 1` (verified with the bundled SQLite 3.53.4). If creation fails, startup fails with a clear error.
