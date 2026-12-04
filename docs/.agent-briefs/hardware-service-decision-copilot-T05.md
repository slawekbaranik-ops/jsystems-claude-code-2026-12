# Brief T05 — Dates + rules R1–R6

Plan row T05. Sources: [ADR 002 §3.2](../ADR/002-decision-engine.md), [PRD AC-16..23](../PRD.md), TAC-05, TAC-002-02, [ADR 006](../ADR/006-plan-clarifications.md).

## Goal
`evaluateRules(facts: Facts): RuleResult[]` (exactly 6 results, R1..R6 in order) passes all boundary tests. Pure TypeScript; no imports from `next`, `ai`, `@openrouter/*`, `node:sqlite`; never reads the clock.

## Editable files
`app/src/server/domain/dates.ts`, `app/src/server/domain/rules.ts`, `app/tests/unit/domain/rules.test.ts`, `app/tests/unit/domain/dates.test.ts`.

## Contracts (frozen; import from `@/shared/...`, do not edit shared)
`Facts`, `RuleResult`, `KnownIssueEntry`, enums — see `app/src/shared/rules.ts`, `known-issues.ts`, `enums.ts`. If a shared type lacks something you need, stop and report; do not edit `src/shared`.

## dates.ts
`daysBetween(fromIso, toIso)` whole calendar days, UTC date-only (`Date.UTC`). `addMonthsClamped(iso, n)` keeps the day, clamps to month end (2024-02-29 + 24 → 2026-02-28; 2024-01-31 + 1 → 2024-02-29). `isWithinBatch(purchase, batchFrom|null, batchTo|null)` inclusive; both null → null. `compareIso`. Inputs are ISO strings; throw `Error` on an invalid ISO date (programming error).

## rules.ts — status logic (ADR 002 §3.2)
- R1: `pass` if an order is present; `not_verified` if none. values `{orderId}`. summaryPl e.g. "Zamówienie nr 4 znalezione" / "Brak numeru zamówienia – nie zweryfikowano".
- R2: `pass` if status `completed`; `fail` for cancelled/pending; `not_verified` without an order. values `{status}`.
- R3: always `pass`. values `{days, purchaseDate, businessDate}`. summaryPl "Dni od zakupu: 14".
- R4: returns only: `pass` if days ≤ 14, `fail` if ≥ 15; complaint → `not_applicable`. values `{days, limit: 14}`. summaryPl "Dni od zakupu: 15 (limit 14)" (AC-36 format).
- R5: complaints only: `pass` if businessDate ≤ addMonthsClamped(purchase, 24); else `fail`. values `{purchaseDate, warrantyEnd, daysPastEnd}` (`daysPastEnd` 0 when active). summaryPl e.g. "Gwarancja do 2026-06-30 – po terminie o 1 dzień" (correct Polish: "1 dzień", otherwise "N dni"). Return → `not_applicable`.
- R6: `not_applicable` when there is no card or no known-issue entry (values `{hasCard, issueId: null, …}`); otherwise `pass` with `{issueId, kind, text, qualifies: kind === 'qualifying', batchLimited: batchFrom !== null || batchTo !== null, inBatchPeriod: boolean | null, hasCard: true}`. summaryPl names the issue and, when batch-limited, says "partia ustalona na podstawie daty zakupu".
- `facts.purchaseDate` is already the order date when an order exists (CaseService does that, AC-19).

## TDD — red first, then green
All tests pass an explicit businessDate; never system time.
- business 2026-07-01: purchase 2026-06-17 → R3 14, R4 pass; 2026-06-16 → 15, R4 fail; purchase = business date → 0 days.
- complaint: 2024-07-01 → R5 pass, warrantyEnd 2026-07-01; 2024-06-30 → fail, warrantyEnd 2026-06-30, daysPastEnd 1.
- leap: 2024-02-29 + 24 months = 2026-02-28.
- business 2026-08-01 with the same purchase → days change (AC-22).
- batch: Nexon X15 entry (batchFrom 2025-10-01, batchTo null): 2025-09-30 → inBatchPeriod false; 2025-10-01 → true. SonicWave (batchFrom null, batchTo 2024-10-31): 2024-10-31 true, 2024-11-01 false. Non-batch entry → inBatchPeriod null, batchLimited false.
- order statuses: completed pass; cancelled fail; pending fail; no order → R1 and R2 not_verified.
- returns → R5 not_applicable; complaints → R4 not_applicable. No card → R6 not_applicable.
Run `npx vitest run tests/unit/domain` → red (module missing), then green.

## Verification
From `app/`: `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`; search `new Date()` in `src/server/domain` → no matches. Report exit codes.

## Concurrent tasks (G1)
T06 (known-issues config + policies), T07 (routing/thresholds), T08 (db), T09 (images), R1 (research). Files are disjoint; do not touch theirs.

## Forbidden
git add/commit/stash/branch switch; editing other files; reading course-materials outside exercise-data.

## Report
Files, red output excerpt, green counts, command exit codes, contradictions.
