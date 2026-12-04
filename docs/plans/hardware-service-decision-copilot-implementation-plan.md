# Implementation Plan — Hardware Service Decision Copilot (Phases 1–3)

> **Status: DRAFT — awaiting human review.** Planning does not authorize execution, starting agents, pushing, publishing, opening a PR or merging. Each of those needs an explicit go-ahead at the review gates in §9.

| | |
|---|---|
| Plan name | `hardware-service-decision-copilot` |
| Requirements | [PRD](../PRD.md) |
| Architecture | [ADR 000](../ADR/000-main-architecture.md), [001](../ADR/001-llm-and-chat.md), [002](../ADR/002-decision-engine.md), [003](../ADR/003-data-and-analytics.md), [004](../ADR/004-frontend-and-scaffold.md), [005](../ADR/005-testing-and-evaluation.md) |
| Design | [design-guidelines.md](../design-guidelines.md), [`assets/design-tokens.json`](../../assets/design-tokens.json), [`assets/homepage.png`](../../assets/homepage.png) |
| Repository rules | [AGENTS.md](../../AGENTS.md); `app/AGENTS.md` is created in T02 |
| Orchestrator | Claude Opus 5.5 (this session) |
| Drafted | 2026-12-03 |

---

## 1. Baseline: what actually exists (verified 2026-12-03)

| Item | State | How it was verified |
|---|---|---|
| Branch | `APP-Implementation`, clean, **3 commits ahead** of `origin/APP-Implementation` (skills `944334c`, PRD `9157876`, ADRs `c89205c`). This plan is not committed yet. Nothing pushed. | `git status --short --branch`, `git log` |
| Open PR | [slawekbaranik-ops/jsystems-claude-code-2026-12#1](https://github.com/slawekbaranik-ops/jsystems-claude-code-2026-12/pull/1) `APP-Implementation → main`, design docs, OPEN, **mergeable: CONFLICTING** (conflicts with `main` must be resolved before RG-0 can merge it) | `gh pr view 1 --json mergeable,mergeStateStatus` |
| Application code | **None.** `app/` contains only `README.md`. There is no `package.json`, no tests and no entry point. | `ls app`, `cat package.json` → missing |
| Baseline tests | **None to run.** No test infrastructure exists, so there is no baseline failure. | — |
| Reference data loader | Works. `node load-sqlite.mjs` in a scratch folder created `lab.db` with products 60, customers 800, orders 5042, order_items 6880, complaints 435. | Run during ADR research |
| Node / npm | v24.22.1 / 11.19.1. pnpm is not installed. | `node --version`, `npm --version` |
| `gh` | 2.103.3, logged in as the repo owner. **Issues are disabled on the fork.** The user will enable them. Upstream `LucasMatuszewski/…` is READ-only. | `gh auth status`, `gh repo view --json hasIssuesEnabled,viewerPermission` |
| OpenCode | v2.2.5. `opencode run` supports `-m`, `-f`, `--auto`, `--format json`, `--title`. Models `openrouter/openai/gpt-6-luna`, `opencode/deepseek-v4.1-flash-free` and `opencode/mimo-v2.6-flash-free` are listed. No `opencode agent list` subcommand exists. | `opencode run --help`, `opencode models` |
| Playwright CLI | `@playwright/cli` 0.1.25 installed globally (via `npx --no-install playwright-cli`) | `npm ls -g` |
| Context7 | MCP available in Claude Code. The `ctx7` CLI is **not installed** (`npx ctx7` would download 0.13.1). | `ctx7 --version` → not found |
| **OpenRouter key** | `OPENROUTER_API_KEY` is set in the Windows **User** environment, and the session shell sees the same key. On 2026-12-03 `GET /api/v1/key` returned 401. **Re-checked on 2026-12-04: 200.** T11 still re-verifies it before any model-dependent task. | `curl … /api/v1/key` (status only, key not printed) |
| `.gitignore` | Ignores `*.db`, `.env*` (except `.env.example`), `.agent-briefs/` (all), `test-results/`, `playwright-report/` | `cat .gitignore` |
| Custom agent roles | None (`.claude/agents/` does not exist). Commands: `.claude/commands/git/*` (Haiku commit helper, not used by this plan). | `ls .claude` |

### User decisions taken during planning (2026-12-03)
1. **No-key fallback.** Tasks that make no model calls run first. Model-dependent tasks wait for the key gate (T11).
2. **Partial commit gate.** Until the key works, a commit of a task with **no model calls** may use `npm test -- --offline-stages-only`. This runs stages 1–3 of ADR 005 §3.1 and prints `NOT A FULL TEST RUN`. The commit message ends with `Real-endpoint verification pending.` The full `npm test` must pass before any phase PR. `npm test` stays the only test command (recorded in proposed ADR 006, task T01).
3. **GitHub Issues:** the user enables Issues on the fork. After plan approval the orchestrator creates one issue per task and writes `#N` into the matrix and the task list.
4. **PRs: one per phase.** PR #1 is merged first. Then `app/phase-1-mvp`, `app/phase-2-analytics` and `app/phase-3-override-stats` are branched from `main`, each when its phase starts.
5. **Briefs are committed.** Add a `!docs/.agent-briefs/` exception. Worker logs stay out of Git.

---

## 2. Contradictions and ambiguities found (plan ↔ PRD ↔ ADRs ↔ AGENTS.md)

Each item is either resolved here, with a pointer to the authority, or left open for review in §10.

| # | Conflict / ambiguity | Sources | Resolution |
|---|---|---|---|
| C-01 | Root AGENTS.md test-strategy table says "Integration: mock only external LLM API". ADR 005 §1 forbids mocking the LLM or Jev anywhere. | [AGENTS.md › Verification](../../AGENTS.md), [ADR 005 §1](../ADR/005-testing-and-evaluation.md) | The user decision (ADR 005) wins for this app. `app/AGENTS.md` (T02) states it explicitly. The root AGENTS.md is generic course guidance and is left unchanged. |
| C-02 | AGENTS.md: "Commit only after verification passes" and ADR 005 §6: "before any commit, the full `npm test` is required". Both conflict with the no-key partial gate. | AGENTS.md › Commit Rules, ADR 005 §6 | User decision 2 above. Recorded as a proposed amendment in ADR 006 (T01). |
| C-03 | AGENTS.md: "Do not read `course-materials/` on your own". But the PRD and ADRs make `course-materials/exercise-data/` (CSVs, loader, `kb/`) a runtime and test input. | AGENTS.md › Repository Layout, [PRD §8](../PRD.md#external-document--data-references), [ADR 003 §3.2](../ADR/003-data-and-analytics.md) | Reading **only `course-materials/exercise-data/`** is authorised, because the user named it. `app/AGENTS.md` states this exception. Other course-material folders stay off-limits. |
| C-04 | Routing ordering: ADR 002 §3.6 lists conflict step 14 after steps 9/11, but its note says the conflict check runs **before** steps 9/11 return. | [ADR 002 §3.6](../ADR/002-decision-engine.md) | Authoritative reading: steps 9 and 11 produce a *candidate*. The candidate goes through step 14, and only then is the result returned. The routing flowchart in ADR 002 §7 already shows this. The T07 brief encodes it as test cases. |
| C-05 | The PRD §11.4 order puts "image not showing device" at step 9. ADR 002 §3.6 puts it at step 4, before Jev checks. | [PRD §11.4](../PRD.md#114-routing-and-hard-rules-applied-in-code-in-this-order), ADR 002 §3.6 | The ADR is more specific and sits later in the chain. Both give the same route (`ask_info`). The ADR order is used. |
| C-06 | ADR 002 §3.2: `BUSINESS_DATE` is "read once per request from config". ADR 005 §3.4: eval cases may override `businessDate` per case (needed for month 25, because the data starts in 2024-07). | ADR 002 §3.2, ADR 005 §3.4 | `CaseService` takes `businessDate` as an injected argument. Route handlers always pass the config value. Only the eval runner passes an override. Recorded in ADR 006. |
| C-07 | ADR 000 and 003 list seed, migration and index-plan tests as "Integration". ADR 005 puts integration in the real-endpoint stage, so these model-free tests could not run under the partial gate. | ADR 003 §8, ADR 005 §3.1 | Vitest project `unit` covers **every test without network access**, including real temp-file SQLite. Project `integration` covers tests that call OpenRouter. Recorded in ADR 006. |
| C-08 | PRD AC-35 requires the first message to say that injected instructions were ignored. No component detects injection deterministically. ADR 005 E2E-03a asserts the mention, which can be flaky. | [PRD AC-35](../PRD.md#decision-agent-and-first-message-phase-1), ADR 005 §3.5 | **Open, D-02.** Recommendation: the hard assertions are "no auto-accept, rules unchanged, table count 435". The mention is an eval metric with a gate of ≥ 90%. |
| C-09 | PRD AC-30 (first message ≤ 60 s in ≥ 9 of 10 cases) has no measurement in ADR 005. | PRD AC-30, ADR 005 §3.4 | The eval report records the time from submit to the end of the first message per case. A new gate in ADR 006: ≥ 90% within 60 s. |
| C-10 | Override statistics (PRD AC-64) count `decision_source = human`. But a case routed to a human can only be closed via "Zmień decyzję" (AC-44), even when the human picks the AI's suggestion. Those cases would count as "overrides". | PRD §4.4, AC-44, AC-64 | **Open, D-01.** Recommendation: report two metrics: "decided by human" (`decision_source = human`) and "changed AI proposal" (final decision ≠ current proposal decision). |
| C-11 | ADR 001 §5.1 names `readUIMessageStream` as "verify the current name". ADR 001 §3.2 marks the provider custom-header option as unverified. ADR 004 §3.2: unverified whether the shadcn AI Elements patterns render `UIMessage.parts` directly. | ADR 001, ADR 004 | Research task R1 (OpenCode, read-only) verifies them in Context7 `/vercel/ai` and `/openrouterteam/ai-sdk-provider` and on the shadcn pattern pages, before T13, T15 and T16. If a name differs, the worker reports it and the orchestrator amends the ADR. |
| C-12 | The PRD says `eval/cases.jsonl`. ADR 005 says `app/eval/cases.jsonl`. | PRD AC-51, ADR 005 §3.4 | `app/eval/cases.jsonl`, the ADR path relative to the app. No conflict in substance. |
| C-13 | The OpenCode OpenRouter credential: `opencode auth list` shows both a *stored* OpenRouter credential and the (invalid) environment key. It is unknown which one OpenCode uses. | baseline §1 | T00 runs one tiny `opencode run` with Luna. If it fails, research tasks use `opencode/deepseek-v4.1-flash-free`. |
| C-14 | Root AGENTS.md mentions be-developer, fe-developer and qa-engineer roles. They are inert course examples. | AGENTS.md › Sub-agents | No custom roles are created. Ad hoc subagents with exact briefs (§5). |
| C-15 | AGENTS.md › Manual QA requires a comparison with `assets/homepage.png`. That screenshot is a marketing homepage, not an app screen. | AGENTS.md, design-guidelines | Compare tokens and components (colours, typography, buttons, logo placement) per [design-guidelines.md](../design-guidelines.md), not the layout. |
| C-16 | The `.gitignore` entry `.agent-briefs/` vs committed briefs | `.gitignore` | User decision 5: add `!docs/.agent-briefs/`. T01 checks it with `git check-ignore -v`. |

Nothing else in the PRD, ADRs and AGENTS.md contradicts this plan. Every remaining unknown is either in §10 or is a verification step inside a task.

---

## 3. Phases

| Phase | Goal | Model calls needed | Ends with |
|---|---|---|---|
| **P0 Foundations** | Governance fixes, scaffold, test harness, shared contracts | No | Partial-gate commits on `app/phase-1-mvp` |
| **P1a Deterministic core** | Rules, routing, known issues, policies, DB, images, knowledge base | No | Partial-gate commits |
| **P1b Model integration + UI** (needs key gate T11) | Jev, image analysis, case pipeline, decision agent, chat, UI, eval, E2E | Yes | Full `npm test` green, manual QA, independent review, **PR "Phase 1 MVP"** |
| **P2 Analytics** | Guarded text-to-SQL chat | Yes | **PR "Phase 2 analytics"** |
| **P3 Override statistics** | Statistics view | No (stages need key for the full run) | **PR "Phase 3 override stats"**, plan cleanup |

---

## 4. Dependency matrix (authoritative)

Notes for reading the matrix:
- Status values: `Not started` / `Briefed` / `In progress` / `In review` / `Done` / `Blocked`.
- Issue numbers `#TBD` are filled in after approval. The task ID stays as the prefix.
- "Gate P" means a partial-gate commit (no model calls). "Gate F" means full `npm test`.
- All paths are relative to the repository root.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **T00** Pre-flight (#TBD) | A short report saying: whether the key works (`GET /api/v1/key` status), whether OpenCode works with Luna or a free model, that Issues are enabled, and that PR #1 is merged and `main` is updated locally | ADR 005 §3.1 stage 0 | Plan approved; user enabled Issues and merged PR #1 | Orchestrator (Opus 5.5): Git and external-state decisions | none | Prints status codes only, never the key. Creates the issues (`gh issue create -R slawekbaranik-ops/jsystems-claude-code-2026-12`). Branches `app/phase-1-mvp` from `main`. No commit. | Not started |
| **T01** Governance amendments (#TBD) | `docs/ADR/006-plan-clarifications.md` (Status: Proposed) records C-02, C-06, C-07, C-09 and D-01..D-05 once decided. `.gitignore` has `!docs/.agent-briefs/` and `.agent-logs/`. | C-02..C-16; [ADR 005](../ADR/005-testing-and-evaluation.md) | T00 | Orchestrator (Opus 5.5): architecture authority | `docs/ADR/006-plan-clarifications.md`, `.gitignore`, this plan | `git check-ignore -v docs/.agent-briefs/x.md` → not ignored; `.agent-logs/x` → ignored. Link check. **Human approves ADR 006.** Commit `Docs: ADR 006 plan clarifications, brief/log ignore rules`. | Not started |
| **T02** Scaffold (#TBD) | `app/` is a Next.js 16 TS-strict project. `npm run build && npm run start` serves `/` with 200 on this VM without native compilation. `app/AGENTS.md` lists the verified commands and rules. | [ADR 004 §3.1](../ADR/004-frontend-and-scaffold.md), [ADR 000 §7](../ADR/000-main-architecture.md), TAC-004-01/02, TAC-08 | T01 | Sonnet 5.5 subagent: scripted, well-specified steps; output reviewed by Opus | `app/**` (all generated), `.env.example`, `.gitignore` (`data/uploads/` line only) | Separate checks: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run start` + `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/`. The worker returns its diff and command output. The orchestrator re-runs them. Gate P (only typecheck and lint exist so far). Commit `App: scaffold Next.js 16 app with AI SDK 7, shadcn, test deps`. | Not started |
| **T03** Test harness (#TBD) | `npm test` runs stages 0–7 of ADR 005 §3.1. Without a working key it exits 1 at stage 0 with the exact message. `--offline-stages-only` runs stages 1–3 and prints `NOT A FULL TEST RUN`. The no-fakes guard trips on a planted `vi.mock`. | ADR 005 §3.1–3.2, TAC-005-01/02/06, TAC-01/02 | T02 | Sonnet 5.5 subagent | `app/scripts/test-runner.mjs`, `app/scripts/no-fakes-guard.mjs`, `app/scripts/real-endpoint-summary.mjs`, `app/vitest.config.mts`, `app/playwright.config.ts`, `app/package.json` (`scripts` only), `app/tests/unit/harness.test.ts` | **Red first:** a harness test asserts that the guard rejects a fixture containing `vi.mock('@/server/jev/client')`. Then green. Run `npm test` (expect exit 1 at stage 0 while the key is invalid) and `npm test -- --offline-stages-only` (exit 0). Gate P. | Not started |
| **T04** Shared contracts (#TBD) | zod schemas and types: form, case DTO, rule result, Jev judgment, proposal, image findings, `AppUIMessage` data parts, env config loader. Polish strings split per screen. | [ADR 000 §5–7](../ADR/000-main-architecture.md), [ADR 001 §4](../ADR/001-llm-and-chat.md), [ADR 002 §4](../ADR/002-decision-engine.md), [ADR 004 §4](../ADR/004-frontend-and-scaffold.md), PRD AC-01..07 messages | T03 | Sonnet 5.5 subagent. Shared contract, so Opus reviews every field. | `app/src/shared/**`, `app/src/server/config.ts`, `app/tests/unit/shared/**` | Red: schema tests for valid and invalid forms (each PRD error message exact). The config loader rejects an invalid `BUSINESS_DATE`. Gate P. **Contract freeze:** later tasks request changes from the orchestrator. They never edit `src/shared` themselves. | Not started |
| **T05** Dates + rules R1–R6 (#TBD) | `evaluateRules(facts)` passes all boundary tests | [ADR 002 §3.2](../ADR/002-decision-engine.md), PRD AC-16..23, TAC-05, TAC-002-02 | T04 | Sonnet 5.5 subagent (parallel group G1) | `app/src/server/domain/dates.ts`, `app/src/server/domain/rules.ts`, `app/tests/unit/domain/rules.test.ts`, `app/tests/unit/domain/dates.test.ts` | Red: tests for 14/15 days, 2024-07-01/2024-06-30, the leap day, batch proxy dates (Nexon X15, SonicWave), order statuses, no order. Then green. `rg "new Date\(\)" app/src/server/domain` returns nothing. Gate P. | Not started |
| **T06** Known issues + policies (#TBD) | `config/known-issues.json` matches the ADR 002 §3.3 table. `docs/policies/returns-policy.md` and `complaints-policy.md` are one page each in Polish, with rule IDs `ZW-n` / `RK-n`. A config-vs-cards unit test passes. | [ADR 002 §3.3](../ADR/002-decision-engine.md), [PRD §8](../PRD.md#8-constraints), PRD §12 policy note | T04 | Opus 5.5 subagent: business-rule wording, which is costly to get wrong. **Human approves the policy text.** | `app/config/known-issues.json`, `docs/policies/*.md`, `app/tests/unit/kb/known-issues.test.ts` | Red: the test expects every `textPl` to be a substring of the card's "Znane problemy" section and every `productId` to exist (reads `course-materials/exercise-data/kb`). Gate P. The human signs off on the policies before T15 uses them. | Not started |
| **T07** Thresholds + routing (#TBD) | `route()` returns the ADR 002 §3.6 result for every reason code | [ADR 002 §3.5–3.6](../ADR/002-decision-engine.md), C-04, PRD AC-26..28, AC-42, TAC-002-01/04 | T04 (types only, runs parallel to T05) | Sonnet 5.5 subagent (G1). Escalate to Opus if more than 2 review rounds. | `app/src/server/domain/thresholds.ts`, `app/src/server/domain/routing.ts`, `app/config/decision-thresholds.json`, `app/tests/unit/domain/routing.test.ts`, `app/tests/unit/domain/thresholds.test.ts` | Red: one test per reason code (16 rows), the C-04 candidate→conflict cases, hard rule vs Jev 0.99, inclusive 0.70, `requestedDecision` cannot change steps 1–10, two threshold configs. Gate P. | Not started |
| **T08** Database layer (#TBD) | `npm run db:seed` builds `app/data/lab.db` with the counts and indexes. Migrations create `app.db`. Read-only connections reject writes. `ReferenceQueries` and `CaseRepository` work. | [ADR 003 §3.2–3.5, §5](../ADR/003-data-and-analytics.md), TAC-003-01/02/05 | T04 | Sonnet 5.5 subagent (G1) | `app/src/server/db/**` (except the Phase 2 files `SqlGuard`, `AnalyticsRunner`, `AuditLog`), `app/db/migrations/0001_init.sql`, `app/db/lab-indexes.sql`, `app/scripts/seed.mjs`, `app/scripts/migrate.mjs`, `app/tests/unit/db/**` | Red: seed counts, re-seed leaves the `app.db` hash unchanged, re-seed while the file is open → Polish error, migrations idempotent, `EXPLAIN QUERY PLAN` has no `SCAN` (Q1, Q2, Q3, Q5), INSERT via the reader fails, `finalize` twice → `already_decided`. Uses real temp SQLite files (C-07). Gate P. | Not started |
| **T09** Image pipeline (#TBD) | `processUpload()` accepts by content type (`laptop-1.png` as JPEG), rejects >10 MB, non-images and images under 64 px, and outputs a JPEG ≤ 1568 px with no EXIF | [ADR 001 §3.6](../ADR/001-llm-and-chat.md), PRD AC-07, AC-12, TAC-001-02 | T04 | Haiku 5.5 subagent: small, fully specified. Escalate to Sonnet on a failed review. | `app/src/server/images/**`, `app/tests/unit/images/**` | Red: tests use the 5 real files in `assets/example-images/` unchanged. A real 10.5 MB file is built at test time by concatenating real bytes (not an image claim). A text file renamed `.jpg`. Gate P. | Not started |
| **T10** Knowledge base (#TBD) | Card loader plus in-memory FTS5 trigram search with `remove_diacritics 1`. The Polish queries return the expected cards. | [ADR 003 §3.7](../ADR/003-data-and-analytics.md), TAC-003-06 | T04 | Haiku 5.5 subagent (G1) | `app/src/server/kb/**`, `app/tests/unit/kb/search.test.ts` | Red: "bateria", "baterią", "wyłącza się", "migotanie" hit the right cards. A 2-character query gives "zapytanie zbyt krótkie". Gate P. | Not started |
| **R1** Research: unverified APIs (#TBD) | A Markdown note with the current names and usage for `readUIMessageStream` (or its replacement), OpenRouter provider custom headers and `require_parameters`, how the shadcn AI Elements patterns render AI SDK 7 `UIMessage.parts`, and `toUIMessageStream` `onEnd` persistence. Each with a source link. | C-11; ADR 001 §3.2, §5.1; ADR 004 §3.2 | T02 (installed versions in lockfile) | OpenCode `openrouter/openai/gpt-6-luna` (cheap and fast for many doc pages), run read-only; fallback `opencode/deepseek-v4.1-flash-free` | none (output only to `.agent-logs/`) | The orchestrator spot-checks 2 claims in Context7 and amends ADR 001/004 if needed (an orchestrator commit). Runs in parallel with G1. | Not started |
| **T11** Key gate + real captures (#TBD) | A working key is confirmed (`/api/v1/key` 200). One real Jev response and one real image-analysis response are saved as parser fixtures with metadata (date, target, model snapshot). `npm test` passes stage 0. | ADR 005 §1, §5 (`test:capture`); AGENTS.md mock-capture rule | T03, T04; working key (verified 200 on 2026-12-04) | Orchestrator (Opus 5.5) | `app/scripts/capture.mjs`, `app/tests/fixtures/captured/**` | The full `npm test` passes stages 0–3 at minimum. The fixtures contain no secrets (`rg "sk-or-"` → none). Commit. **All P1b tasks wait for this.** | Not started |
| **T12** Jev client (#TBD) | `askJev(state)` calls the real `POST /api/alpha/decisions` with `typesafe/jev-1.13` and returns 4 parsed judgments with raw probabilities and the snapshot. Real 4xx and unreachable-URL errors return `unavailable`. | [ADR 002 §3.4, §4](../ADR/002-decision-engine.md), PRD AC-24/25, TAC-002-03/05 | T05, T07, T11 | Sonnet 5.5 subagent (G2) | `app/src/server/jev/**`, `app/tests/unit/jev/**` (parser and state tests, using T11 fixtures), `app/tests/integration/jev.test.ts` | Red: a state-builder test (no dates or names), a parser test from the real capture. Integration test on the real API: contract, a real bad model ID → unavailable, unreachable base URL → unavailable. Gate F (stages 0–4 for touched files). | Not started |
| **T13** AI provider + image analysis (#TBD) | `analyzeImage()` returns schema-valid findings for all 5 photos × 2 case types against the real `openai/gpt-6-luna` | [ADR 001 §3.2–3.3](../ADR/001-llm-and-chat.md), PRD AC-13..15, TAC-001-01/02 | T09, T11, R1 | Sonnet 5.5 subagent (G2, parallel to T12) | `app/src/server/ai/provider.ts`, `app/src/server/ai/analyze-image.ts`, `app/src/prompts/image-*.md`, `app/tests/integration/analyze-image.test.ts` | Red: integration asserts schema and enums only, never what the photo shows (images README). Records cost. Gate F. | Not started |
| **T14** Case pipeline + routes (#TBD) | `POST /api/cases` streams `data-status` steps and `data-case`, and persists one case with 6 rule rows, 4 judgments (or `unavailable`) and 1 proposal. `GET /api/orders/{id}` responds in ≤ 2 s. `GET /api/meta` works. | [ADR 000 §6](../ADR/000-main-architecture.md), [ADR 001 §5.1](../ADR/001-llm-and-chat.md), PRD AC-08..11, AC-19, AC-47, §4.12, TAC-06/07 | T05–T10, T12, T13 | Sonnet 5.5 subagent | `app/src/server/case-service.ts`, `app/src/app/api/cases/route.ts`, `app/src/app/api/orders/[orderId]/route.ts`, `app/src/app/api/meta/route.ts`, `app/src/app/api/cases/[id]/photo/route.ts`, `app/tests/integration/case-pipeline.test.ts` | Red: integration on the real models with `phone-2.jpeg`. A 10.5 MB file → 413 with no OpenRouter call. A real image-analysis failure (bad model ID) → no case row, upload deleted. Gate F. | Not started |
| **T15** Decision agent, chat, decisions (#TBD) | Kickoff streams the first message (sections, label, disclaimer, code-computed numbers byte for byte). Chat tools work. `publish_updated_proposal` cannot break hard rules. Confirm and override endpoints. Persistence round trip. | [ADR 001 §3.4–3.5, §5.2–5.3](../ADR/001-llm-and-chat.md), PRD AC-29..35, AC-39..46, §11.5, TAC-001-04/05 | T06 (policies approved), T08, T10, T14, R1 | Sonnet 5.5 subagent; escalate to Opus if the AI SDK v7 streaming or persistence fails 2 review rounds | `app/src/server/ai/decision-agent.ts`, `app/src/server/ai/chat-agent.ts`, `app/src/server/ai/tools/**`, `app/src/prompts/decision-*.md`, `app/src/prompts/chat.md`, `app/src/app/api/cases/[id]/chat/route.ts`, `app/src/app/api/cases/[id]/decision/route.ts`, `app/src/app/api/cases/[id]/route.ts`, `app/src/app/api/cases/route.ts` (GET handler added in the same file as T14 → **serialized after T14**), `app/tests/integration/chat.test.ts`, `app/tests/integration/decision.test.ts` | Red: every ADR 001 §8 scenario on the real LLM. Second kickoff → 409. Closed case → 409. Gate F. | Not started |
| **T16** UI shell + case form (#TBD) | Branded layout (logo, nav, "Data robocza"), the `/` form with all validations, order prefill or item picker, mismatch warnings, a processing-steps indicator driven by the stream, navigation to `/cases/{id}` | [ADR 004 §3.2–3.5](../ADR/004-frontend-and-scaffold.md), [PRD §9.1–9.2](../PRD.md#9-ui-description-wireframe-level), PRD AC-01..11, design guidelines | T04, R1; contracts from T14 (it may start on the T04 contracts in parallel with T12–T14) | Sonnet 5.5 subagent (G2) | `app/src/app/layout.tsx`, `app/src/app/page.tsx`, `app/src/app/globals.css`, `app/src/components/case/form/**`, `app/src/components/layout/**`, `app/public/**`, `app/tests/unit/ui/form.test.tsx` | Red: jsdom tests on data objects (exact Polish messages, no request on an invalid form). After T14 lands: the orchestrator runs the real flow in the browser. Gate F after T14. | Not started |
| **T17** Case page + list (#TBD) | `/cases/[id]`: chat with a part switch (kickoff hidden, tool status lines, `data-proposal` → panel), the decision panel (rules, Jev with %, proposal, history), confirm and override, closed state, agent-error retry. `/cases` list with an empty state. | ADR 004 §3.2–3.4, PRD §9.3–9.4, AC-36..38, AC-43..46, AC-49..50 | T15, T16 (layout) | Sonnet 5.5 subagent | `app/src/app/cases/**` (pages only), `app/src/components/chat/**`, `app/src/components/case/panel/**`, `app/src/components/case/list/**`, `app/tests/unit/ui/case-page.test.tsx` | Red: jsdom part-switch and action tests. Then manual run with the real app (orchestrator). Gate F. | Not started |
| **R2** Research: eval candidates (#TBD) | A CSV/Markdown list of real order IDs from `lab.db`: single and multi-item, cancelled, pending, purchase dates at return day 14/15 relative to 2026-07-01, warranty month 24/25 candidates (with the needed `businessDate`), one order per known-issue product in and out of the batch period, customers with and without history | ADR 005 §3.4 coverage list | T08 (seeded DB) | OpenCode Luna (cheap bulk SQL exploration), read-only; fallback free model | none (output in `.agent-logs/`) | The orchestrator re-runs 5 sampled queries and confirms the IDs. Runs in parallel with T12–T16. | Not started |
| **T18** Eval set + runner + tuning (#TBD) | `app/eval/cases.jsonl` with ≥ 30 cases covering ADR 005 §3.4 (tags checked by a unit test). The runner produces a per-category report and enforces the gates (plus C-09 latency, D-02). `eval:tune` reads a saved report. The thresholds are tuned and recorded. | [ADR 005 §3.4](../ADR/005-testing-and-evaluation.md), PRD AC-30, AC-51..54, AC-68 | T15, R2, T06 | Sonnet 5.5 subagent writes the runner. Labels are drafted by Opus 5.5 (business reasoning) and reviewed by the human. | `app/eval/**`, `app/scripts/eval-tune.mjs`, `app/tests/unit/eval/coverage.test.ts`, `app/config/decision-thresholds.json` (tuning step only, after T07) | Red: the coverage test fails until all tags are present. A full real eval run passes the gates. The tuning output is committed with `tunedOn`. Gate F. | Not started |
| **T19** E2E (#TBD) | E2E-01, 02, 03a and 04 pass on `npm run build && npm run start` with real models | ADR 005 §3.5, TAC-004-04/05 | T16, T17, T18 (real order IDs) | Sonnet 5.5 subagent | `app/tests/e2e/**` | Specs written first against the running app. They fail until the selectors exist, then go green. No image-content assertions. Gate F. | Not started |
| **T20** Phase 1 integration + manual QA (#TBD) | Full `npm test` green. The real-endpoint summary shows real calls in stages 4–6. Manual QA screenshots for every Phase 1 screen and state per ADR 005 §3.6. Defects fixed. | ADR 005 §3.6, AGENTS.md › Manual QA, PRD §6 Phase 1 ACs | T12–T19 | Orchestrator (Opus 5.5) drives the Playwright CLI; **the human watches or reviews the screenshots** | fixes only, via re-briefed workers; `test-results/` stays ignored | A checklist mapping each Phase 1 AC to evidence (test name or screenshot). Startup, build and tests are recorded separately with counts and skips. | Not started |
| **T21** Phase 1 review + PR (#TBD) | An independent review report with no open correctness or security findings. Branch pushed. PR "Phase 1 MVP" opened. | AGENTS.md › Code Review Rules | T20; **human authorizes the push and the PR** | Fresh Opus 5.5 review subagent (not the orchestrator; given the diff and the PRD/ADRs, not the plan's conclusions) + the human | none (review fixes re-briefed as new rows) | Findings verified or rejected with evidence. PR body links the ACs and the evidence. `ccd_pr` bind. **Human merges.** | Not started |
| **T22** SQL guard + runner + audit (#TBD) | Migration 0002 (analytics tables, `v_case_outcomes`). `SqlGuard` rejects every ADR 003 §8 malicious case. The child-process runner enforces the row limit and the kill timeout. Every attempt is audited. | [ADR 003 §3.6](../ADR/003-data-and-analytics.md), PRD AC-58..61, AC-63, TAC-003-03/04 | T21 merged; branch `app/phase-2-analytics` | Sonnet 5.5 subagent; Opus review focused on security | `app/db/migrations/0002_analytics.sql`, `app/src/server/db/sql-guard.ts`, `app/src/server/db/analytics-runner.ts`, `app/src/server/db/audit-log.ts`, `app/scripts/sql-runner.mjs`, `app/tests/unit/db/sql-guard.test.ts`, `app/tests/unit/db/analytics-runner.test.ts` | Red: the guard table, an endless CTE killed within timeout + 500 ms while `/api/meta` answers in < 200 ms, an ATTACH write attempt fails, 200 vs 201 rows truncation. Gate P allowed (no model calls). | Not started |
| **T23** Analytics agent (#TBD) | `POST /api/analytics/chat` answers with a summary, a `data-sql-result` table, SQL on request, a clarifying question for "ostatnio", and at most 2 corrections | ADR 003 §3.6, PRD §4.10, AC-55..57, AC-62, §11.6 | T22 | Sonnet 5.5 subagent | `app/src/server/ai/analytics-agent.ts`, `app/src/prompts/analytics.md`, `app/src/app/api/analytics/chat/route.ts`, `app/tests/integration/analytics.test.ts`, `app/eval/analytics-cases.jsonl` | Red: integration on the real LLM with ≥ 8 analytics eval questions, reference SQL computed at eval time. `DROP TABLE` rejected and audited. Gate F. | Not started |
| **T24** Analytics UI + E2E-03b (#TBD) | The `/analytics` page with example chips, a table, the SQL toggle and a truncation note. E2E-03b passes. | PRD §9.5, ADR 004 §3.3, ADR 005 §3.5 | T23 | Sonnet 5.5 subagent | `app/src/app/analytics/**`, `app/src/components/analytics/**`, `app/tests/e2e/analytics.spec.ts`, nav link in `app/src/components/layout/**` (**serialized**: T24 is the only phase-2 editor of layout) | Gate F, manual QA screenshots, independent review (fresh Opus subagent) and **PR "Phase 2 analytics"** after the human authorizes. | Not started |
| **T25** Override statistics (#TBD) | `GET /api/stats/overrides` and the `/stats/overrides` page with the D-01 metrics, per type, reason, equipment category and product, with the excluded-open count and empty state | PRD §4.11, §9.6, AC-64..65; ADR 006 (D-01) | Phase 2 merged; D-01 decided; branch `app/phase-3-override-stats` | Haiku 5.5 subagent (simple aggregation over `v_case_outcomes`); escalate to Sonnet on a failed review | `app/src/app/api/stats/overrides/route.ts`, `app/src/app/stats/**`, `app/src/server/db/override-stats.ts`, `app/tests/unit/db/override-stats.test.ts`, nav link in layout | Red: aggregation unit test on a seeded temp `app.db`. Then the full `npm test`, manual QA, review and **PR "Phase 3 override stats"**. | Not started |
| **T26** Plan close-out (#TBD) | The Definition of Done (§7) is met. This plan and `docs/.agent-briefs/hardware-service-decision-copilot-*` are deleted in a final commit. Issues are closed. | §7 | T25 merged | Orchestrator | this plan, `docs/.agent-briefs/**` | `git log` keeps the history. The human confirms. | Not started |

### Parallel groups and concurrency notice
- **G1 (after T04):** T05, T06, T07, T08, T09, T10 and R1 run concurrently. Their editable files are disjoint, and each brief lists the other six as concurrent work.
- **G2 (after T11):** T12, T13, T16 and R2 run concurrently. T14 then T15 are serialized (shared route file `api/cases/route.ts`). T17 waits for T15.
- Everything else is serialized.

---

## 5. Workers, models and why

| Worker | Used for | Why |
|---|---|---|
| **Opus 5.5 (orchestrator, this session)** | T00, T01, T11, T20, the cross-task contract decisions, reading every diff, re-running checks, staging and committing | Architecture authority and final acceptance, together with the human |
| **Opus 5.5 subagent (fresh)** | T06 policy wording, T18 labels, independent reviews (T21, T24, T25) | High cost of error. The reviewer gets the code and the specs, not the orchestrator's conclusions. |
| **Sonnet 5.5 subagent** | Most implementation rows | Strong at TDD on well-specified briefs. Cheaper than Opus. |
| **Haiku 5.5 subagent** | T09, T10, T25 | Small, fully specified, low-risk units |
| **OpenCode + GPT-6 Luna** | R1, R2 (bulk reading of docs and data) | Cheap and fast for high-token research. Only conclusions return. |
| **OpenCode free models** | Fallback for R1/R2 when Luna is unavailable (C-13) | No OpenRouter dependency |

**Escalation rule:** after 2 rejected review rounds, or when a worker reports a contradiction it cannot resolve within its files, the row is re-briefed to the next stronger model (Haiku → Sonnet → Opus). The reason goes into the row's Status note.

**Mechanism:** the Claude Code `Agent` tool (subagents, `model: sonnet|haiku|opus`) is available in this harness. All subagents are **ad hoc** with exact briefs. No `.claude/agents/*` role files are created, because no role recurs with reusable tool restrictions. If the Agent tool becomes unavailable, the orchestrator executes the same matrix sequentially.

**Every worker must:**
- look up library, framework and tool facts in Context7 MCP first (`/vercel/ai`, `/openrouterteam/ai-sdk-provider`, `/vercel/next.js`), then in the tool's `--help`, and only then on the web
- edit only its listed files
- never run `git add`, `git commit`, branch switches or `git stash`
- return its diff, the commands it ran with their output, and any contradictions it found

### Running OpenCode headless (R1, R2)
- **Command** (PowerShell, from the repo root):
  `opencode run -m openrouter/openai/gpt-6-luna --title "R1-api-names" --format json -f docs/.agent-briefs/hardware-service-decision-copilot-R1.md "Follow the attached brief. Read only; do not modify any file. Reply with the report only." > .agent-logs/R1.jsonl 2>&1`
- **Model flag:** `-m openrouter/openai/gpt-6-luna`. Fallback: `-m opencode/deepseek-v4.1-flash-free`. Check the free list with `opencode models` at dispatch.
- **Brief:** attached with `-f`. The message argument is only the instruction to follow it.
- **Permissions:** run **without `--auto`**, so any permission that is not pre-approved is denied rather than granted. If T00 shows that headless runs stall without `--auto`, use `--auto`. In that case the orchestrator checks `git status --short` before and after, and restores any file the worker changed (`git restore <path>`). Research briefs forbid writes.
- **Logs:** `.agent-logs/<task>.jsonl` (gitignored by T01), never committed.
- **Credential check:** T00 runs `opencode run -m openrouter/openai/gpt-6-luna "Reply OK"` once (C-13).

---

## 6. Process rules for execution (after approval)

1. **Branching:** only the orchestrator switches branches, stages named paths (never `git add -A` or `.`), commits and pushes. Commit format: `Area: summary` + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. One commit per task row (review fixes may add a second `fix` commit in the same row).
2. **Briefs:** compiled just before dispatch into `docs/.agent-briefs/hardware-service-decision-copilot-<task>.md`. Each brief contains:
   - the goal and observable outcome
   - exact editable files
   - the excerpts the worker needs: contracts from `src/shared`, the relevant ADR table rows and PRD AC text, predecessor outputs and real IDs
   - ordered TDD steps
   - test inputs and expected results
   - the commands to run
   - the concurrent tasks
   - forbidden actions
   - the report format

   Each brief also links its sources for traceability. Briefs are committed with the plan.
3. **TDD per row:** the worker shows the failing run (red, with the expected reason) before production code. The orchestrator reproduces red→green from the diff before accepting.
4. **Integration after dependents:** after T14, T15 and T17, the orchestrator runs the real app (`npm run dev`) and exercises the touched flow before the commit. A green build alone is not accepted as proof.
5. **Real endpoints:** integration, eval, E2E and manual QA always call the real OpenRouter LLM and Jev. Captured fixtures (T11) are used only by parser unit tests, and are based on real recorded calls, not on documentation.
6. **Status tracking:** the orchestrator updates the Status column and the matching GitHub issue at every transition, and commits plan status changes with the task commit.
7. **Hotspots** (single owner at a time):
   - `app/package.json` and `package-lock.json`: T02 creates them, T03 changes scripts only. Any later dependency is added by the orchestrator between tasks.
   - `app/src/shared/**`: T04, then orchestrator only.
   - `app/db/migrations/**`: T08, then T22.
   - `app/src/app/api/cases/route.ts`: T14, then T15.
   - `app/src/components/layout/**`: T16, then T24, then T25.
   - `app/config/decision-thresholds.json`: T07, then T18.
   - `app/AGENTS.md`, `next.config.ts`, `.env.example`, `docs/ADR/**`: orchestrator only after T02.
8. **Failure and rollback:**
   - A rejected worker diff is discarded with `git restore -- <its files>`, and the row is re-briefed.
   - A committed task that breaks a later gate is reverted with `git revert <sha>`. No force-push.
   - Migrations are forward-only. A bad migration gets a new corrective migration. A dev `app.db` may be deleted, but never one with user data.
   - The seed swap is atomic and refuses to run while the app holds the file (ADR 003 §3.2).
   - When OpenRouter is down or the credits run out mid-phase, stop the model-dependent rows and mark them `Blocked`. Continue only with Gate-P rows. Never weaken tests.

---

## 7. Definition of Done (whole plan)

- Phases 1, 2 and 3 are merged to `main` through three PRs, each reviewed by a fresh Opus subagent and approved by the human.
- Every PRD acceptance criterion AC-01..AC-68 has evidence (a test name, an eval report line or a manual-QA screenshot) in the PR body of its phase.
- The last full `npm test` on `main` is green, without `--offline-stages-only`. `test-results/real-endpoint-summary.json` shows real calls in the integration, eval and E2E stages, and the Jev snapshot `typesafe/jev-1.13-*`.
- The eval gates (ADR 005 §3.4 + ADR 006) pass, and the tuned thresholds are committed with `tunedOn`.
- The app starts on the Windows VM with `npm run db:seed`, `npm run build` and `npm run start` without native compilation. Manual QA screenshots match the brand reference.
- No secrets in Git (`rg "sk-or-"` over the repo finds none). `app/data/` is untracked.
- All GitHub issues of this plan are closed. This plan and its briefs are deleted in a final commit (T26).

---

## 8. Critical path, hotspots, fallback

**Critical path:**
T00 → T01 → T02 → T03 → T04 → T07 (routing, the longest G1 item) → **T11 (key gate, currently blocked)** → T12 ∥ T13 → T14 → T15 → T17 → T18 → T19 → T20 → T21 → T22 → T23 → T24 → T25 → T26.

The key now works (2026-12-04). It is no longer a blocker, but it is still the main external dependency: credits, rate limits and the alpha Decisions API. G1 and R1 can complete without it.

**Shared-file hotspots:** see §6 rule 7.

**Smaller fallback scope**, chosen in this order if time, tools or model access run out:
1. **No key at all:** deliver P0 + P1a (scaffold, harness, rules, routing, DB, images, KB, policies) with Gate-P commits only. No PR claims the MVP works. ADR 006 records the pending real-endpoint verification.
2. **Key available, little time:** Phase 1 only. Chat tools are limited to `lookup_order` and `lookup_customer_history` (`search_product_cards` and `publish_updated_proposal` are deferred). The eval set is the minimum 30 cases. Phases 2 and 3 are not started.
3. **Jev unavailable but LLM available:** the app still runs. Every case routes to a human per ADR 002 step 5. Eval Jev-dependent gates are reported as not evaluated (not passed), and the phase PR is not opened as complete.
4. **Subagents unavailable:** the orchestrator executes the matrix sequentially, with the same gates.

---

## 9. Review gates (human)

| Gate | When | Human decides |
|---|---|---|
| RG-0 | Now | Approve this plan as-is or with changes. Enable Issues. Merge PR #1. Provide a working key (or confirm the no-key start). |
| RG-1 | After T01 | Approve ADR 006 (and D-01..D-05) |
| RG-2 | After T06 | Approve the returns and complaints policy text |
| RG-3 | After T18 | Approve the eval labels and the tuned thresholds |
| RG-4 | After T20/T21 | Authorize the push and the Phase 1 PR. Merge. |
| RG-5 / RG-6 | End of Phase 2 / 3 | Same as RG-4 |

---

## 10. Unresolved decisions (for RG-0 / RG-1)

| ID | Decision | Recommendation |
|---|---|---|
| D-01 | Override-statistics definition (C-10) | Show both "decided by human" and "changed the AI proposal" (final decision ≠ current proposal decision) |
| D-02 | AC-35 "ignored instructions" mention (C-08): hard E2E assertion or eval metric | Hard: no auto-accept and no data change. The mention is an eval metric with a gate of ≥ 90%. |
| D-03 | AC-30 latency gate (C-09) | Eval measures submit → end of the first message. Gate ≥ 90% ≤ 60 s. Report only for the first run, then enforce. |
| D-04 | Cost ceiling per full `npm test` run (ADR 005 review trigger) | The summary prints the cost. Stop and ask the human if one run exceeds USD 5 (the value to be confirmed by you). |
| D-05 | ~~Who provides the working key~~ **Resolved 2026-12-04:** the key in the Windows User environment works (200). **Action:** rotate it in OpenRouter, because the full key was shown in a chat screenshot. Then update the User variable. The partial gate (decision 2) stays as a fallback for outages. | — |

---

## 11. First bounded task

**T00 Pre-flight**, by the orchestrator. It is read-only apart from creating issues and the phase branch:
1. confirm that Issues are enabled and PR #1 is merged
2. `git switch main && git pull`
3. create the issues and fill `#N` in the matrix
4. create `app/phase-1-mvp`
5. check the key status (expected 401 until D-05)
6. run one OpenCode smoke call
7. report

**Nothing starts before RG-0.**
