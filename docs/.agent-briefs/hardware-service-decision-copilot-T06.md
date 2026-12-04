# Brief T06 — Known-issues config + policy documents

Plan row T06 (Opus: business rules, costly to get wrong). Sources: [ADR 002 §3.3, §3.6](../ADR/002-decision-engine.md), [PRD §8 Business constraints, §11.4, §11.5, §12](../PRD.md), the 12 cards in `course-materials/exercise-data/kb/*.md` (read all of them), `course-materials/exercise-data/README.md`.

## Goal
1. `app/config/known-issues.json` matches ADR 002 §3.3 and parses with `knownIssuesConfigSchema` from `app/src/shared/known-issues.ts`.
2. `docs/policies/returns-policy.md` and `docs/policies/complaints-policy.md`: one page each, in Polish, every rule with an identifier (`ZW-n` returns, `RK-n` complaints) that the decision agent cites.

## Editable files
`app/config/known-issues.json`, `docs/policies/returns-policy.md`, `docs/policies/complaints-policy.md`.

## known-issues.json
Format `{ "version": 1, "entries": [ … ] }`; entry fields `productId, cardFile, issueId, kind, textPl, batchFrom, batchTo, remedyPl, policyRef`.
Required content (ADR 002 §3.3 table) — verify each against the card:
| productId | cardFile | kind | batch |
|---|---|---|---|
| 1 | nexon-x15.md | qualifying | batchFrom 2025-10-01, batchTo null |
| 12 | nexon-x15-creator.md | note | — |
| 9 | sonicwave-anc-700.md | qualifying | batchFrom null, batchTo 2024-10-31 |
| 3 | aurix-probook-14.md | not_qualifying | — |
| 8 | aurix-view-27q.md | not_qualifying | — |
| 5 | pixelon-p9-pro.md | not_qualifying | — |
| 10 | velar-watch-2.md | not_qualifying | — |
| 7 | nexon-tab-s8.md | note | — |
| 2 | nexon-x13-air.md | note | — |
Products 4, 6, 11 have cards but no entry. Verify every productId against `course-materials/exercise-data/csv/products.csv` (id ↔ name) and every card file name.
- **`textPl` must be an exact substring of the card's "Znane problemy" section** (copy verbatim, keep the card's spelling without diacritics; pick the sentence(s) that state the issue). A unit test in T10 checks this.
- Batch dates: derive from the card wording ("partie 2025-Q4 i 2026" → from 2025-10-01 open-ended; "do 2024-10" → to 2024-10-31). If a card says something different from the table above, follow the card and report the discrepancy.
- `remedyPl`: short Polish remedy from the card (e.g. naprawa lub wymiana w ramach gwarancji; płatna naprawa; aktualizacja sterownika).
- `policyRef`: the `RK-n` (or `ZW-n` for the Tab S8 completeness note) rule in your policy that covers it.
- `issueId`: kebab-case, stable, e.g. `nexon-x15-battery`.

## Policies (Polish, one page each, markdown)
Encode PRD §8 Business and §11.4 exactly; do not invent rules beyond them; never use historical `complaints.decision` data (AC-68).
- **returns-policy.md** (`ZW-n`): 14 days from the purchase (order) date without giving a reason, counted in calendar days from the order date because there is no delivery date (PRD §12); device without signs of use, complete, in original box; a stylus sold separately (Tab S8) does not make the set incomplete; return after 14 days is always decided by a person (suggest rejection; if a defect is described, suggest filing a complaint); cancelled/pending order → person decides; partial refund only decided by a person; transport damage / wrong item delivered are not user fault; the AI only proposes.
- **complaints-policy.md** (`RK-n`): 24-month warranty from the purchase date for all customers (consumers; no B2B); expired warranty → reject; mechanical damage caused by the user is not covered; a known issue qualifies for repair/replacement **only when the product card says it qualifies**; non-qualifying known issues (firmware fix, within norm, mechanical damage, use outside specification) → rejection under warranty, a paid repair may be mentioned where the card says so; batch-limited issues apply only when the purchase date is in the batch period and the batch is inferred from the purchase date; products without a card have no known issues on file; cancelled/pending order → person; partial refund only by a person; transport damage is not user damage; the AI only proposes, a person confirms.
- Each rule: `**RK-3** — <rule text>` style, numbered consecutively. Keep each document to about one page (≈ 300–450 words). Add a short header line "Obowiązuje od: 2026-07-01 (data robocza PoC)".
- Also add, at the end of each policy, a section `## Skrót dla modelu decyzyjnego` with 4–6 short Polish lines; the Jev client (T12) will send these lines as `policy_summary` (ADR 002 §4.1). No dates or numbers other than "14 dni" and "24 miesiące".

## Verification
- `node -e` parse `app/config/known-issues.json` with the zod schema (e.g. `npx tsx -e` or a short vitest snippet run ad hoc, not committed) and confirm 9 entries.
- For each entry, show that `textPl` is found verbatim in the card's "Znane problemy" section (print the check).
- Word count of each policy.

## Gate
**RG-1:** the human approves the policy text before T11. Write the text to be reviewable: plain, short, numbered.

## Concurrent tasks (G1)
T05, T07, T08, T09, R1 — disjoint files.

## Forbidden
git add/commit/stash/branch switch; editing other files; reading course-materials folders other than `exercise-data/`.

## Report
The full text of both policies (they are short), the JSON, the substring check output, and any card-vs-ADR discrepancies.
