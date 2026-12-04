# Brief T10 — Knowledge base (cards, FTS5 search, known-issues startup check)

Plan row T10. Sources: [ADR 003 §3.7, §4 KbHit, §5 Kb.search](../ADR/003-data-and-analytics.md), [ADR 002 §3.3 (startup check)](../ADR/002-decision-engine.md), TAC-003-06, ADR 001 §3.5 (`search_product_cards` tool contract). SQLite FTS5 trigram docs: https://www.sqlite.org/fts5.html#the_trigram_tokenizer (option `remove_diacritics 1` requires SQLite ≥ 3.45 — check `select sqlite_version()` in node:sqlite).

## Editable files
`app/src/server/kb/**`, `app/tests/unit/kb/search.test.ts`, `app/tests/unit/kb/known-issues.test.ts`.

## Inputs already done
- `app/config/known-issues.json` (T06), schema `knownIssuesConfigSchema` in `app/src/shared/known-issues.ts`.
- DB layer (T08): `app/src/server/db/` — use its reference reader / `ReferenceQueries.product()` to check product IDs; tests seed a temp DATA_DIR the same way T08 tests do (look at `app/tests/unit/db/` for the helper).
- Cards: `../course-materials/exercise-data/kb/*.md` (config `KB_DIR`). Read 2–3 cards to learn their heading structure.

## Modules
- `cards.ts`: `loadCards(kbDir)` → `Card[] { file, productName, productId | null, sections: { title, text }[], fullText }`. Product ID: match the card's product name to `products.name` (pass a lookup function; do not hard-code). Section split by markdown headings; at least "Specyfikacja", "Gwarancja i zwroty", "Znane problemy" (use the actual heading titles found). `getKnownIssuesSection(card)` returns the "Znane problemy" text.
- `search.ts`: `createKbIndex(cards)` builds a private in-memory `DatabaseSync(':memory:')` FTS5 table, tokenizer `trigram remove_diacritics 1`, one row per card section with columns `product_id`, `product_name`, `section`, `file`, `text`. `search(query, productId?)` → `KbHit[]` (≤ 3) `{ productId, productName, section, snippet, file }` ranked by bm25; query < 3 chars after trim → throws/returns a typed error with message "zapytanie zbyt krótkie" (the tool layer surfaces it); escape the query safely for FTS5 (quote it as a phrase or tokens; no FTS syntax injection). Polish diacritics in the query must match cards written without diacritics (`remove_diacritics` applies to the query too — verify).
- `known-issues.ts`: `loadKnownIssues(file)` (zod-validated), `knownIssueForProduct(cfg, productId)`, and `checkKnownIssues({ cfg, kbDir, productExists: (id) => boolean })` → throws `KnownIssuesConfigError` listing every `productId` missing from lab.db and every missing `cardFile`. `getKb()` singleton (cards + index + config) cached on `globalThis` for the server.
- `import 'server-only'` in modules used by the server; tests alias it already.

## TDD — red first (project `unit`)
`known-issues.test.ts`:
- every `textPl` in the real config is a substring of its card's "Znane problemy" section (same card loader).
- every `productId` exists in the seeded lab.db and its name matches the card's product.
- `checkKnownIssues` fails on a config with an unknown productId (e.g. 9999) and on a missing `cardFile` (temp config objects in the test).
`search.test.ts` (real cards):
- "bateria" → top hit includes the Nexon X15 card; "baterią" (inflected, diacritic) → also finds battery-related cards; "wyłącza się" → Nexon X15; "migotanie" → Aurix ProBook 14 (OLED flicker). Adjust the expected card only if the card text proves otherwise, and report.
- 2-character query "ab" → "zapytanie zbyt krótkie".
- `productId` filter restricts hits to that product.
- a query with FTS syntax characters (`"bateria" OR *`) does not throw.

## Verification
From `app/`: `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`. Report exit codes and the top-3 hits for the 4 queries.

## Concurrent tasks
R1 may still be running (read-only). Nothing else edits your files.

## Escalation
Haiku first; if blocked, report and the orchestrator escalates to Sonnet.

## Forbidden
git add/commit/stash/branch switch; editing other files (including `app/config/known-issues.json` — report problems instead).

## Report
Files, red excerpt, green counts, query results, exit codes, contradictions.
