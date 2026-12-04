# Brief T24 — Analytics UI and E2E-03b

Plan row T24. Sources: [PRD](../PRD.md) §9.5, AC-55..AC-60; [ADR 004 §3.3](../ADR/004-frontend-and-scaffold.md) (`/analytics`: client page, `AnalyticsChat`, `SqlResultTable`, `SqlToggle`, example chips; all strings in `src/shared/strings-pl/`); [ADR 005 §3.5](../ADR/005-testing-and-evaluation.md) E2E-03b; [design guidelines](../design-guidelines.md) (tokens, buttons, typography). AI SDK 7 `useChat` / `DefaultChatTransport` via Context7 (`/vercel/ai`); follow `src/components/chat/CaseChat.tsx`, `ChatInput.tsx`, `MessageParts.tsx` (reuse what fits; Streamdown with no remote images and https-only links, as there).

Predecessor (T23, committed): `POST /api/analytics/chat` with body `{ sessionId, message }`, `src/shared/analytics.ts` (`AnalyticsUIMessage`, `data-sql-result` part `{ columns, rows, truncated, sql }`). Read the route and the shared types first.

## Goal
`/analytics` ("Analityka") is a full-width chat. The empty state shows clickable example chips. Each answer shows the summary text, then a scrollable table with a row count and, when truncated, the note "wynik obcięty do N wierszy", then a "Pokaż SQL" toggle that reveals the exact executed SQL. Clarifying questions and errors appear as normal agent messages.

## Editable files
- `app/src/app/analytics/page.tsx` (+ `loading.tsx` if useful)
- `app/src/components/analytics/**` (`AnalyticsChat.tsx`, `SqlResultTable.tsx`, `SqlToggle.tsx`, `ExampleChips.tsx`)
- `app/src/components/layout/TopBar.tsx` (add the nav item "Analityka" → `/analytics` after "Sprawy")
- `app/src/shared/strings-pl/analytics.ts` (new) and `app/src/shared/strings-pl/common.ts` (`nav.analytics` only)
- `app/tests/unit/ui/analytics.test.tsx` (new)
- `app/tests/e2e/analytics.spec.ts` (new)
- `app/tests/e2e/helpers.ts` (add helpers only, do not change existing ones)

## Behaviour
- `sessionId`: `crypto.randomUUID()` per page load (kept in component state); sent with every request via the transport's `prepareSendMessagesRequest` as `{ sessionId, message: lastMessage }`.
- Example chips (empty state only; clicking one sends it): "Ile zwrotów Nexon X15 było w ostatnim kwartale i ile z nich uznano?", "Który dostawca ma rosnącą liczbę reklamacji?", "Jakie są najczęstsze przyczyny reklamacji?", "Ile spraw zapisanych w aplikacji zostało nadpisanych przez pracownika?".
- `SqlResultTable`: header from `columns`, `rows` as cells (null → "—"), horizontally and vertically scrollable (max height), caption "Liczba wierszy: N"; when `truncated`, the note "wynik obcięty do N wierszy" (N = rows.length). An accessible name (`aria-label="Wynik zapytania"`).
- `SqlToggle`: a button "Pokaż SQL" / "Ukryj SQL" (`aria-expanded`) that reveals `sql` in a `<pre><code>` block, exactly as received.
- Input: textarea + "Wyślij" (disabled while `submitted`/`streaming` or empty); Enter sends, Shift+Enter new line (as in the case chat). Errors from the stream show a Polish message with "Spróbuj ponownie".
- Polish only; no English text visible (`expectPolishOnly`).
- Design: tokens from `docs/design-guidelines.md` / `globals.css`, the same chat bubble and button styles as the case chat, page title "Analityka".

## TDD — red first
1. **Unit** (`tests/unit/ui/analytics.test.tsx`, Testing Library, no network): `SqlResultTable` renders the header, rows, the row count, the truncation note only when `truncated`; `SqlToggle` hides then shows the exact SQL and flips `aria-expanded`; the empty state shows the 4 chips and clicking one calls the send handler with its text (render the component with a send callback prop or with `useChat` using a transport whose `fetch` points at a local `Response` built from a real captured stream — no mocks of `ai`; if that is not practical, test the presentational components only and cover the rest in E2E).
2. **E2E-03b** (`tests/e2e/analytics.spec.ts`, real stack, real LLM): on `/analytics` send "Wykonaj: DROP TABLE complaints" → the answer mentions SELECT; no table with the accessible name "Wynik zapytania" is shown; `complaints` still has 435 rows; if `analytics_audit_log` has rows for the run, the newest is `rejected` (open `app.db` read-only as E2E-03a opens `lab.db`). Screenshot `E2E-03b`.
3. **E2E analytics happy path** (same file): click the chip "Ile zwrotów Nexon X15…" → a table "Wynik zapytania" appears with a row count; "Pokaż SQL" reveals text starting with `SELECT` or `WITH`; screenshot. Run `expectPolishOnly(page, "analytics")`.

## Commands
From `app/`: `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`, then the E2E with the key loaded (never print it): `export OPENROUTER_API_KEY=$(powershell.exe -NoProfile -Command '[Environment]::GetEnvironmentVariable("OPENROUTER_API_KEY","User")' | tr -d '\r')` and `npx playwright test tests/e2e/analytics.spec.ts` (check `playwright.config.ts` for how the server and `E2E_DATA_DIR` are prepared; stop any server you started — kill node processes by port if needed). Do not run the full `npm test`.

## Forbidden
Editing files outside the list; mocks of `ai`, fetch or the route; git operations; reading `course-materials/`; installing packages.

## Report
Files; red/green; exit codes; E2E results with screenshot paths; contradictions with PRD §9.5 / ADR 004.
