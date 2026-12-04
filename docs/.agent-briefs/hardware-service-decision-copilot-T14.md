# Brief T14 — Case pipeline + routes

Plan row T14. Sources: [ADR 000 §4, §6, §9.3](../ADR/000-main-architecture.md), [ADR 001 §5.1, §9](../ADR/001-llm-and-chat.md), [ADR 002 §3.2, §3.6](../ADR/002-decision-engine.md), [ADR 003 §3.2–3.3](../ADR/003-data-and-analytics.md), [ADR 006](../ADR/006-plan-clarifications.md) B-01, B-05, B-19, B-20, PRD AC-08..11, AC-19, AC-47, §4.6–4.7, §4.12, TAC-06/07.

## Goal
`POST /api/cases` streams `data-status` and `data-case` and saves a case with 6 rules, 4 judgments (or Jev `unavailable`) and 1 proposal. `GET /api/orders/{id}` answers ≤ 2 s. `GET /api/meta` and `GET /api/cases/{id}/photo` work. The server runs `checkKnownIssues()` and the `lab.db` check at startup and refuses to start when they fail.

## Editable files
`app/src/server/case-service.ts`, `app/src/app/api/cases/route.ts` (POST only; T15 adds GET later), `app/src/app/api/orders/[orderId]/route.ts`, `app/src/app/api/meta/route.ts`, `app/src/app/api/cases/[id]/photo/route.ts`, `app/src/instrumentation.ts`, `app/tests/integration/case-pipeline.test.ts`.

## Building blocks (all committed or finished; read their exports)
- config `@/server/config` (`getConfig`), shared contracts `@/shared/*`
- `@/server/db/reference-queries` (`createReferenceQueries(dataDir?)`: `orderWithItems`, `orderLookupView`, `customerHistoryCounts`, `product`), `@/server/db/case-repository` (`createCaseRepository(dataDir?)`: `createCase(bundle: CreateCaseBundle)`), `@/server/db/connections`
- `@/server/images/process` (`checkSize`, `processUpload`), `@/server/images/storage` (`saveUpload`, `deleteUpload`)
- `@/server/kb/known-issues` (`getKb`, `knownIssueForProduct`, `checkKnownIssues`), `@/server/kb/cards`
- `@/server/domain/rules` (`evaluateRules`), `@/server/domain/thresholds` (`evaluateThresholds`, `loadThresholds`), `@/server/domain/routing` (`route`)
- `@/server/jev/*` (T12: `buildJevState`, `loadPolicySummary`, `askJev`) and `@/server/ai/*` (T13: `analyzeImage`) — read their final exports first
- `@/server/meta` (T16: `getMeta()`)

## CaseService (`case-service.ts`, `import 'server-only'`)
`createCase({ form: unknown, photo: Buffer | null, businessDate: string, dataDir?: string, onStatus?: (s: {step, state}) => void, overrides?: { llmModel?: string } }) → Promise<{ ok: true, caseId, status } | { ok: false, httpStatus, error: ApiError['error'] }>`. **B-05:** `businessDate` is an argument; route handlers pass `getConfig().businessDate`; only the eval runner passes overrides. Steps (ADR 000 §4 order):
1. Validate `form` with `makeCaseFormSchema(businessDate)` → 400 `validation_error` with `fields` map. Missing photo → 400 `validation_error` `{ photo: 'Dodaj zdjęcie urządzenia' }`.
2. `checkSize(photo)` → 413 `file_too_large` (before any model call — TAC-07). `processUpload` → 415 `unsupported_image` with its Polish message.
3. Order (when `orderNumber`): `orderWithItems`; not found → 400 `validation_error` `{ orderNumber: ORDER_NOT_FOUND_MESSAGE }`. Multi-item order without a valid `orderItemProductId` in the order → 422 `order_mismatch_blocking` (`PICK_ORDER_ITEM_MESSAGE`). Single item → that item. **AC-19:** with an order, rules use the order date and the order item's product; form values are only compared (`computeMismatches`, stored; each mismatch also becomes a Polish warning string, e.g. "Data zakupu w formularzu (…) różni się od zamówienia (…)"). Without an order: product unknown (productId null; product name = modelText, category = form) and warning "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień".
4. `onStatus({step:'image',state:'running'})` → `analyzeImage({ jpeg, caseType, reasonCategory, modelId: overrides?.llmModel })`; failure → `onStatus(image,error)`, return 502 `image_analysis_failed` ("Nie udało się przeanalizować zdjęcia. Spróbuj ponownie."), **no case saved, no upload left on disk**. Then `image done`.
5. `rules running`: facts (`Facts` shared type: purchaseDate from order or form, productId, hasCard (card exists for the product in `getKb()`), knownIssue via `knownIssueForProduct`) → `evaluateRules` → `rules done`.
6. `jev running`: `buildJevState` with history counts from `customerHistoryCounts(customerId, productId)` (zeros when no order) and `loadPolicySummary(config.policiesDir, caseType)`; `askJev(state, { caseId })`; ok → `evaluateThresholds(raw, thresholds, { caseType, r6Applicable: R6.status === 'pass' })`; then `route({ caseType, rules, findings, jev })` → `jev done`. Jev unavailable is not an error (route human, `JEV_UNAVAILABLE`).
7. `saving running`: generate `caseId` (`crypto.randomUUID()`), `saveUpload`, `repository.createCase(bundle)` in one transaction (status `open`); on any failure delete the upload and return 500 `internal_error` (Polish message "Nie udało się zapisać sprawy."). `saving done`.
The thresholds file is read from `config.thresholdsFile` with `loadThresholds`.

## Routes (Node runtime: `export const runtime = 'nodejs'`; check the Next 16 route segment config name in Context7 `/vercel/next.js`)
- `POST /api/cases`: `await request.formData()`; `form` (JSON string), `photo` (File → Buffer). Run steps 1–3 **before** opening the stream so they return plain JSON `ApiError` with the proper status (400/413/415/422). Then return `createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: async ({ writer }) => … }) })` (ADR 001 §9): `onStatus` writes `{ type: 'data-status', data, transient: true }`; on success write a **non-transient** `{ type: 'data-case', data: { caseId, status } }`; on failure write `data-status` error and `{ type: 'error', errorText: <Polish message> }`. No text parts. Split CaseService so steps 1–3 can run first (e.g. `prepareCase()` → `runCase(prepared, onStatus)`).
- `GET /api/orders/[orderId]`: digits only else 400 `invalid_order_number`; `orderLookupView` or 404 `order_not_found` (Polish messages); `params` is a Promise in Next 16 — check.
- `GET /api/meta`: `getMeta()`.
- `GET /api/cases/[id]/photo`: read `data/uploads/<id>.jpg` (validate id format) → `image/jpeg`, else 404 `case_not_found`.
- `src/instrumentation.ts`: `register()` (only when `process.env.NEXT_RUNTIME === 'nodejs'`) → `getConfig()`, open the reference reader (throws "Brak bazy referencyjnej – uruchom npm run db:seed" when missing), `checkKnownIssues(...)`; on failure log the Polish/English message and `process.exit(1)` (refuse to start). Check the Next 16 instrumentation API in Context7.

## TDD — red first
`tests/integration/case-pipeline.test.ts` (project `integration`, real LLM + real Jev, B-01; temp `DATA_DIR` = copy of `test-results/data-template` if present else seed one with `scripts/seed.mjs` as T08's helpers do — reuse `tests/unit/db/helpers.ts`; set `process.env.DATA_DIR` before importing modules or pass `dataDir` explicitly):
- TAC-06: valid complaint form for a real single-item order (e.g. order **3223**, Nexon X15, 2025-10-18, battery issue, Polish description) + `phone-2.jpeg` unchanged → ok; the case exists in `app.db` with 6 `rule_results` rows, 4 `jev_judgments` rows (or `jev_status = 'unavailable'`), 1 proposal; R5 pass; R6 pass (known issue). Business date `2026-07-01`.
- The route handler end to end: call the exported `POST` with a `Request` carrying real `FormData` (Node 24 has `FormData`/`File`/`Blob`) → read the SSE body, find `data-status` chunks for image/rules/jev/saving and one `data-case`.
- TAC-07: a real 10.5 MB file → 413 `file_too_large` JSON; prove no OpenRouter call happened: set `REAL_CALL_LOG_DIR` to a fresh temp dir and `TEST_STAGE=t14-413` for that test and assert the log file was not created.
- No order number → warning stored, R1/R2 `not_verified`.
- Multi-item order without a picked product (e.g. order **4882**) → 422; unknown order (e.g. 999999) → 400 with `fields.orderNumber`.
- Real image-analysis failure: `overrides.llmModel = 'openai/does-not-exist'` → 502 `image_analysis_failed`, no `cases` row, no file in `uploads/`.
- `GET /api/orders/4903` → 200 with items in < 2000 ms; `/api/orders/12a` → 400; `/api/orders/999999` → 404.
- `GET /api/meta` → 7 categories, 9 reasons, businessDate.
Assertions on model output: structure only (enums, counts); never what the photo shows or exact probabilities.

## Verification
`npx vitest run --project integration tests/integration/case-pipeline.test.ts` (key loaded; never print it), `npm run typecheck`, `npm run lint`, `npm run build`. Then the orchestrator runs the app by hand.

## Forbidden
git add/commit/stash/branch switch; editing other files; mocks/stubs of fetch, ai, jev.

## Report
Files, red/green, integration output (route/decision/reason codes per case, cost), timings, exit codes, contradictions.
