# Brief T16 — UI shell + case form

Plan row T16. Sources: [ADR 004 §3.2–3.5, §9](../ADR/004-frontend-and-scaffold.md), [ADR 001 §5.1, §9](../ADR/001-llm-and-chat.md), [PRD §4.6–4.7, §4.12, §9.1–9.2, AC-01..11, AC-66](../PRD.md), [design-guidelines.md](../design-guidelines.md), `assets/design-tokens.json`, `assets/logo.svg`, `assets/favicon.png`, TAC-004-04/05.

## Goal
Branded layout (logo, navigation, "Data robocza: …") and the `/` case form with validation, order lookup with prefill or item picker, mismatch warnings, processing steps from the stream, error banner with retry, and navigation to `/cases/{id}` on `data-case`.

## Editable files
`app/src/app/layout.tsx`, `app/src/app/page.tsx`, `app/src/app/globals.css`, `app/src/components/case/form/**`, `app/src/components/layout/**`, `app/public/**`, `app/src/server/meta.ts` (new, orchestrator addition), `app/tests/unit/ui/form.test.tsx`.

## Contracts (frozen; import, never edit)
`@/shared/form` (`makeCaseFormSchema`, `validatePhoto`, `CASE_LIMITS`, messages), `@/shared/order` (`OrderLookupView`, `computeMismatches`), `@/shared/enums` (labels), `@/shared/api` (`MetaResponse`, `ApiError`), `@/shared/ui-messages` (data part types), `@/shared/strings-pl` (all visible strings — use them; add nothing in English to the UI).

## Server helper `src/server/meta.ts`
`import 'server-only'`; `getMeta(): MetaResponse` from `getConfig().businessDate`, `EQUIPMENT_CATEGORIES`/`REASON_CATEGORIES` with Polish labels (AC-02/03 — exact 7 and 9 values), `CASE_LIMITS`. T14 will expose it as `GET /api/meta`; the `/` page (server component) calls it directly and passes it to the client form as props.

## Layout and brand (ADR 004 §3.5, design guidelines, B-12)
- `globals.css`: map design tokens to CSS variables and Tailwind 4 `@theme`, and to shadcn semantic variables (`--primary: #800000`, `--primary-foreground: #fff`, `--destructive` = brand.error, add `--warning` `#F57F17`, `--success` `#2E7D32`, `--info` `#006EE9`). Radii: inputs 8px, cards 16px, buttons pill 50px. Body 16px Poppins via `next/font/google` (weights 400, 500, 700, 800) with Arial fallback.
- `components/layout/TopBar.tsx`: logo (`/logo.svg`, copy `assets/logo.svg` into `app/public/logo.svg`; keep its ratio, ≥140 px wide) at left; nav links "Nowa sprawa" (`/`), "Sprawy" (`/cases`) — Phase 2/3 links are added later by T24/T25; active link in `#800000`, 700 weight; right side "Data robocza: 2026-07-01" from config. Favicon: copy `assets/favicon.png` → `app/src/app/icon.png` is not in your list — use `app/public/favicon.png` and `metadata.icons` in `layout.tsx`.
- `layout.tsx`: `<html lang="pl">`, metadata title "Hardware Service Decision Copilot", wrap children in `TooltipProvider` (shadcn) and add `<Toaster />` (sonner). Container max width 1280px for app screens.
- Primary button: `#800000` bg, white, pill, 700 (TAC-004-05).

## Form (`components/case/form/`, PRD §9.2 field order)
`CaseForm` (client) with `OrderLookup`, `OrderItemPicker`, `PhotoDropzone`, `ProcessingSteps`, `FieldWarning`.
- Fields in order: Typ sprawy (segmented control Zwrot/Reklamacja), Numer zamówienia (+ order summary: status label, order date, product count, earlier returns/complaints), Produkt z zamówienia (only for multi-item orders), Kategoria sprzętu, Nazwa / model, Data zakupu (`<input type="date" max={businessDate}>`), Kategoria przyczyny, Opis (textarea, counter "n/2000", label shows "wymagane" for Reklamacja), Zdjęcie (file picker + drag-and-drop + preview thumbnail; hint by case type from strings).
- Order lookup: digits only, debounced 400 ms after typing stops, `GET /api/orders/{id}` (route arrives in T14; until then the fetch 404s — fine). 404 → `ORDER_NOT_FOUND_MESSAGE` under the field, submission blocked (AC-10). Single item → prefill category, model, purchase date (AC-09). Multi-item → picker required (`PICK_ORDER_ITEM_MESSAGE`), prefill after pick. Empty order number → warning "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień" (PRD §4.6) shown under the field (non-blocking).
- Mismatch warnings (AC-11): `computeMismatches` live; yellow notice (warning colour) next to each differing field with the order's value; never blocks.
- Validation on submit with `makeCaseFormSchema(businessDate)` + `validatePhoto`; errors under each field with `aria-describedby`; focus moves to the first invalid field; **no request is sent when invalid**.
- Submit "Przeanalizuj sprawę": `POST /api/cases` multipart (`form` = JSON of the values incl. `orderItemProductId`, `photo` = File). While processing the form is disabled and `ProcessingSteps` shows "Analiza zdjęcia → Reguły → Model decyzyjny → Uzasadnienie" with the current step highlighted (`data-status` steps `image`, `rules`, `jev`, `saving` map to the first three; "Uzasadnienie" is highlighted after `data-case` until navigation).
- Reading the stream (ADR 001 §9): `parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema })` and iterate the chunks directly (transient `data-status` parts never reach `readUIMessageStream`). On `data-case` → `router.push('/cases/' + caseId)`. On an `error` chunk or `data-status` with `state: 'error'`, or a non-2xx JSON `ApiError` response (e.g. 400 field map, 413, 415, 502): show the error banner above the button with the Polish message (502 → "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.") and "Spróbuj ponownie"; **all values and the File stay** (US-8). Server field errors (`error.fields`) show under fields.
- Put the stream-reading logic in a small pure-ish module `components/case/form/submit-case.ts` so it is testable.

## Tests (TDD, `tests/unit/ui/form.test.tsx`, `// @vitest-environment jsdom`, project `unit`)
Component tests on data objects; no network mocks of model endpoints (B-01). Stub `fetch` is NOT allowed by the no-fakes guard (`globalThis.fetch =`, `vi.stubGlobal('fetch'`, `vi.spyOn(globalThis,'fetch'`). Design for testability instead: `CaseForm` accepts optional props `lookupOrder?: (id) => Promise<OrderLookupView | null>` and `submitCase?: (fd: FormData, onStep) => Promise<…>` defaulting to the real implementations; tests pass plain functions and assert `submitCase` is never called on invalid input. Red first:
- complaint with empty / whitespace description → "Opis jest wymagany dla reklamacji"; future purchase date → AC-05 message; no photo → "Dodaj zdjęcie urządzenia"; `.txt` file → "Dozwolone formaty: JPG, PNG, WebP"; 11 MB file (a `File` with an 11 MB `Uint8Array`) → "Plik przekracza limit 10 MB". In each case `submitCase` is not called.
- case type options exactly "Zwrot", "Reklamacja"; 7 categories; 9 reasons with Polish labels.
- single-item lookup → fields prefilled; multi-item → picker shown and submit blocked with `PICK_ORDER_ITEM_MESSAGE` until picked; not-found → AC-10 message, blocked.
- mismatch: change the model after prefill → warning with the order value, submit still allowed (submitCase called).
- error from submitCase → banner with "Spróbuj ponownie", values kept.
Use `@testing-library/react` + `@testing-library/user-event` (installed).

## Verification
`npx vitest run tests/unit/ui`, `npm run typecheck`, `npm run lint`, `npm run build`. Then `npm run dev` and load `/` with the Playwright CLI (`playwright-cli` / `npx @playwright/cli --help` first) — screenshot the empty form and the validation-error state into `app/test-results/manual-qa/2026-12-04/` and report the paths. Stop the dev server afterwards.

## Concurrent tasks (G2)
T12 (Jev client), T13 (provider/image analysis). Disjoint files. T14 (routes) comes later and will call `getMeta()`.

## Forbidden
git add/commit/stash/branch switch; editing other files (incl. `src/shared`); English UI strings; fetch stubs.

## Report
Files, red/green counts, screenshots paths, exit codes, contradictions.
