# ADR: Hardware Service Decision Copilot — Main Architecture

**Date:** 2026-12-03
**Status:** Accepted
**PRD:** [docs/PRD.md](../PRD.md)

---

## 1. Overview

This ADR set defines how to build the Hardware Service Decision Copilot PoC described in the PRD: a support agent submits a return or complaint form with one photo. The system then analyses the photo with a multimodal LLM, evaluates deterministic rules in code, asks the decision model Jev for typed judgments with probabilities, routes the case in code, and lets a reasoning LLM write the first chat message and continue a chat with read-only tools. The support agent confirms or overrides the proposal, and every case is persisted. Phase 2 adds a text-to-SQL analytics chat, and Phase 3 adds override statistics.

This file is the system overview. The detailed decisions are in:

| File | Area |
|---|---|
| [001-llm-and-chat.md](001-llm-and-chat.md) | AI SDK, OpenRouter access, image analysis, decision agent, chat and tools, option comparison |
| [002-decision-engine.md](002-decision-engine.md) | Rules in code, Jev questions, case state, thresholds, routing |
| [003-data-and-analytics.md](003-data-and-analytics.md) | SQLite driver, two database files, seeding, migrations, indexes, read-only access, SQL guard, knowledge base |
| [004-frontend-and-scaffold.md](004-frontend-and-scaffold.md) | Project initialisation, Next.js App Router, UI components, screens |
| [005-testing-and-evaluation.md](005-testing-and-evaluation.md) | Real-endpoint test policy, test layers, evaluation set, manual QA |

Decisions agreed with the user on 2026-12-03:

| Topic | Decision |
|---|---|
| Database files | A separate `app.db` holds the app's own tables. `lab.db` holds the reference data and can be re-seeded. |
| Analytics | Text-to-SQL with guards in code (Phase 2). |
| Deployment | Local only on the course VM, 1–3 concurrent users. |
| LLM | One `LLM_MODEL` (`openai/gpt-6-luna`) for image analysis, the decision agent and chat. |
| Photo storage | Only the compressed copy is kept on disk. The original is discarded. |
| Tests | Every automated test layer that involves a model calls the **real** OpenRouter LLM and Jev endpoints. There is one test command and no mock-only path. |

---

## 2. Technology Documentation References

Versions are the npm `latest` versions on 2026-12-03.

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| AI SDK (`ai` 7.x, `@ai-sdk/react` 4.x) | `/vercel/ai` | streamText, structured output, tools, UI message streams, useChat |
| OpenRouter AI SDK provider (`@openrouter/ai-sdk-provider` 3.x) | `/openrouterteam/ai-sdk-provider` | LLM access through OpenRouter: reasoning, usage, cost |
| Next.js 16.x | `/vercel/next.js` | App Router, route handlers, create-next-app |
| AI SDK v7 migration guide | https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0 | v7 names (see 001 §6) |
| OpenRouter docs | https://openrouter.ai/docs (index: https://openrouter.ai/docs/_llms/docs.txt) | Auth, errors, limits, structured outputs, images, reasoning |
| OpenRouter Decisions API (Jev) | https://openrouter.ai/docs/guides/community/jev-tutorial | Jev requests and responses |
| TypeSafe docs (Jev) | https://docs.typesafe.ai/llms.txt | Question types, probabilities, limits |
| node:sqlite (Node 24) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | Database driver, authorizer, FTS5 |
| sharp 0.35 | https://sharp.pixelplumbing.com | Image decoding, rotation, resize, re-encoding |
| node-sql-parser 5.x | https://github.com/taozhi8833998/node-sql-parser | First layer of the SQL guard (Phase 2) |
| shadcn/ui + AI Elements patterns | https://ui.shadcn.com/docs/ai-elements | Chat UI building blocks |
| Tailwind CSS 4 | https://tailwindcss.com/docs | Styling with design tokens |
| Vitest 5 | https://nextjs.org/docs/app/guides/testing/vitest | Unit and integration tests |
| Playwright 1.65 | https://nextjs.org/docs/app/guides/testing/playwright | E2E tests |

---

## 3. System Architecture

### Architecture pattern
A single Next.js App Router application (a modular monolith) running as one Node.js process on the course VM. Server code lives in route handlers and server-only modules. Domain logic (rules, routing) is framework-free TypeScript. Persistence uses two local SQLite files through the built-in `node:sqlite`. Analytics SQL runs in a short-lived child process that can be killed.

### Repository structure
The application lives in `app/` of this repository. Paths below are relative to `app/`.

| Path | Content |
|---|---|
| `src/app/` | Pages (`/`, `/cases`, `/cases/[id]`, `/analytics` (Phase 2), `/stats/overrides` (Phase 3)) and route handlers under `src/app/api/` |
| `src/components/` | UI: `ui/` (shadcn), `chat/` (AI Elements patterns), `case/` (form, decision panel) |
| `src/server/domain/` | Pure logic: business date, rules, routing, threshold evaluation. It must not import Next.js, the AI SDK or database code. |
| `src/server/ai/` | OpenRouter provider setup, image analysis, decision agent, chat agent, prompts loader |
| `src/server/jev/` | Jev HTTP client, question definitions, case-state builder |
| `src/server/db/` | Connections, migrations runner, repositories, read-only query service, SQL guard, analytics child-process runner |
| `src/server/kb/` | Product card loader, known-issues config, FTS5 search |
| `src/server/images/` | Upload validation and compression |
| `src/prompts/` | Versioned prompt files: image analysis (return or complaint), decision agent (return or complaint), chat, analytics |
| `config/` | `decision-thresholds.json`, `known-issues.json` (committed) |
| `db/migrations/` | Numbered SQL migrations for `app.db`; `db/lab-indexes.sql` for `lab.db` |
| `eval/` | `cases.jsonl`, eval runner, `reports/` (gitignored) |
| `tests/` | `unit/`, `integration/`, `e2e/` |
| `data/` (gitignored) | `lab.db`, `app.db`, `uploads/` |
| `AGENTS.md` | Stack-specific agent rules (created by create-next-app, then extended) |

Shared documents outside `app/`: `docs/policies/returns-policy.md`, `docs/policies/complaints-policy.md` (Phase 1 deliverables), `course-materials/exercise-data/` (CSV, schema, loader, `kb/`), `assets/example-images/` (test photos).

### Technology stack

| Layer | Technology | Reason |
|---|---|---|
| Runtime | Node.js 24.22.1 (installed on the VM), npm 11 | Already present. It meets AI SDK 7 (Node ≥22) and Vitest 5 (Node ≥24.15). |
| Web framework | Next.js 16 App Router, TypeScript `strict` | Course stack. Frontend and backend in one process. |
| UI | React 19, Tailwind CSS 4, shadcn/ui, AI Elements patterns from shadcn/ui | Streaming chat building blocks without a separate runtime layer |
| AI orchestration | AI SDK 7 (`ai`, `@ai-sdk/react`) + `@openrouter/ai-sdk-provider` 3 | Streaming, tools, structured output and image parts through one API |
| LLM | `openai/gpt-6-luna` via OpenRouter | Image input, tools, structured outputs and reasoning in one model; low price |
| Decision model | `typesafe/jev-1.13` via OpenRouter Decisions API (plain HTTP) | Typed judgments with raw probabilities; pinned version |
| Database | SQLite via built-in `node:sqlite` | No native build. Includes an authorizer and FTS5. Works in Next route handlers (probed). |
| Image processing | sharp 0.35 (prebuilt win32-x64) | Sniffs the real format, applies EXIF rotation, resizes, re-encodes |
| Validation | zod 4 | Schemas shared by forms, route handlers, structured output and tools |
| SQL guard (Phase 2) | node-sql-parser + node:sqlite authorizer + read-only connection + child-process timeout | Layered enforcement in code |
| Tests | Vitest 5, Playwright 1.65, Playwright CLI for manual QA | Course standard |

---

## 4. Module Structure & Dependencies

Dependency direction: `app (pages, route handlers)` → `server services` → `domain`. Services may depend on `db`, `ai`, `jev`, `kb` and `images`. `domain` depends on nothing. UI components depend only on shared types and zod schemas from `src/shared/`. There are no circular dependencies, and no server module is imported by client components.

| Module | Responsibility | Depends on | Used by |
|---|---|---|---|
| `shared` | zod schemas and TS types: form, case DTO, rule result, Jev judgment, proposal, UI message types | zod | everything |
| `domain/dates` | Business date, days since purchase, add-months-with-clamp, batch-period check | — | `domain/rules` |
| `domain/rules` | R1–R6 evaluation from facts (PRD §11.2) | `domain/dates`, `shared` | `CaseService` |
| `domain/routing` | Hard rules + thresholds → proposed decision, route, reason codes (PRD §11.4) | `shared` | `CaseService`, `ProposalTool` |
| `images` | Validate, sniff, rotate, resize, encode, store | sharp | `CaseService` |
| `kb` | Load cards, known-issues config, FTS5 index in memory, card lookup by product | node:sqlite, fs | `CaseService`, chat tools |
| `jev` | Build the compact case state, send the 4 questions, parse and validate the answers, retry | fetch, zod | `CaseService` |
| `ai` | Provider factory; `analyzeImage`, `streamDecisionAgent`, `streamChat`, `streamAnalytics` | AI SDK, provider, prompts | route handlers, `CaseService` |
| `db/connections` | Writer (`app.db`), reader (`lab.db` + `app.db`, read-only, authorizer) | node:sqlite | repositories |
| `db/CaseRepository` | The only writer of case tables | writer | `CaseService`, routes |
| `db/ReferenceQueries` | Parameterised read-only lookups: order, items, customer history, product | reader | `CaseService`, chat tools |
| `db/SqlGuard`, `db/AnalyticsRunner` | Phase 2 guarded execution in a child process + audit | node-sql-parser, child_process, writer (audit only) | analytics route |
| `CaseService` | Orchestrates case creation: validate → image → facts → rules → Jev → routing → persist | all of the above | `POST /api/cases` |

---

## 5. Data Models

Conceptual entities (the physical schema is in [003](003-data-and-analytics.md) §4):

- **Reference data (`lab.db`, read-only for the app):** products, customers, orders, order_items, complaints. These come from the exercise CSVs. Historical `complaints.decision` is never used as ground truth.
- **Case** (`app.db`): id (UUID), timestamps, business date used, case type, form data (JSON), order/product/customer IDs (nullable), form-vs-order mismatches, image path and dimensions, status (`processing`, `open`, `closed`, `failed`).
- **ImageAnalysis:** case id, model id, prompt version, structured result (PRD AC-13/14 fields), cost.
- **RuleResult:** case id, rule code R1–R6, status (`pass`, `fail`, `not_verified`, `not_applicable`), values used (JSON).
- **JevJudgment:** case id, question key, answer value, raw probability or probability map, confidence, threshold applied, passed flag, refusal text, model snapshot, request id, cost.
- **Proposal:** case id, sequence number, decision, route, reason codes, source (`initial` or `chat_update`), superseded timestamp.
- **ChatMessage:** case id, sequence, role, the full AI SDK `UIMessage` as JSON.
- **FinalDecision:** case id, decision, `decision_source` (`ai` or `human`), override reason, proposal id, timestamp. Written once.
- **AnalyticsAuditEntry (Phase 2):** session id, SQL text, status, error, row count, truncated flag, duration, attempt number.
- **Compressed photo:** a JPEG file in `data/uploads/<caseId>.jpg`, kept as long as the case exists.

---

## 6. API / Interface Contracts

All routes are Next.js route handlers with the Node.js runtime. There is no authentication (PRD Out of Scope). Errors use the JSON body `{ error: { code, message } }` with Polish `message` and an English `code`.

| Route | Input | Output | Errors | Notes |
|---|---|---|---|---|
| `GET /api/orders/{orderId}` | path: digits only | order status, date, items (product id, name, category), customer id, earlier-case counts | 400 `invalid_order_number`, 404 `order_not_found` | Form prefill, PRD AC-08/10. Must respond in ≤2 s. |
| `GET /api/meta` | — | categories, reason categories, business date, limits | — | Form options from the DB + config |
| `POST /api/cases` | multipart: `form` (JSON per form schema), `photo` (file) | UI message stream: transient `data-status` parts per step, final `data-case` part `{ caseId, status }` | 400 `validation_error` (field map), 413 `file_too_large`, 415 `unsupported_image`, 422 `order_mismatch_blocking` (product not picked), 502 `image_analysis_failed` (case not saved) | Runs image, rules, Jev, routing. Does not write the first message. See 001 §5.1. |
| `POST /api/cases/{id}/chat` | `{ message: UIMessage }` (the last message only) | UI message stream (text, tool parts, `data-proposal` parts) | 404 `case_not_found`, 409 `case_closed` | The first request is a kickoff message (see 001 §5.2). Persists in `onEnd`. |
| `GET /api/cases` | `?limit&cursor` | list rows (PRD AC-49) | — | Newest first |
| `GET /api/cases/{id}` | — | full case DTO for panel + messages | 404 | Used by the case page server component |
| `POST /api/cases/{id}/decision` | `{ action: "confirm" }` or `{ action: "override", decision, reason (≥10 chars) }` | final decision | 409 `already_decided`, 409 `confirm_not_allowed` (route ≠ auto), 400 `reason_required` | Single write. Idempotency: a second call returns 409. |
| `GET /api/cases/{id}/photo` | — | `image/jpeg` | 404 | Thumbnail |
| `POST /api/analytics/chat` (Phase 2) | `{ sessionId, message }` | UI message stream with `data-sql-result` parts | 400 | Guarded text-to-SQL tool |
| `GET /api/stats/overrides` (Phase 3) | — | aggregates per PRD AC-64/65 | — | |

---

## 7. Environment Variables

`.env.example` must be extended during scaffolding to list all variables below without secret values.

| Variable | Purpose | Required | Example value |
|---|---|---|---|
| `OPENROUTER_API_KEY` | One key for the LLM and Jev. Server-side only, never `NEXT_PUBLIC_`. | Yes | *(empty in example)* |
| `LLM_MODEL` | Model for image analysis, the decision agent, chat and analytics | Yes | `openai/gpt-6-luna` |
| `LLM_REASONING_EFFORT_CHAT` | Reasoning effort for the decision agent and chat | No | `medium` |
| `LLM_REASONING_EFFORT_VISION` | Reasoning effort for image analysis | No | `low` |
| `JEV_MODEL` | Pinned decision model | Yes | `typesafe/jev-1.13` |
| `JEV_BASE_URL` | Decisions endpoint | No | `https://openrouter.ai/api/alpha/decisions` |
| `JEV_TIMEOUT_MS` | Per-request timeout | No | `20000` |
| `BUSINESS_DATE` | "Today" for all date calculations (ISO date) | No | `2026-07-01` |
| `DATA_DIR` | Folder for `lab.db`, `app.db`, `uploads/` | No | `./data` |
| `KB_DIR` | Product cards folder | No | `../course-materials/exercise-data/kb` |
| `EXERCISE_DATA_DIR` | Loader and CSV folder for seeding | No | `../course-materials/exercise-data` |
| `POLICIES_DIR` | Policy documents | No | `../docs/policies` |
| `THRESHOLDS_FILE` | Jev thresholds | No | `./config/decision-thresholds.json` |
| `ANALYTICS_ROW_LIMIT` | Phase 2 row cap | No | `200` |
| `ANALYTICS_TIMEOUT_MS` | Phase 2 query kill timer | No | `5000` |
| `OPENROUTER_APP_TITLE` | Attribution header `X-OpenRouter-Title` | No | `Hardware Service Decision Copilot (PoC)` |

At startup the server validates the configuration with zod and refuses to start with a clear message when a required variable is missing or `BUSINESS_DATE` is not a valid date.

---

## 8. Technical Decisions

### Single Next.js application on Node.js runtime
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The PoC runs locally for 1–3 users. It needs streaming chat, file upload, local SQLite and child processes.
**Decision:** One Next.js 16 App Router application. All API routes declare the Node.js runtime. There is no separate backend service.
**Rejected alternatives:**
- Separate Express/Fastify backend + Vite SPA: two processes, CORS and duplicated types for no PoC benefit.
- Java/Spring backend: allowed by the course, but the AI SDK streaming protocol and useChat would then need re-implementation.
**Consequences:**
- (+) One process, shared zod types, the AI SDK end to end.
- (-) Synchronous SQLite calls run on the server event loop. This is acceptable at this scale, and analytics is moved to a child process.
**Review trigger:** More than 10 concurrent users, or deployment to a serverless platform.

### Built-in node:sqlite with two database files
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The provided loader deletes and recreates `lab.db`. The app must never lose its saved cases. Windows VMs have no native build tools.
**Decision:** `lab.db` holds the reference data and is re-seedable. `app.db` holds the app tables and is migrated. Both use `node:sqlite`. Details are in 003.
**Rejected alternatives:**
- One file: re-seeding would wipe cases.
- better-sqlite3: works (it has prebuilds), but it adds a native dependency for features the authorizer already covers.
**Consequences:**
- (+) Re-seed safety, no native build.
- (-) Joins across both files need ATTACH (analytics only).
**Review trigger:** A move to a server database (Postgres) or to multiple app instances.

### Three decision layers with code as the final arbiter
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The PRD forbids models from doing date arithmetic and requires that hard rules always win.
**Decision:** Rules and routing are pure functions in `domain/`. Jev provides probabilities. The LLM only explains and may propose updates that pass through the same routing function. Details are in 002.
**Consequences:**
- (+) Deterministic, unit-testable decisions.
- (-) The known-issues config must be kept in sync with the cards by hand.
**Review trigger:** More than 50 product cards, or cards that change weekly.

### Real endpoints in every model-dependent test
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The user requires that tests never fake the LLM or Jev, and that there is a single test command so a mock-only run cannot be chosen by mistake.
**Decision:** One `npm test` runs unit tests, then integration tests and the evaluation against the real OpenRouter LLM and Jev, then E2E against the real running app. Nothing in the test tree mocks OpenRouter. Details are in 005.
**Consequences:**
- (+) Tests prove the real integration.
- (-) Every run costs money and takes minutes. Results vary between runs, so assertions check structure and thresholds, not exact text or probabilities.
**Review trigger:** Run cost or duration becomes a blocker for TDD cycles.

---

## 9. Diagrams

### 9.1 Architecture / Component Diagram

```mermaid
flowchart LR
    subgraph Browser
        F[Case form page]
        C[Case page: chat + decision panel]
        L[Case list]
        A[Analytics page - Phase 2]
    end
    subgraph Next["Next.js server (Node.js runtime)"]
        R1[GET /api/orders/id]
        R2[POST /api/cases]
        R3[POST /api/cases/id/chat]
        R4[POST /api/cases/id/decision]
        R5[POST /api/analytics/chat]
        CS[CaseService]
        DOM[domain: dates, rules, routing]
        IMG[images: sharp]
        KB[kb: cards + FTS5 in memory]
        JEV[jev client]
        AI[ai: AI SDK + OpenRouter provider]
        REPO[CaseRepository - writer]
        RQ[ReferenceQueries - read-only]
        GUARD[SqlGuard + AnalyticsRunner]
    end
    subgraph Disk["data/ (gitignored)"]
        LAB[(lab.db reference)]
        APP[(app.db cases)]
        UP[uploads/*.jpg]
    end
    subgraph OpenRouter
        LLM[openai/gpt-6-luna]
        J[typesafe/jev-1.13 Decisions API]
    end
    CHILD[child process: read-only SQL]

    F --> R1 & R2
    C --> R3 & R4
    L --> REPO
    A --> R5
    R1 --> RQ
    R2 --> CS
    CS --> IMG --> UP
    CS --> DOM
    CS --> KB
    CS --> JEV --> J
    CS --> AI --> LLM
    CS --> REPO
    R3 --> AI
    R3 --> RQ
    R3 --> KB
    R3 --> REPO
    R4 --> REPO
    R5 --> AI
    R5 --> GUARD --> CHILD --> LAB
    CHILD --> APP
    GUARD --> REPO
    RQ --> LAB
    RQ --> APP
    REPO --> APP
```

### 9.2 Data Flow Diagram

```mermaid
flowchart TD
    Form[Form fields + photo] --> V[Validation zod + file sniff]
    V --> Img[sharp: rotate, resize ≤1568 px, JPEG]
    Img --> Disk[(uploads/caseId.jpg)]
    Img --> Vision[LLM image analysis: structured findings]
    V --> Facts[Order, items, customer history from lab.db + app.db]
    Facts --> Rules[Rules R1-R6 in code]
    Cards[known-issues.json + kb card] --> Rules
    Rules --> State[Compact case state - no dates, no names]
    Vision --> State
    Cards --> State
    State --> Jev[Jev: 4 questions]
    Jev --> Route[Routing: hard rules + thresholds]
    Rules --> Route
    Route --> Proposal[(proposals)]
    Rules --> RR[(rule_results)]
    Jev --> JJ[(jev_judgments)]
    Vision --> IA[(image_analyses)]
    Proposal --> Agent[Decision agent LLM + policies + card]
    RR --> Agent
    JJ --> Agent
    IA --> Agent
    Agent --> Msgs[(chat_messages)]
    Msgs --> Chat[Chat with read-only tools]
    Chat --> Msgs
    Chat --> Upd[Updated proposal via routing] --> Proposal
    Proposal --> Final[Confirm / override]
    Final --> FD[(final_decisions)]
```

### 9.3 Sequence Diagrams

#### Decision flow: formularz → analiza zdjęcia → reguły → Jev → decyzja LLM → czat (happy path)

```mermaid
sequenceDiagram
    autonumber
    actor U as Support agent
    participant Form as Case form (client)
    participant Cases as POST /api/cases
    participant CS as CaseService
    participant IMG as images (sharp)
    participant DB as SQLite (lab.db / app.db)
    participant LLM as OpenRouter LLM (gpt-6-luna)
    participant JEV as OpenRouter Jev (jev-1.13)
    participant Page as Case page (useChat)
    participant Chat as POST /api/cases/id/chat

    U->>Form: enter order number
    Form->>DB: GET /api/orders/id (read-only)
    DB-->>Form: status, date, items, history counts
    U->>Form: fill fields, pick product, attach photo, submit
    Form->>Cases: multipart (form JSON + photo)
    Cases->>CS: create case
    CS->>IMG: sniff type, rotate, resize, JPEG
    IMG-->>CS: compressed buffer (saved to uploads)
    CS-->>Form: data-status "Analiza zdjęcia"
    CS->>LLM: generateText + Output.object (return/complaint image prompt, image file part)
    LLM-->>CS: structured image findings
    CS-->>Form: data-status "Reguły"
    CS->>DB: order, items, customer history (read-only)
    CS->>CS: rules R1-R6 (code)
    CS-->>Form: data-status "Model decyzyjny"
    CS->>JEV: POST decisions (state + 4 questions)
    JEV-->>CS: answers with probabilities
    CS->>CS: routing (hard rules + thresholds)
    CS->>DB: insert case, image analysis, rule results, judgments, proposal (writer)
    CS-->>Form: data-case {caseId}
    Form->>Page: navigate /cases/caseId
    Page->>Chat: kickoff message (hidden)
    Chat->>DB: load case context
    Chat->>LLM: streamText (decision agent prompt + policies + card + context)
    LLM-->>Page: streamed first message (greeting, decision, justification, next steps)
    Chat->>DB: onEnd: persist messages
    U->>Page: question in Polish
    Page->>Chat: last message
    Chat->>LLM: streamText with read-only tools
    LLM->>Chat: tool call lookup_customer_history
    Chat->>DB: read-only query
    Chat-->>LLM: tool result
    LLM-->>Page: streamed answer
    U->>Page: click "Zatwierdź decyzję"
    Page->>DB: POST /api/cases/id/decision (confirm) → final_decisions (source ai)
```

#### Error path: Jev unavailable, then decision agent fails

```mermaid
sequenceDiagram
    autonumber
    participant CS as CaseService
    participant JEV as Jev
    participant DB as app.db
    participant Page as Case page
    participant Chat as chat route
    participant LLM as LLM
    CS->>JEV: POST decisions
    JEV-->>CS: 503 / timeout (after 2 retries with backoff)
    CS->>CS: judgments = unavailable, route = send to human
    CS->>DB: persist case with jev_status unavailable
    Page->>Chat: kickoff
    Chat->>LLM: streamText
    LLM-->>Chat: error (502)
    Chat-->>Page: stream error part
    Page->>Page: show "Nie udało się wygenerować uzasadnienia. Spróbuj ponownie." + retry
    Page->>Chat: retry kickoff (same case)
```

#### Session resume (reopen a saved case)

```mermaid
sequenceDiagram
    actor U as Support agent
    participant List as /cases
    participant Page as /cases/id (server component)
    participant DB as app.db
    U->>List: open list
    List->>DB: cases newest first
    U->>Page: click row
    Page->>DB: case DTO + UIMessage[] + current proposal + final decision
    Page-->>U: chat (initial messages) + panel - input disabled if closed
```

---

## 10. Testing Strategy

### Philosophy
TDD per AGENTS.md: write the test first, confirm that it fails for the expected reason, then implement. Pure domain logic (dates, rules, routing, SQL guard) is tested with plain inputs and needs no endpoints. Everything that involves a model calls the real OpenRouter endpoints (user decision). There is one command, `npm test`, and it fails rather than skips when `OPENROUTER_API_KEY` is missing. Full details are in [005](005-testing-and-evaluation.md).

### Test layers

| Layer | Type | Scope | Tools |
|---|---|---|---|
| Unit | Pure functions | dates, rules R1–R6, routing table, threshold evaluation, Jev answer parsing (from captured real responses), SQL guard, image validation | Vitest |
| Integration | Real endpoints + real SQLite | image analysis on `assets/example-images`, Jev request/response contract, decision agent message structure, chat tools, CaseService end to end | Vitest |
| Evaluation | Real pipeline on labelled cases | `eval/cases.jsonl` (≥30), report per category | Vitest-driven runner |
| E2E | Real running app, real models | one complaint, one return, one injection/`DROP TABLE` attempt | Playwright |
| Manual QA | Real app, by hand | screenshots of every touched screen against the brand reference | Playwright CLI |

### Key test scenarios
- Day 14 vs day 15 return. Month 24 vs month 25 warranty. Leap-day purchase plus 24 months.
- A cancelled or pending order routes to a human whatever Jev says.
- A qualifying known issue in its batch period gives `accept`. Out of the batch period, it is not applied.
- A non-qualifying known issue (Pixelon P9 Pro glass) with user damage gives `reject`.
- Jev probability below the threshold gives `send to human`. A `partial refund` recommendation gives `send to human`.
- Prompt injection in the description changes no rule or route, and the message mentions the ignored instruction.
- `laptop-1.png` (JPEG content with a `.png` extension) is accepted by sniffing. A non-image file renamed to `.jpg` is rejected.
- A Phase 2 `DROP TABLE complaints` request is rejected before execution, and the table still exists.

### Technical acceptance criteria
- TAC-01: `npm test` exits non-zero when `OPENROUTER_API_KEY` is unset, with the message "Real-endpoint tests require OPENROUTER_API_KEY". No test is skipped silently.
- TAC-02: No file under `tests/` or `eval/` replaces `fetch`, the OpenRouter provider or the Jev client with a fake. A lint check (grep in the test script) fails the run if `vi.mock` targets `src/server/ai` or `src/server/jev`.
- TAC-03: Every test run writes a summary with the LLM and Jev model IDs and the snapshot returned by the API, the number of real calls, and the total cost from usage accounting.
- TAC-04: `src/server/domain/**` has no imports from `next`, `ai`, `@openrouter/*` or `node:sqlite` (checked by an ESLint import rule).
- TAC-05: With `BUSINESS_DATE=2026-07-01`, rules return 14 days for 2026-06-17 and warranty active for 2024-07-01, and inactive for 2024-06-30.
- TAC-06: `POST /api/cases` with a valid form and `phone-2.jpeg` returns a `data-case` part, and the case exists in `app.db` with 6 rule rows, 4 judgment rows (or `jev_status = unavailable`) and 1 proposal.
- TAC-07: A 10.5 MB upload returns 413 `file_too_large` without calling OpenRouter.
- TAC-08: The application starts with `npm run build && npm run start` on the Windows VM without native compilation.
