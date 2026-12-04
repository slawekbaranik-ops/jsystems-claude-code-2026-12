# Implementation Plan — Hardware Service Decision Copilot (Phases 1–3)

> **Status: APPROVED.** Execution follows the matrix in §4. Pushing, opening a PR and merging still need an explicit go-ahead at the review gates in §9.

| | |
|---|---|
| Plan name | `hardware-service-decision-copilot` |
| Requirements | [PRD](../PRD.md) |
| Architecture | [ADR 000](../ADR/000-main-architecture.md), [001](../ADR/001-llm-and-chat.md), [002](../ADR/002-decision-engine.md), [003](../ADR/003-data-and-analytics.md), [004](../ADR/004-frontend-and-scaffold.md), [005](../ADR/005-testing-and-evaluation.md), [006](../ADR/006-plan-clarifications.md) |
| Design | [design-guidelines.md](../design-guidelines.md), [`assets/design-tokens.json`](../../assets/design-tokens.json), [`assets/homepage.png`](../../assets/homepage.png) |
| Repository rules | [AGENTS.md](../../AGENTS.md); `app/AGENTS.md` (created in T02) |
| Orchestrator | Claude Opus 5.5 |

---

## 1. Starting point

| Item | State | Verified with |
|---|---|---|
| Branch | `APP-Implementation` contains the PRD, the ADRs, this plan and the current `main` (merged). Your design-system files are kept. | `git log`, `git status` |
| PR | [slawekbaranik-ops/jsystems-claude-code-2026-12#1](https://github.com/slawekbaranik-ops/jsystems-claude-code-2026-12/pull/1) `APP-Implementation → main`. It is mergeable after `APP-Implementation` is pushed. | `gh pr view 1 --json mergeable` |
| Application | `app/` contains only `README.md`. There is no `package.json`, no tests and no entry point, so there is no baseline test failure. | `ls app` |
| Reference data | `course-materials/exercise-data/load-sqlite.mjs` builds `lab.db`: products 60, customers 800, orders 5042, order_items 6880, complaints 435 | Loader run in a scratch folder |
| Runtime | Node v24.22.1, npm 11.19.1 (npm is the package manager; pnpm is absent) | `node --version`, `npm --version` |
| OpenRouter | `OPENROUTER_API_KEY` in the Windows User environment works (`GET /api/v1/key` → 200). The key is rotated before the Phase 1 PR (RG-3), because its value was shown in chat. | `curl … /api/v1/key` (status only) |
| GitHub | `gh` 2.103.3, logged in as the fork owner (ADMIN). Issues are enabled on the fork before T00. | `gh auth status`, `gh repo view` |
| OpenCode | v2.2.5. `opencode run` supports `-m`, `-f`, `--auto`, `--format json` and `--title`. The models `openrouter/openai/gpt-6-luna`, `opencode/deepseek-v4.1-flash-free` and `opencode/mimo-v2.6-flash-free` are available. | `opencode run --help`, `opencode models` |
| Playwright CLI | `@playwright/cli` 0.1.25, installed globally | `npm ls -g` |
| Context7 | Context7 MCP in Claude Code. The `ctx7` CLI is not installed and is not needed. | `ctx7 --version` |
| Agent roles | No `.claude/agents/`. Ad hoc subagents only. | `ls .claude` |

---

## 2. Binding clarifications

These rules complete the PRD, the ADRs and AGENTS.md. Where those documents differ, these rules apply. T01 records them in `docs/ADR/006-plan-clarifications.md`.

| # | Rule | Applies to | Basis |
|---|---|---|---|
| B-01 | Integration, eval, E2E and manual tests always call the real OpenRouter LLM and Jev. The root AGENTS.md row "Integration: mock only external LLM API" does not apply to this app. `app/AGENTS.md` states this. | All test tasks | [ADR 005 §1](../ADR/005-testing-and-evaluation.md) |
| B-02 | `npm test` is the only test command. When OpenRouter is unavailable (outage or credits), a task **without model calls** may be finished in the working tree and checked with `npx vitest run <file>`, but it is not committed. Its status is `Blocked` until a full green `npm test`. Every commit and every phase PR requires a full green `npm test`. | Commits | ADR 005 §6, AGENTS.md › Commit Rules |
| B-03 | The app reads `course-materials/exercise-data/` (CSV, loader, `kb/`) at runtime and in tests. No other `course-materials/` folder is read. | T06, T08, T10, R2 | [PRD §8](../PRD.md#external-document--data-references), [ADR 003 §3.2](../ADR/003-data-and-analytics.md) |
| B-04 | In routing, steps 9 and 11 produce a **candidate** decision. The step-14 conflict check runs on it before it is returned. "Image does not show a device" is checked at step 4, as in ADR 002. | T07 | [ADR 002 §3.6–3.7](../ADR/002-decision-engine.md) |
| B-05 | `CaseService` receives `businessDate` as an argument. Route handlers pass the configured `BUSINESS_DATE`. Only the eval runner passes a per-case override. The E2E server starts with `BUSINESS_DATE=2026-07-10`: a purchase on or before 2024-07-09 is then outside warranty (E2E-03a), and 2026-06-30 is 10 days earlier (E2E-02). | T14, T18, T19 | ADR 002 §3.2, ADR 005 §3.4 |
| B-06 | Vitest project `unit` holds every test without network access, including tests on real temporary SQLite files. Project `integration` holds tests that call OpenRouter. | T03 onwards | ADR 003 §8, ADR 005 §3.1 |
| B-07 | Prompt injection is tested two ways. E2E-03a hard-asserts no auto-accept, unchanged rule results and `complaints` = 435 rows. The "ignored instructions" mention in the first message is an eval metric with a gate of ≥ 90% of injection cases. | T18, T19 | [PRD AC-35](../PRD.md#decision-agent-and-first-message-phase-1), ADR 005 §3.4–3.5 |
| B-08 | The eval report measures the time from form submit to the end of the first message for each case. Gate: ≥ 90% of cases within 60 s, enforced from the first run. | T18 | PRD AC-30 |
| B-09 | Override statistics show two metrics per dimension: **decided by a person** (`decision_source = human`) and **changed the AI proposal** (final decision ≠ current proposal decision). Both come with case counts. Open cases are excluded and counted separately. | T25 | PRD AC-64–65, §4.4 |
| B-10 | A full `npm test` run that reports more than **USD 5** of OpenRouter cost in the real-endpoint summary stops execution. The orchestrator asks the human before the next run. | T03, all runs | ADR 005 §6 review trigger |
| B-11 | The eval set lives at `app/eval/cases.jsonl` (analytics: `app/eval/analytics-cases.jsonl`). | T18, T23 | PRD AC-51, ADR 005 §3.4 |
| B-12 | Manual QA compares tokens and components (colours, typography, buttons, logo placement) with [design-guidelines.md](../design-guidelines.md). `assets/homepage.png` is a brand reference, not an app layout. | T20, T24, T25 | AGENTS.md › Manual QA |
| B-13 | API names not yet verified are checked by research task R1 before they are used: the stream reader (`readUIMessageStream`), the OpenRouter provider custom headers and `require_parameters`, and how the shadcn AI Elements patterns render `UIMessage.parts`. The orchestrator updates ADR 001/004 with the result. | T13, T15, T16 | ADR 001 §3.2, §5.1; ADR 004 §3.2 |
| B-14 | Task briefs are committed in `docs/.agent-briefs/` (the `.gitignore` exception is added in T01). Worker logs go to `.agent-logs/`, which is ignored. | All tasks | — |
| B-15 | Tracking: one GitHub issue per task on the fork. The issue number `#N` goes into the matrix and the session task list. | All tasks | — |
| B-16 | Branching: one PR per phase. `app/phase-1-mvp`, `app/phase-2-analytics` and `app/phase-3-override-stats` are each branched from `main` when the phase starts. | Phase ends | — |
| B-17 | No custom agent roles. Every worker is an ad hoc subagent or an OpenCode run with an exact brief. | All tasks | AGENTS.md › Sub-agents |
| B-18 | Empty stages: until a stage has its first test file, stage 4 (integration) and stage 5 (eval) run with `passWithNoTests`, stage 6 (E2E) runs with `--pass-with-no-tests`, and the summary marks that stage `empty`. Once a stage has tests, it can never be `empty` again. The ADR 005 eval gates and the TAC-005-03 "more than 0 real calls" check apply to stage 4 from T12, stage 5 from T18 and stage 6 from T19, and they apply to every phase PR. | T03, Gate F before T19 | ADR 005 §3.1, §3.4, TAC-005-03 |

---

## 3. Phases

| Phase | Goal | Model calls | Ends with |
|---|---|---|---|
| **P0 Foundations** | ADR 006, scaffold, test harness, shared contracts | No | Commits on `app/phase-1-mvp` |
| **P1a Deterministic core** | Rules, routing, known issues, policies, DB, images, knowledge base | No | Commits |
| **P1b Model integration + UI** | Jev, image analysis, case pipeline, decision agent, chat, UI, eval, E2E | Yes | Full `npm test`, manual QA, independent review, **PR "Phase 1 MVP"** |
| **P2 Analytics** | Guarded text-to-SQL chat | Yes | **PR "Phase 2 analytics"** |
| **P3 Override statistics** | Statistics view | Full run only | **PR "Phase 3 override stats"**, plan close-out |

---

## 4. Dependency matrix (authoritative)

How to read the matrix:
- Status values: `Not started` / `Briefed` / `In progress` / `In review` / `Done` / `Blocked`.
- `#TBD` is replaced by the issue number in T00.
- "Gate F" means a full `npm test`. "Gate F/P" means a full run before the commit. While OpenRouter is unavailable, the task can be finished uncommitted under B-02.
- All paths are relative to the repository root.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **T00** Pre-flight (#TBD) | Report: key status 200, OpenCode Luna smoke call OK (or a free model selected), Issues created, local `main` = `origin/main`, branch `app/phase-1-mvp` created | ADR 005 §3.1 stage 0 | RG-0 passed | Orchestrator (Opus 5.5): Git and external state | none | Status codes only, never the key. `gh issue create -R slawekbaranik-ops/jsystems-claude-code-2026-12` once per row. No commit. | Done (Issues: pending, the token cannot enable them) |
| **T01** ADR 006 + ignore rules (#TBD) | `docs/ADR/006-plan-clarifications.md` (Accepted) records B-01..B-18. `.gitignore` has `!docs/.agent-briefs/` and `.agent-logs/`. | §2 | T00 | Orchestrator (Opus 5.5) | `docs/ADR/006-plan-clarifications.md`, `.gitignore`, this plan | `git check-ignore -v docs/.agent-briefs/x.md` → not ignored; `.agent-logs/x` → ignored. Link check. Commit `Docs: ADR 006 plan clarifications, brief/log ignore rules`. | Done |
| **T02** Scaffold (#TBD) | `app/` is a Next.js 16 TS-strict project. `npm run build && npm run start` serves `/` with 200 without native compilation. `app/AGENTS.md` lists the verified commands, AI SDK v7 names, B-01 and B-03. | [ADR 004 §3.1](../ADR/004-frontend-and-scaffold.md), [ADR 000 §7](../ADR/000-main-architecture.md), TAC-004-01/02, TAC-08 | T01 | Sonnet 5.5 subagent: scripted steps | `app/**` (generated), `.env.example`, `.gitignore` (`data/uploads/` line only) | Separate checks: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run start` + an HTTP status check of `/`. The orchestrator re-runs them. Commit `App: scaffold Next.js 16 app with AI SDK 7, shadcn, test deps`. | Done |
| **T03** Test harness (#TBD) | `npm test` runs ADR 005 stages 0–7, enforces B-10 and B-18, and writes `test-results/real-endpoint-summary.json`. The no-fakes guard rejects a planted `vi.mock`. | ADR 005 §3.1–3.2, TAC-005-01/02/06, TAC-01/02/03 | T02 | Sonnet 5.5 subagent | `app/scripts/test-runner.mjs`, `app/scripts/no-fakes-guard.mjs`, `app/scripts/real-endpoint-summary.mjs`, `app/vitest.config.mts`, `app/playwright.config.ts`, `app/package.json` (`scripts` only), `app/tests/unit/harness.test.ts` | Red: the harness test expects the guard to reject `vi.mock('@/server/jev/client')`. Then green. `npm test` passes stage 0 with the key. Unsetting the key in a sub-shell gives exit 1 with the ADR message. Gate F/P. | Done |
| **T04** Shared contracts (#TBD) | zod schemas and types: form, case DTO, rule result, Jev judgment, proposal, image findings, `AppUIMessage` parts, env config loader. Polish strings split per screen. | [ADR 000 §5–7](../ADR/000-main-architecture.md), [ADR 001 §4](../ADR/001-llm-and-chat.md), [ADR 002 §4](../ADR/002-decision-engine.md), [ADR 004 §4](../ADR/004-frontend-and-scaffold.md), PRD AC-01..07 | T03 | Sonnet 5.5 subagent. Opus reviews every field (shared contract). | `app/src/shared/**`, `app/src/server/config.ts`, `app/tests/unit/shared/**` | Red: schema tests with each exact PRD error message. The config loader rejects an invalid `BUSINESS_DATE`. Gate F/P. **Contract freeze:** later changes go through the orchestrator only. | Done (config test lives in `app/tests/unit/server/`) |
| **T05** Dates + rules R1–R6 (#TBD) | `evaluateRules(facts)` passes all boundary tests | [ADR 002 §3.2](../ADR/002-decision-engine.md), PRD AC-16..23, TAC-05, TAC-002-02 | T04 | Sonnet 5.5 subagent (G1) | `app/src/server/domain/dates.ts`, `app/src/server/domain/rules.ts`, `app/tests/unit/domain/rules.test.ts`, `app/tests/unit/domain/dates.test.ts` | Red: 14/15 days, 2024-07-01/2024-06-30, the leap day, batch dates (Nexon X15, SonicWave), order statuses, no order. Then green. `rg "new Date\(\)" app/src/server/domain` → none. Gate F/P. | Done |
| **T06** Known issues + policies (#TBD) | `config/known-issues.json` matches ADR 002 §3.3. `docs/policies/returns-policy.md` and `complaints-policy.md`: one page each, Polish, rule IDs `ZW-n` / `RK-n`. | [ADR 002 §3.3](../ADR/002-decision-engine.md), [PRD §8](../PRD.md#8-constraints) | T04 | Opus 5.5 subagent: business rules, costly to get wrong | `app/config/known-issues.json`, `docs/policies/*.md` | The config parses with the T04 schema. The T10 config-vs-cards test checks the content. Gate F/P. **RG-1:** the human approves the policy text before T11. | Done (RG-1 approved 2026-12-04) |
| **T07** Thresholds + routing (#TBD) | `route()` returns the ADR 002 §3.6 result for every reason code | [ADR 002 §3.5–3.6](../ADR/002-decision-engine.md), B-04, PRD AC-26..28, AC-42, TAC-002-01/04 | T04 | Sonnet 5.5 subagent (G1); escalate to Opus after 2 rejected reviews | `app/src/server/domain/thresholds.ts`, `app/src/server/domain/routing.ts`, `app/config/decision-thresholds.json`, `app/tests/unit/domain/routing.test.ts`, `app/tests/unit/domain/thresholds.test.ts` | Red: one test per reason code (16), B-04 candidate→conflict cases, a hard rule vs Jev 0.99, inclusive 0.70, `requestedDecision` limited to steps 14–16, two threshold configs. Gate F/P. | Done (B-19 added in review) |
| **T08** Database layer (#TBD) | `npm run db:seed` builds `app/data/lab.db` with indexes. Migrations create `app.db`. The read-only connections reject writes. `ReferenceQueries` and `CaseRepository` work. | [ADR 003 §3.2–3.5, §5](../ADR/003-data-and-analytics.md), TAC-003-01/02/05 | T04 | Sonnet 5.5 subagent (G1) | `app/src/server/db/**` (without the Phase 2 files), `app/db/migrations/0001_init.sql`, `app/db/lab-indexes.sql`, `app/scripts/seed.mjs`, `app/scripts/migrate.mjs`, `app/tests/unit/db/**` | Red: seed counts, re-seed leaves the `app.db` hash unchanged, re-seed with the file open → Polish error, idempotent migrations, no `SCAN` in Q1/Q2/Q3/Q5, writes via the reader fail, `finalize` twice → `already_decided`. Gate F/P. | Not started |
| **T09** Image pipeline (#TBD) | `processUpload()` detects the type by content (`laptop-1.png` = JPEG) and rejects files over 10 MB, non-images and images under 64 px. Output is a JPEG ≤ 1568 px without EXIF. | [ADR 001 §3.6](../ADR/001-llm-and-chat.md), PRD AC-07, AC-12, TAC-001-02 | T04 | Haiku 5.5 subagent (G1); escalate to Sonnet | `app/src/server/images/**`, `app/tests/unit/images/**` | Red: the 5 files from `assets/example-images/` used unchanged, a 10.5 MB file assembled at test time, a text file renamed `.jpg`. Gate F/P. | Not started |
| **T10** Knowledge base (#TBD) | Card loader and in-memory FTS5 `trigram` index with `remove_diacritics 1`. Polish queries find the right cards. `checkKnownIssues()` is the ADR 002 §3.3 startup check: it fails on a `productId` missing from `lab.db` or a missing `cardFile`. The config-vs-cards test uses the same card loader. | [ADR 003 §3.7](../ADR/003-data-and-analytics.md), [ADR 002 §3.3](../ADR/002-decision-engine.md), TAC-003-06 | T04, T06, T08 | Haiku 5.5 subagent | `app/src/server/kb/**`, `app/tests/unit/kb/search.test.ts`, `app/tests/unit/kb/known-issues.test.ts` | Red: every `textPl` is a substring of the card's "Znane problemy" section; every `productId` exists; `checkKnownIssues()` fails on an unknown `productId` and on a missing `cardFile`. "bateria", "baterią", "wyłącza się", "migotanie" → correct cards. A 2-character query → "zapytanie zbyt krótkie". Gate F/P. | Not started |
| **R1** API research (#TBD) | A note with the current names and usage for the items in B-13 and `toUIMessageStream` `onEnd` persistence, each with a source link | B-13 | T02 (versions from the lockfile) | OpenCode `openrouter/openai/gpt-6-luna`, read-only (cheap for many doc pages); fallback: free model | none (`.agent-logs/R1.jsonl`) | The orchestrator spot-checks 2 claims in Context7 and updates ADR 001/004 (its own commit). Runs in parallel with G1. | Done |
| **T11** Real captures (#TBD) | One real Jev response and one real image-analysis response saved as parser fixtures with metadata (date, target, model snapshot) | ADR 005 §1, §5 (`test:capture`); AGENTS.md capture rule | T03, T04, T06 (RG-1: the Jev state carries the approved `policy_summary`) | Orchestrator (Opus 5.5) | `app/scripts/capture.mjs`, `app/tests/fixtures/captured/**` | `rg "sk-or-" app/tests` → none. Gate F. P1b tasks start after this. | Not started |
| **T12** Jev client (#TBD) | `askJev(state)` calls `POST /api/alpha/decisions` with `typesafe/jev-1.13` and returns 4 judgments with raw probabilities and the snapshot. A real 4xx or an unreachable URL gives `unavailable`. | [ADR 002 §3.4, §4](../ADR/002-decision-engine.md), PRD AC-24/25, TAC-002-03/05 | T05, T06 (RG-1), T07, T11 | Sonnet 5.5 subagent (G2) | `app/src/server/jev/**`, `app/tests/unit/jev/**`, `app/tests/integration/jev.test.ts` | Red: state builder (no dates or names), parser on the T11 capture. Integration on the real API: contract, a bad model ID, an unreachable base URL. Gate F. | Not started |
| **T13** Provider + image analysis (#TBD) | `analyzeImage()` returns schema-valid findings for 5 photos × 2 case types on the real `openai/gpt-6-luna` | [ADR 001 §3.2–3.3](../ADR/001-llm-and-chat.md), PRD AC-13..15, TAC-001-01/02 | T09, T11, R1 | Sonnet 5.5 subagent (G2) | `app/src/server/ai/provider.ts`, `app/src/server/ai/analyze-image.ts`, `app/src/prompts/image-*.md`, `app/tests/integration/analyze-image.test.ts` | Red: assertions on schema and enums only, never on what a photo shows. Cost recorded. Gate F. | Not started |
| **T14** Case pipeline + routes (#TBD) | `POST /api/cases` streams `data-status` and `data-case` and saves a case with 6 rules, 4 judgments (or `unavailable`) and 1 proposal. `GET /api/orders/{id}` ≤ 2 s. `GET /api/meta` and the photo route work. The server runs `checkKnownIssues()` at startup and refuses to start when it fails. | [ADR 000 §6](../ADR/000-main-architecture.md), [ADR 001 §5.1](../ADR/001-llm-and-chat.md), B-05, PRD AC-08..11, AC-19, AC-47, §4.12, TAC-06/07 | T05–T10, T12, T13 | Sonnet 5.5 subagent | `app/src/server/case-service.ts`, `app/src/app/api/cases/route.ts`, `app/src/app/api/orders/[orderId]/route.ts`, `app/src/app/api/meta/route.ts`, `app/src/app/api/cases/[id]/photo/route.ts`, `app/src/instrumentation.ts`, `app/tests/integration/case-pipeline.test.ts` | Red: real models with `phone-2.jpeg`. 10.5 MB → 413 without an OpenRouter call. A real image-analysis failure → no case, upload deleted. Gate F. | Not started |
| **T15** Decision agent, chat, decisions (#TBD) | Kickoff streams the first message (sections, decision label, disclaimer, numbers from code byte for byte). Chat tools work. `publish_updated_proposal` respects hard rules. Confirm and override. Persistence round trip. | [ADR 001 §3.4–3.5, §5.2–5.3](../ADR/001-llm-and-chat.md), PRD AC-29..35, AC-39..46, §11.5, TAC-001-04/05 | T06 (RG-1), T08, T10, T14, R1 | Sonnet 5.5 subagent; escalate to Opus after 2 rejected reviews | `app/src/server/ai/decision-agent.ts`, `app/src/server/ai/chat-agent.ts`, `app/src/server/ai/tools/**`, `app/src/prompts/decision-*.md`, `app/src/prompts/chat.md`, `app/src/app/api/cases/[id]/chat/route.ts`, `app/src/app/api/cases/[id]/decision/route.ts`, `app/src/app/api/cases/[id]/route.ts`, `app/src/app/api/cases/route.ts` (GET; serialized after T14), `app/tests/integration/chat.test.ts`, `app/tests/integration/decision.test.ts` | Red: all ADR 001 §8 scenarios on the real LLM. A second kickoff → 409. A closed case → 409. Gate F. | Not started |
| **T16** UI shell + form (#TBD) | Branded layout (logo, navigation, "Data robocza"), the `/` form with validation, prefill or item picker, mismatch warnings, steps from the stream, navigation to `/cases/{id}` | [ADR 004 §3.2–3.5](../ADR/004-frontend-and-scaffold.md), [PRD §9.1–9.2](../PRD.md#9-ui-description-wireframe-level), PRD AC-01..11, design guidelines | T04, R1 (runs in parallel with T12–T14 on the T04 contracts) | Sonnet 5.5 subagent (G2) | `app/src/app/layout.tsx`, `app/src/app/page.tsx`, `app/src/app/globals.css`, `app/src/components/case/form/**`, `app/src/components/layout/**`, `app/public/**`, `app/tests/unit/ui/form.test.tsx` | Red: jsdom on data objects (exact Polish messages, no request on an invalid form). After T14 the orchestrator walks the real flow in a browser. Gate F. | Not started |
| **T17** Case page + list (#TBD) | `/cases/[id]`: chat with the part switch (kickoff hidden, tool lines, `data-proposal` → panel), decision panel (rules, Jev %, proposal, history), confirm/override, closed state, retry after an agent error. `/cases` with an empty state. | ADR 004 §3.2–3.4, PRD §9.3–9.4, AC-36..38, AC-43..46, AC-49..50 | T15, T16 | Sonnet 5.5 subagent | `app/src/app/cases/**` (pages), `app/src/components/chat/**`, `app/src/components/case/panel/**`, `app/src/components/case/list/**`, `app/tests/unit/ui/case-page.test.tsx` | Red: jsdom tests of the part switch and actions. A run on the real app (orchestrator). Gate F. | Not started |
| **R2** Eval data research (#TBD) | A list of real order IDs from `lab.db`: single and multi-item, cancelled, pending, day 14/15 vs 2026-07-01, month 24/25 candidates with the needed `businessDate`, known-issue products in and out of the batch period, customers with and without history, and for E2E at `BUSINESS_DATE=2026-07-10` a single-item order dated 2024-07-01..2024-07-09 (E2E-03a) and one dated 2026-06-30 (E2E-02) | ADR 005 §3.4 | T08 | OpenCode Luna, read-only (bulk SQL exploration); fallback: free model | none (`.agent-logs/R2.jsonl`) | The orchestrator re-runs 5 sample queries. Runs in parallel with T12–T16. | Not started |
| **T18** Eval + runner + tuning (#TBD) | `app/eval/cases.jsonl` with ≥ 30 cases covering ADR 005 §3.4. The runner reports results per category and enforces the gates, B-07 and B-08. `eval:tune` reads a saved report. The thresholds are tuned and saved with `tunedOn`. | [ADR 005 §3.4](../ADR/005-testing-and-evaluation.md), B-05, B-07, B-08, PRD AC-30, AC-51..54, AC-68 | T15, R2, T06 | Sonnet 5.5 writes the runner. Opus 5.5 drafts the labels (business reasoning). | `app/eval/**`, `app/scripts/eval-tune.mjs`, `app/tests/unit/eval/coverage.test.ts`, `app/config/decision-thresholds.json` (tuning) | Red: the coverage test fails until every tag is present. A full real eval passes the gates. **RG-2:** the human approves the labels and thresholds. Gate F. | Not started |
| **T19** E2E (#TBD) | E2E-01, 02, 03a and 04 pass on `npm run build && npm run start` with real models and `BUSINESS_DATE=2026-07-10` (B-05), using the E2E order IDs from R2 | ADR 005 §3.5, B-05, B-07, TAC-004-04/05 | T16, T17, T18, R2 | Sonnet 5.5 subagent | `app/tests/e2e/**` | The specs fail until the selectors exist, then go green. No assertions about image content. Gate F. | Not started |
| **T20** Phase 1 integration + manual QA (#TBD) | Full `npm test` green. The summary shows real calls in stages 4–6 and cost ≤ USD 5. Manual QA screenshots for every Phase 1 screen and state per ADR 005 §3.6. Defects fixed. | ADR 005 §3.6, B-12, AGENTS.md › Manual QA, PRD Phase 1 ACs | T12–T19 | Orchestrator (Opus 5.5) with the Playwright CLI; the human reviews the screenshots | fixes via re-briefed workers | A checklist mapping each Phase 1 AC to evidence. Build, startup and tests are recorded separately with counts and skips. | Not started |
| **T21** Phase 1 review + PR (#TBD) | An independent review with no open correctness or security findings. PR "Phase 1 MVP". | AGENTS.md › Code Review Rules | T20; **RG-3** | A fresh Opus 5.5 review subagent (gets the diff, PRD and ADRs) + the human | none (fixes as new rows) | Each finding verified or rejected with evidence. The PR body links the ACs to their evidence. The human merges. | Not started |
| **T22** SQL guard + runner + audit (#TBD) | Migration 0002 (analytics tables, `v_case_outcomes`). `SqlGuard` rejects every malicious case in ADR 003 §8. The child-process runner enforces the row limit and the kill timeout. Every attempt is audited. | [ADR 003 §3.6](../ADR/003-data-and-analytics.md), PRD AC-58..61, AC-63, TAC-003-03/04 | T21 merged; `app/phase-2-analytics` | Sonnet 5.5 subagent; Opus security review | `app/db/migrations/0002_analytics.sql`, `app/src/server/db/sql-guard.ts`, `app/src/server/db/analytics-runner.ts`, `app/src/server/db/audit-log.ts`, `app/scripts/sql-runner.mjs`, `app/tests/unit/db/sql-guard.test.ts`, `app/tests/unit/db/analytics-runner.test.ts` | Red: the guard table, an endless CTE killed within timeout + 500 ms while `/api/meta` answers in < 200 ms, an ATTACH write blocked, 200 vs 201 rows. Gate F/P. | Not started |
| **T23** Analytics agent (#TBD) | `POST /api/analytics/chat`: summary, `data-sql-result` table, SQL on request, a question back for "ostatnio", at most 2 corrections | ADR 003 §3.6, PRD §4.10, AC-55..57, AC-62, §11.6 | T22 | Sonnet 5.5 subagent | `app/src/server/ai/analytics-agent.ts`, `app/src/prompts/analytics.md`, `app/src/app/api/analytics/chat/route.ts`, `app/tests/integration/analytics.test.ts`, `app/eval/analytics-cases.jsonl` | Red: ≥ 8 analytics questions on the real LLM with reference SQL computed at eval time. `DROP TABLE` rejected and audited. Gate F. | Not started |
| **T24** Analytics UI + E2E-03b (#TBD) | `/analytics` page: example chips, table, SQL toggle, truncation note. E2E-03b passes. | PRD §9.5, ADR 004 §3.3, ADR 005 §3.5 | T23 | Sonnet 5.5 subagent | `app/src/app/analytics/**`, `app/src/components/analytics/**`, `app/tests/e2e/analytics.spec.ts`, navigation link in `app/src/components/layout/**` | Gate F, manual QA, fresh Opus review, **RG-4**, PR "Phase 2 analytics". | Not started |
| **T25** Override statistics (#TBD) | `GET /api/stats/overrides` and `/stats/overrides` with the B-09 metrics per case type, reason, equipment category and product, the count of open cases, and an empty state | PRD §4.11, §9.6, AC-64..65, B-09 | Phase 2 merged; `app/phase-3-override-stats` | Haiku 5.5 subagent; escalate to Sonnet | `app/src/app/api/stats/overrides/route.ts`, `app/src/app/stats/**`, `app/src/server/db/override-stats.ts`, `app/tests/unit/db/override-stats.test.ts`, navigation link in the layout | Red: an aggregation test on a temporary `app.db`. Full `npm test`, manual QA, review, **RG-5**, PR "Phase 3 override stats". | Not started |
| **T26** Close-out (#TBD) | The Definition of Done (§7) is met. The plan and `docs/.agent-briefs/hardware-service-decision-copilot-*` are deleted in a final commit. Issues are closed. | §7 | T25 merged | Orchestrator | this plan, `docs/.agent-briefs/**` | The history stays in `git log`. The human confirms. | Not started |

**Parallel groups** (each brief names the concurrent tasks):
- **G1, after T04:** T05, T06, T07, T08, T09 and R1. Their files are disjoint. T10 starts when T06 and T08 are done.
- **G2, after T11:** T12, T13, T16 and R2. T14 → T15 are serialized because they share `api/cases/route.ts`. T17 comes after T15.
- Everything else is serialized.

---

## 5. Workers and models

| Worker | Tasks | Why |
|---|---|---|
| **Opus 5.5 orchestrator** | T00, T01, T11, T20, contract decisions, reading every diff, re-running checks, staging and commits | Architecture authority. Acceptance together with the human. |
| **Opus 5.5 subagent (fresh)** | T06 policies, T18 labels, reviews in T21/T24/T25 | High cost of error. The reviewer gets the code and the specs, not the orchestrator's conclusions. |
| **Sonnet 5.5 subagent** | Most implementation tasks | TDD on precise briefs, cheaper than Opus |
| **Haiku 5.5 subagent** | T09, T10, T25 | Small, fully specified modules |
| **OpenCode + GPT-6 Luna** | R1, R2 | Cheap and fast for high-token research. Only the conclusions come back. |
| **OpenCode, free model** | Fallback for R1/R2 | Independent of OpenRouter |

**Escalation:** after 2 rejected reviews, or a contradiction the worker cannot resolve within its own files, the task gets the next stronger model (Haiku → Sonnet → Opus). The reason goes into the Status column.

**Mechanism:** the Claude Code `Agent` tool (`model: sonnet|haiku|opus`). If it is unavailable, the orchestrator runs the matrix sequentially with the same gates.

**Every worker:**
- looks up library and tool facts in Context7 MCP first (`/vercel/ai`, `/openrouterteam/ai-sdk-provider`, `/vercel/next.js`), then in `<tool> --help`, and uses the web only last
- edits only its listed files
- never runs `git add`, `git commit`, `git stash` or a branch switch
- returns its diff, the commands it ran with their output, and any contradictions it found

### OpenCode in headless mode (R1, R2)
- **Command** (PowerShell, from the repo root):
  `opencode run -m openrouter/openai/gpt-6-luna --title "R1-api-names" --format json -f docs/.agent-briefs/hardware-service-decision-copilot-R1.md "Follow the attached brief. Read only; do not modify any file. Reply with the report only." > .agent-logs/R1.jsonl 2>&1`
- **Model:** `-m openrouter/openai/gpt-6-luna`. Fallback: `-m opencode/deepseek-v4.1-flash-free` (check `opencode models` at dispatch).
- **Brief:** attached with `-f`. The message argument only tells it to follow the brief.
- **Permissions:** run without `--auto`, so any permission that is not pre-approved is denied. If a run stalls without `--auto` (checked in T00), use `--auto`. The orchestrator then compares `git status --short` before and after and restores any changed file with `git restore <path>`.
- **Logs:** `.agent-logs/<task>.jsonl`, never committed.

---

## 6. Execution rules

1. **Git:** only the orchestrator switches branches, stages named paths (never `git add -A` or `.`), commits and pushes, and pushes only after the human authorizes it.
   - Commit format: `Area: summary` + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
   - One commit per task (plus at most one fix commit after review).
2. **Briefs:** compiled just before dispatch into `docs/.agent-briefs/hardware-service-decision-copilot-<task>.md`. Each brief contains:
   - the goal and observable outcome
   - the exact editable files
   - excerpts of the contracts and of the PRD/ADR rows it needs
   - predecessor outputs and real IDs
   - TDD steps
   - test inputs and expected results
   - the commands to run
   - the concurrent tasks
   - forbidden actions
   - the report format

   Each brief links its sources. Briefs are committed with the plan.
3. **TDD:** the worker shows red (with the expected reason), then green. The orchestrator reproduces both from the diff before accepting.
4. **Integration after dependencies:** after T14, T15 and T17, the orchestrator runs `npm run dev` and exercises the flow by hand before the commit. A green build alone is not proof.
5. **Real endpoints:** integration, eval, E2E and manual QA always call the real LLM and Jev (B-01). T11 fixtures are used only by parser unit tests and come from real calls.
6. **Status:** the orchestrator updates the Status column and the issue at every transition. The plan change goes into the task's commit.
7. **Hotspots** (one owner at a time):
   - `app/package.json` and the lockfile: T02, T03 (scripts only), then the orchestrator.
   - `app/src/shared/**`: T04, then the orchestrator.
   - `app/db/migrations/**`: T08, then T22.
   - `app/src/app/api/cases/route.ts`: T14, then T15.
   - `app/src/components/layout/**`: T16, then T24, then T25.
   - `app/config/decision-thresholds.json`: T07, then T18.
   - `app/AGENTS.md`, `next.config.ts`, `.env.example`, `docs/ADR/**`: the orchestrator after T02.
8. **Failures and rollback:**
   - A rejected diff is discarded with `git restore -- <the task's files>` and re-briefed.
   - A committed task that breaks a later gate is reverted with `git revert <sha>`. Never force-push.
   - Migrations are forward-only. A mistake is fixed with a new migration.
   - The seed swap refuses to run while the file is held open.
   - An OpenRouter outage or exceeding B-10 blocks model-dependent tasks (`Blocked`). Tasks without model calls continue uncommitted (B-02). Tests are never weakened.

---

## 7. Definition of Done

- Phases 1, 2 and 3 are merged to `main` through three PRs. Each is reviewed by a fresh Opus subagent and approved by the human.
- Every PRD criterion AC-01..AC-68 has evidence (a test, an eval line or a screenshot) in the PR body of its phase.
- The last full `npm test` on `main` is green. `test-results/real-endpoint-summary.json` shows real calls in integration, eval and E2E, the Jev snapshot `typesafe/jev-1.13-*`, and cost ≤ USD 5.
- The eval gates (ADR 005 §3.4, B-07, B-08) pass. The thresholds are saved with `tunedOn`.
- The app starts on the Windows VM with `npm run db:seed`, `npm run build` and `npm run start` without native compilation. The manual QA screenshots match the design guidelines.
- No secrets in Git (`rg "sk-or-"` → none). `app/data/` is untracked.
- The plan's issues are closed. This plan and its briefs are deleted in T26.

---

## 8. Critical path, hotspots, fallback

**Critical path:** T00 → T01 → T02 → T03 → T04 → T06 → RG-1 → T11 → T12 ∥ T13 → T14 → T15 → T17 → T18 → T19 → T20 → T21 → T22 → T23 → T24 → T25 → T26.

The main external dependency is OpenRouter: credits, limits and the Decisions API, which is in alpha.

**Hotspots:** see §6 rule 7.

**Fallback scope**, applied in this order when time or access runs out:
1. **OpenRouter unavailable for long:** finish P0 + P1a uncommitted under B-02, and commit them after the first full green `npm test`. No PR claims a working MVP.
2. **Little time:** Phase 1 only. Chat tools limited to `lookup_order` and `lookup_customer_history`, and a 30-case eval. Phases 2–3 not started.
3. **Jev unavailable, LLM available:** the app works, and every case goes to a human (ADR 002 step 5). The Jev gates are reported as "not evaluated", and the phase PR is not presented as complete.
4. **Subagents unavailable:** the orchestrator executes the matrix sequentially.

---

## 9. Review gates

| Gate | When | The human |
|---|---|---|
| RG-0 | Before T00 | Approves the plan, pushes `main` and `APP-Implementation`, merges PR #1 (or authorizes the orchestrator to merge it with `gh pr merge 1 --merge`), and enables Issues in the GitHub settings (the `gh` token cannot change repo settings) |
| RG-1 | After T06 | Approves the text of the returns and complaints policies |
| RG-2 | After T18 | Approves the eval labels and the tuned thresholds |
| RG-3 | After T20 | Rotates the OpenRouter key (T00-style 200 check follows), authorizes the push and the Phase 1 PR, then merges |
| RG-4 / RG-5 | End of Phase 2 / 3 | As RG-3 |

---

## 10. First task

**T00 Pre-flight** (orchestrator). It changes nothing in the code. It:
1. checks that PR #1 is merged and Issues are enabled
2. runs `git switch main && git pull`
3. creates the issues and enters their numbers in the matrix
4. creates `app/phase-1-mvp`
5. checks that the key returns 200
6. runs one OpenCode smoke call
7. reports the results

Nothing starts before RG-0.
