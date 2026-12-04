# Brief T07 — Thresholds + routing

Plan row T07. Sources: [ADR 002 §3.5–3.6, §8](../ADR/002-decision-engine.md), [ADR 006 B-04](../ADR/006-plan-clarifications.md), PRD AC-26..28, AC-42, TAC-002-01/04.

## Goal
`evaluateThresholds(raw, cfg, ctx)` and `route(input)` implement ADR 002 §3.5–3.6 exactly. Pure TS in `src/server/domain` (no `next`, `ai`, `@openrouter/*`, `node:sqlite`; no clock).

## Editable files
`app/src/server/domain/thresholds.ts`, `app/src/server/domain/routing.ts`, `app/config/decision-thresholds.json`, `app/tests/unit/domain/routing.test.ts`, `app/tests/unit/domain/thresholds.test.ts`.
Contracts are frozen in `app/src/shared/` (`jev.ts`, `proposal.ts`, `rules.ts`, `image-findings.ts`, `enums.ts`). If something is missing, stop and report.

## Thresholds
- `config/decision-thresholds.json`: `{ "version": 1, "tunedOn": null, "noul": { "known_issue_match": {"yesMin":0.70,"noMax":0.30}, "user_caused_damage": {"yesMin":0.70,"noMax":0.30} }, "choice": { "recommended_decision": {"minTop":0.67}, "next_step": {"minTop":0.67} } }` — must parse with `thresholdsConfigSchema`.
- `evaluateThresholds(raw: RawJudgment[], cfg: ThresholdsConfig, ctx: { caseType, r6Applicable: boolean }): EvaluatedJudgment[]`
- noul: `yes` if pYes ≥ yesMin (inclusive), `no` if pYes ≤ noMax (inclusive), else `uncertain`. probability = pYes; displayPercent = pYes for yes/uncertain, 1 − pYes for no.
- choice: the top label (highest probability) is the value if its probability ≥ minTop (inclusive), else `uncertain`; probability = top probability. Keep `probabilities` unchanged (raw, unrounded).
- refusal non-null → value `refused`, passed false.
- `passed` = value not `uncertain`/`refused`.
- `used` (ADR 002 §3.5): `known_issue_match` only for a complaint with R6 pass (`r6Applicable`); the others always.
- Export `loadThresholds(json: unknown): ThresholdsConfig` (validates with the shared schema). Reading the file happens elsewhere.

## route(input): RoutingResult
Input: `{ caseType, rules: RuleResult[], findings: ImageFindings, jev: { status: 'ok', judgments: EvaluatedJudgment[] } | { status: 'unavailable' }, requestedDecision?: Decision }`.
Implement the 16 steps of ADR 002 §3.6 in order, first match wins, with these binding clarifications:
- **B-04:** steps 9 and 11 produce a *candidate* decision. Step 14 (Jev `recommended_decision` accepted top label ≠ candidate) is checked on the candidate before returning: disagreement → candidate as suggestion, route human, `CONFLICT_RULES_JEV`; agreement → candidate, route auto, its own reason code.
- Step 4: `findings.findings.shows_device === false`.
- Steps 1/2 "suggested reject" → decision `reject`, route `human`, hardRule false. Step 3 → `reject` auto, hardRule true. Steps 7, 8 → hardRule true.
- Step 6 LOW_CONFIDENCE: decision = Jev `recommended_decision` top label (even below threshold; null if refused), route human, one code `LOW_CONFIDENCE:<key>` per failing used question in `JEV_QUESTION_KEYS` order.
- Step 7 "no qualifying known issue matched" = NOT (R6 pass && qualifies && known_issue_match = yes).
- Step 10: decision null, human.
- Step 12: suggestion `partial_refund` if signs_of_use = true and resellable_as_new ≠ no, else `reject`; route human.
- Step 13: `next_step` value `ask_customer` → null, ask_info, `NEED_INFO`.
- `requestedDecision` replaces Jev's recommended decision **only in steps 14–16** (AC-42); steps 1–13 ignore it. A requested `partial_refund` → human `PARTIAL_REFUND_HUMAN_ONLY`. Step 16: route auto only if `next_step` = `decide_automatically`, else human.

## TDD — red first
- One test per reason code (TAC-002-01).
- B-04 candidate→conflict: qualifying in-batch match + Jev recommends reject → human CONFLICT_RULES_JEV; + Jev accept → accept auto KNOWN_ISSUE_QUALIFIES. Same for return step 11.
- Hard rule vs Jev 0.99: complaint R5 fail + Jev accept 0.99 → reject auto WARRANTY_EXPIRED.
- Inclusive boundaries: pYes 0.70 → yes; 0.30 → no; minTop 0.67 exactly → accepted.
- `requestedDecision` accept on R5 fail → reject auto unchanged; requested partial_refund on the step-16 path → human PARTIAL_REFUND_HUMAN_ONLY; requested accept on the step-16 path with next_step decide_automatically → accept auto.
- Two threshold configs (TAC-002-04): the same raw pYes 0.75 → yes with yesMin 0.70, uncertain with yesMin 0.80 → the route changes.
- known_issue_match is not used for returns or complaints without R6 pass (its uncertainty does not cause LOW_CONFIDENCE).
- Cancelled order with a perfect Jev → human ORDER_NOT_COMPLETED.
- The JSON config file parses with `loadThresholds`.

## Verification
From `app/`: `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`; no `new Date()` in domain. Report exit codes.

## Concurrent tasks (G1)
T05, T06, T08, T09, R1 — disjoint files.

## Escalation
After two rejected orchestrator reviews the task moves to Opus.

## Forbidden
git add/commit/stash/branch switch; editing other files.

## Report
Files, red excerpt, green counts, exit codes, contradictions found in ADR 002.
