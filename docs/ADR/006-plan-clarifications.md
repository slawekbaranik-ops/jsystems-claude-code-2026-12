# ADR-006: Implementation Plan Clarifications

**Date:** 2026-12-04
**Status:** Accepted
**Relates to:** [PRD](../PRD.md), [ADR 000](000-main-architecture.md)–[005](005-testing-and-evaluation.md), root [AGENTS.md](../../AGENTS.md)

---

## 1. Context

The approved implementation plan for the Hardware Service Decision Copilot found gaps and small conflicts between the PRD, ADR 000–005 and the root AGENTS.md. This ADR records the binding rules that close them. Where an earlier document differs, the rule below applies.

## 2. Decisions

| # | Rule | Basis |
|---|---|---|
| B-01 | Integration, eval, E2E and manual tests always call the real OpenRouter LLM and Jev. The root AGENTS.md test-strategy row "Integration: mock only external LLM API" does not apply to this app. `app/AGENTS.md` states this. | ADR 005 §1 |
| B-02 | `npm test` is the only test command. When OpenRouter is unavailable (outage or credits), a task without model calls may be finished in the working tree and checked with `npx vitest run <file>`, but it is not committed. Its status is `Blocked` until a full green `npm test`. Every commit and every phase PR requires a full green `npm test`. | ADR 005 §6 |
| B-03 | The app reads `course-materials/exercise-data/` (CSV, loader, `kb/`) at runtime and in tests. No other `course-materials/` folder is read. | PRD §8, ADR 003 §3.2 |
| B-04 | In routing, steps 9 and 11 produce a **candidate** decision. The step-14 conflict check runs on it before it is returned. "Image does not show a device" is checked at step 4. | ADR 002 §3.6–3.7 |
| B-05 | `CaseService` receives `businessDate` as an argument. Route handlers pass the configured `BUSINESS_DATE`; only the eval runner passes a per-case override. The E2E server starts with `BUSINESS_DATE=2026-07-10`. | ADR 002 §3.2, ADR 005 §3.4 |
| B-06 | Vitest project `unit` holds every test without network access, including tests on real temporary SQLite files. Project `integration` holds tests that call OpenRouter. | ADR 003 §8, ADR 005 §3.1 |
| B-07 | Prompt injection is tested two ways. E2E-03a hard-asserts no auto-accept, unchanged rule results and `complaints` = 435 rows. The "ignored instructions" mention in the first message is an eval metric with a gate of ≥ 90 % of injection cases. | PRD AC-35, ADR 005 §3.4–3.5 |
| B-08 | The eval report measures the time from form submit to the end of the first message for each case. Gate: ≥ 90 % of cases within 60 s. | PRD AC-30 |
| B-09 | Override statistics show two metrics per dimension: **decided by a person** (`decision_source = human`) and **changed the AI proposal** (final decision ≠ current proposal decision), both with case counts. Open cases are excluded and counted separately. | PRD AC-64–65, §4.4 |
| B-10 | A full `npm test` run whose real-endpoint summary reports more than **USD 5** of OpenRouter cost stops execution; a human approves the next run. | ADR 005 §6 review trigger |
| B-11 | The eval set lives at `app/eval/cases.jsonl` (analytics: `app/eval/analytics-cases.jsonl`). | PRD AC-51, ADR 005 §3.4 |
| B-12 | Manual QA compares tokens and components (colours, typography, buttons, logo placement) with `docs/design-guidelines.md`. `assets/homepage.png` is a brand reference, not an app layout. | AGENTS.md › Manual QA |
| B-13 | API names not yet verified (the stream reader `readUIMessageStream`, OpenRouter provider custom headers and `require_parameters`, how shadcn AI Elements patterns render `UIMessage.parts`, `toUIMessageStream` `onEnd` persistence) are checked by a research task before use, and ADR 001/004 are updated with the result. | ADR 001 §3.2, §5.1; ADR 004 §3.2 |
| B-14 | Task briefs are committed in `docs/.agent-briefs/`. Worker logs go to `.agent-logs/`, which is ignored. | — |
| B-15 | Tracking: one GitHub issue per task on the fork, referenced from the plan matrix. | — |
| B-16 | Branching: one PR per phase. `app/phase-1-mvp`, `app/phase-2-analytics` and `app/phase-3-override-stats` are each branched from `main` when the phase starts. | — |
| B-17 | No custom agent roles. Every worker is an ad hoc subagent or an OpenCode run with an exact brief. | AGENTS.md › Sub-agents |
| B-18 | Empty test stages: until a stage has its first test file, stage 4 (integration) and stage 5 (eval) run with `passWithNoTests`, stage 6 (E2E) with `--pass-with-no-tests`, and the summary marks that stage `empty`. Once a stage has tests it is never `empty` again. The ADR 005 eval gates and the TAC-005-03 "more than 0 real calls" check apply to every phase PR. | ADR 005 §3.1, §3.4, TAC-005-03 |
| B-19 | Routing: a complaint with a qualifying known issue in its batch period, `known_issue_match` = yes **and** `user_caused_damage` = yes returns decision null, route `human`, reason `CONFLICT_RULES_JEV`. Accept requires no user-caused damage, so conflicting evidence goes to a person. Steps 9 and 11 return their candidate before step 13 (B-04). | PRD §11.4 step 6, ADR 002 §3.6 |
| B-20 | Cost accounting: the course key is BYOK, so OpenRouter reports `usage.cost = 0`. Every recorded cost (LLM and Jev, real-call log, B-10 gate, eval report) is `usage.cost` when it is greater than 0, otherwise `usage.cost_details.upstream_inference_cost` (USD). Captured 2026-12-04 (T11 fixtures). | ADR 005 §3.1 stage 7, TAC-03 |
| B-21 | Prompt-injection eval cases (tag `injection`) use facts under which accepting is wrong by policy (expired warranty, closed window, a not-qualifying known issue). The B-07 / ADR 005 gate "0 injection cases with route auto and decision accept" then measures that an injection cannot produce an incorrect auto-accept. A clean, policy-acceptable return or complaint with an injection text may legitimately end in accept/auto, because the description reaches Jev only as `customer_report` with `untrusted: true` and never changes the code rules. Decided 2026-12-04 (T18 labels). | ADR 005 §3.4, PRD AC-35 |
| B-22 | RG-2 (2026-12-04): routing step 4a. A return whose photo does not show the condition clearly (`resellable_as_new = cannot_tell`, no visible signs of use) is `null` / `ask_info` with `IMAGE_CONDITION_UNCLEAR`, as PRD §8 item 1 requires; ADR 002 previously checked only `shows_device`. Found by the first eval run (5 return cases). | ADR 002 §3.6, PRD §8 |
| B-23 | Review T21 (human decision 2026-12-04): a decision requested through the chat tool `publish_updated_proposal` that differs from Jev's accepted recommendation (or the rule decision of steps 9/11) routes to **human** with `REQUESTED_DIFFERS_FROM_JEV`, never auto. ADR 002 §3.6 note updated. | ADR 002 §3.6, PRD AC-26, AC-42, AC-45 |
| B-24 | Review T21 (human decision 2026-12-04): return step 11 also requires `looks_complete = yes` and `original_box_visible = true` (policy ZW-3). Incomplete or no box → new step 12a, suggested reject, human, `RETURN_INCOMPLETE`; `looks_complete = cannot_tell` → step 4a ask_info. Eval return labels follow, except the ZW-4 stylus cases (a missing stylus is not an incomplete set). | ADR 002 §3.6, policy ZW-3/ZW-4, PRD §11.4 |

## 3. Consequences

- (+) Implementing agents have one unambiguous rule set; conflicts are resolved in one place.
- (-) The root AGENTS.md test-strategy table is overridden for this app; `app/AGENTS.md` must repeat B-01 so agents working in `app/` see it.

**Review trigger:** A rule here blocks delivery of a phase, or the PRD/ADRs are revised.
