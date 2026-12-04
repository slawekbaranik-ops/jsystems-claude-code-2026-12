# Brief T04 — Shared contracts (zod schemas, types, Polish strings, config loader)

Plan row T04. Sources: [ADR 000 §5–7](../ADR/000-main-architecture.md), [ADR 001 §3.3, §4](../ADR/001-llm-and-chat.md), [ADR 002 §3.2–3.6, §4](../ADR/002-decision-engine.md), [ADR 003 §3.3, §4](../ADR/003-data-and-analytics.md), [ADR 004 §3.3, §4](../ADR/004-frontend-and-scaffold.md), [PRD §6 AC-01..07, §8, §9](../PRD.md).

**Contract freeze:** after this task, `app/src/shared/**` changes only through the orchestrator. Get names right; every later task imports them.

## Editable files
- `app/src/shared/**`
- `app/src/server/config.ts`
- `app/tests/unit/shared/**`

Look up zod 4 API in Context7 (`/colinhacks/zod`) and AI SDK 7 `UIMessage` generics + `validateUIMessages` data-part schemas in Context7 `/vercel/ai` before writing `ui-messages.ts`. Check installed versions in `app/package-lock.json`.

## Modules and exact contents

### `src/shared/iso-date.ts`
`isoDateSchema`: string `YYYY-MM-DD` that is a real calendar date (reject `2026-02-30`, `2026-13-01`). Helper `isIsoDate(s)`. No `new Date()` without an argument anywhere in `src/shared`.

### `src/shared/enums.ts` (const tuples + Polish label maps + zod enums)
| Name | Values (keys exactly as in data) | Polish labels |
|---|---|---|
| `CASE_TYPES` | `return`, `complaint` | Zwrot, Reklamacja |
| `EQUIPMENT_CATEGORIES` | `headphones`, `laptop`, `monitor`, `router`, `smartphone`, `smartwatch`, `tablet` | Słuchawki, Laptop, Monitor, Router, Smartfon, Smartwatch, Tablet |
| `REASON_CATEGORIES` | `battery issue`, `changed mind`, `connectivity issues`, `damaged in transport`, `does not meet expectations`, `manufacturing defect`, `performance issues`, `screen defect`, `wrong item delivered` | Problem z baterią, Zmiana decyzji, Problemy z łącznością, Uszkodzenie w transporcie, Niespełnione oczekiwania, Wada fabryczna, Problemy z wydajnością, Wada ekranu, Dostarczono niewłaściwy produkt |
| `DECISIONS` | `accept`, `reject`, `partial_refund` | Akceptacja, Odrzucenie, Częściowy zwrot środków |
| `ROUTES` | `auto`, `human`, `ask_info` | Decyzja automatyczna, Wymaga decyzji człowieka, Potrzebne dodatkowe informacje |
| `ORDER_STATUSES` | `completed`, `cancelled`, `pending` | Zrealizowane, Anulowane, Oczekujące |
| `RULE_CODES` | `R1`..`R6` | Zamówienie znalezione, Zamówienie zrealizowane, Dni od zakupu, Okno zwrotu otwarte, Gwarancja aktywna, Znana wada na karcie produktu |
| `RULE_STATUSES` | `pass`, `fail`, `not_verified`, `not_applicable` | spełniona, niespełniona, nie zweryfikowano, nie dotyczy |
| `JEV_QUESTION_KEYS` | `known_issue_match`, `user_caused_damage`, `recommended_decision`, `next_step` | Dopasowanie do znanej wady, Uszkodzenie z winy użytkownika, Rekomendowana decyzja, Następny krok |
| `JEV_NEXT_STEPS` | `decide_automatically`, `send_to_human`, `ask_customer` | Decyzja automatyczna, Przekaż człowiekowi, Dopytaj klienta |
| `KNOWN_ISSUE_KINDS` | `qualifying`, `not_qualifying`, `note` | — |
| `DECISION_SOURCES` | `ai`, `human` | AI, człowiek |
| `CASE_STATUSES` | `processing`, `open`, `closed`, `failed` | — |
| `REASON_CODES` | `ORDER_NOT_COMPLETED`, `RETURN_WINDOW_CLOSED`, `WARRANTY_EXPIRED`, `IMAGE_NOT_DEVICE`, `JEV_UNAVAILABLE`, `LOW_CONFIDENCE` (serialized as `LOW_CONFIDENCE:<questionKey>`), `USER_DAMAGE_NOT_COVERED`, `KNOWN_ISSUE_NOT_COVERED`, `KNOWN_ISSUE_QUALIFIES`, `KNOWN_ISSUE_OUTSIDE_BATCH`, `RETURN_CONDITIONS_MET`, `RETURN_SIGNS_OF_USE`, `NEED_INFO`, `CONFLICT_RULES_JEV`, `PARTIAL_REFUND_HUMAN_ONLY`, `JEV_RECOMMENDATION` | Polish one-line explanation each (your wording) |
`reasonCodeSchema` accepts the 15 plain codes and `LOW_CONFIDENCE:<one of JEV_QUESTION_KEYS>`.

### `src/shared/form.ts`
- `CASE_LIMITS = { descriptionMax: 2000, photoMaxBytes: 10 * 1024 * 1024, photoMimeTypes: ['image/jpeg','image/png','image/webp'], photoExtensions: ['.jpg','.jpeg','.png','.webp'], overrideReasonMin: 10 }`
- `makeCaseFormSchema(businessDate: string)` → zod object `CaseFormValues` (no photo):
  - `caseType` enum, required — "Wybierz typ sprawy"
  - `orderNumber` optional string; empty string → undefined; digits only — "Numer zamówienia może zawierać tylko cyfry"
  - `orderItemProductId` optional positive int
  - `equipmentCategory` enum, required — "Wybierz kategorię sprzętu"
  - `modelText` trimmed, 1..200 — "Podaj nazwę lub model"
  - `purchaseDate` iso date, required — "Podaj datę zakupu"; `> businessDate` → **"Data zakupu nie może być późniejsza niż data bieżąca"** (AC-05)
  - `reasonCategory` enum, required — "Wybierz kategorię przyczyny"
  - `description` string ≤ 2000 — "Opis może mieć maksymalnie 2000 znaków"; for `complaint`, empty or whitespace-only → **"Opis jest wymagany dla reklamacji"** (AC-04), error path `['description']`
- `validatePhoto(file: { name: string; size: number; type: string } | null)` → `{ ok: true } | { ok: false, message }`: null → **"Dodaj zdjęcie urządzenia"** (AC-06); type not in mime list and extension not in list → **"Dozwolone formaty: JPG, PNG, WebP"**; size > limit → **"Plik przekracza limit 10 MB"** (AC-07). Format check first, then size. (Server sniffs content separately in T09.)
- `ORDER_NOT_FOUND_MESSAGE = "Nie znaleziono zamówienia o tym numerze"` (AC-10), `PICK_ORDER_ITEM_MESSAGE = "Wybierz produkt z zamówienia"` (AC-09).
- `overrideSchema`: `{ action: 'override', decision, reason }` with reason trimmed length ≥ 10 → **"Podaj powód zmiany decyzji"** (AC-45); `confirmSchema`: `{ action: 'confirm' }`; `decisionRequestSchema` = discriminated union.

### `src/shared/order.ts`
`OrderLookupView` = `{ orderId: number, status: OrderStatus, orderDate: IsoDate, customerId: number, items: { productId, name, category: EquipmentCategory, quantity }[], earlierCases: { returns: number, complaints: number } }`.
`Mismatch` = `{ field: 'purchaseDate' | 'equipmentCategory' | 'modelText', formValue: string, orderValue: string }`. `computeMismatches(form, order, selectedProductId)` pure function: compares purchaseDate vs orderDate, equipmentCategory vs item category, modelText vs item name (case-insensitive trimmed; a model not in the order is a mismatch with orderValue = item name). Used live on the client and again on the server.

### `src/shared/image-findings.ts` (ADR 001 §3.3, exact field names)
- `complaintFindingsSchema`: `shows_device` bool, `device_kind_guess` string, `damage_visible` bool, `damage_type` enum(none, crack, dent, scratch, liquid, burn, broken_part, screen_defect, other), `likely_cause` enum(user, transport, manufacturing, unknown), `cause_confidence` enum(low, medium, high), `description_pl` string max 600.
- `returnFindingsSchema`: `shows_device` bool, `signs_of_use` bool, `signs_of_use_details` string, `looks_complete` enum(yes,no,cannot_tell), `original_box_visible` bool, `resellable_as_new` enum(yes,no,cannot_tell), `description_pl` string max 600.
- These two are the **model output** schemas (no discriminator, flat, all required — structured outputs need that). `ImageFindings` = `{ caseType: 'complaint', findings: ComplaintFindings } | { caseType: 'return', findings: ReturnFindings }`.

### `src/shared/rules.ts`
`RuleResult` = `{ code: RuleCode, status: RuleStatus, values: Record<string, string | number | boolean | null>, summaryPl: string }`. `summaryPl` is the code-produced display line, e.g. "Dni od zakupu: 15 (limit 14)". Value keys per ADR 002 §3.2: R1 `{orderId}`, R2 `{status}`, R3 `{days, purchaseDate, businessDate}`, R4 `{days, limit}`, R5 `{purchaseDate, warrantyEnd, daysPastEnd}`, R6 `{issueId, kind, text, qualifies, batchLimited, inBatchPeriod, hasCard}`. Document these in JSDoc; schema accepts the generic record.
`Facts` type (input of `evaluateRules`): `{ businessDate, caseType, order: { id, status, orderDate } | null, purchaseDate, productId: number | null, hasCard: boolean, knownIssue: KnownIssueEntry | null }`.

### `src/shared/known-issues.ts`
`knownIssueEntrySchema` (ADR 002 §3.3): `productId` int, `cardFile` string (e.g. `nexon-x15.md`), `issueId` string, `kind` enum, `textPl` string, `batchFrom` iso|null, `batchTo` iso|null, `remedyPl` string, `policyRef` string (e.g. `RK-3`). `knownIssuesConfigSchema` = `{ version: number, entries: entry[] }`.

### `src/shared/jev.ts`
- `RawJudgment` = `{ questionKey, type: 'noul' | 'choice', pYes: number | null, probabilities: Record<string, number> | null, confidence: number | null, refusal: string | null }` (noul → pYes; choice → probabilities).
- `thresholdsConfigSchema` = `{ version: number, tunedOn: { runId: string, date: IsoDate, caseCount: number } | null, noul: { known_issue_match: {yesMin, noMax}, user_caused_damage: {yesMin, noMax} }, choice: { recommended_decision: {minTop}, next_step: {minTop} } }`, all numbers in [0,1], `noMax < yesMin`.
- `EvaluatedJudgment` = RawJudgment & `{ value: 'yes' | 'no' | 'uncertain' | 'refused' | string /* choice label */, probability: number | null /* noul: P(yes); choice: top prob */, displayPercent: number | null /* noul "Nie" → 1−P(yes) */, threshold: {yesMin,noMax} | {minTop}, passed: boolean, used: boolean }`.
- `JevOutcome` = `{ status: 'ok', judgments: EvaluatedJudgment[], snapshot: string, requestId: string | null, costUsd: number | null, latencyMs: number } | { status: 'unavailable', reason: string }`.

### `src/shared/proposal.ts`
`RoutingResult` = `{ decision: Decision | null, route: Route, reasonCodes: ReasonCode[], hardRule: boolean }`. `Proposal` = RoutingResult & `{ id: string, seq: number, source: 'initial' | 'chat_update', requestedByAgent: Decision | null, createdAt: string, supersededAt: string | null }`.

### `src/shared/case-dto.ts`
- `FinalDecision` = `{ decision, decisionSource, overrideReason: string | null, proposalId, decidedAt }`.
- `CaseDTO` = `{ id, createdAt, businessDate, caseType, status, jevStatus: 'ok' | 'unavailable', form: CaseFormValues, order: { id, status, orderDate, customerId } | null, product: { id: number | null, name: string, category: EquipmentCategory }, customerId: number | null, mismatches: Mismatch[], warnings: string[], photoUrl: string, imageAnalysis: { modelId, promptVersion, findings: ImageFindings }, rules: RuleResult[], jev: { status, snapshot: string | null, judgments: EvaluatedJudgment[] }, currentProposal: Proposal, supersededProposals: Proposal[], finalDecision: FinalDecision | null, messages: AppUIMessage[] }`.
- `CaseListRow` (AC-49) = `{ id, createdAt, caseType, productName, reasonCategory, proposedDecision: Decision | null, finalDecision: Decision | null, decisionSource: DecisionSource | null }`.
- zod schemas for all of the above (used to validate JSON columns on read).

### `src/shared/ui-messages.ts`
- `messageMetadataSchema` = `{ kind: 'kickoff' | 'normal', createdAt: string }`.
- `dataPartSchemas` (for `validateUIMessages`): `status` `{ step: 'image'|'rules'|'jev'|'saving', state: 'running'|'done'|'error' }`, `case` `{ caseId, status }`, `proposal` `{ proposalId, decision, route, reasonCodes }`, `'sql-result'` `{ columns: string[], rows: unknown[][], truncated: boolean, sql: string }`.
- `AppUIMessage` = AI SDK `UIMessage<Metadata, DataTypes, Tools>`; for Tools use a type-only placeholder map of the 4 chat tools' input/output (lookup_order, lookup_customer_history, search_product_cards, publish_updated_proposal) with input types per ADR 001 §3.5 — use `import type` only from `ai`, so the module is safe for client components.
- `KICKOFF_TEXT = "Rozpocznij analizę sprawy"`, `DISCLAIMER_PL = "To jest propozycja – ostateczną decyzję zatwierdza pracownik."` (en dash U+2013).

### `src/shared/api.ts`
`ApiError` = `{ error: { code: string, message: string, fields?: Record<string,string> } }` and the code union from ADR 000 §6 (`invalid_order_number`, `order_not_found`, `validation_error`, `file_too_large`, `unsupported_image`, `order_mismatch_blocking`, `image_analysis_failed`, `case_not_found`, `case_closed`, `already_decided`, `confirm_not_allowed`, `reason_required`, `kickoff_exists`). `MetaResponse` = `{ equipmentCategories: {value,label}[], reasonCategories: {value,label}[], businessDate, limits: typeof CASE_LIMITS }`.

### `src/shared/strings-pl/` (split per screen; no i18n framework)
`common.ts` (app name "Hardware Service Decision Copilot", nav "Nowa sprawa", "Sprawy", "Analityka", "Statystyki nadpisań", "Data robocza: {date}" as a function), `form.ts` (labels and hints from PRD §9.2 incl. photo hints "pokaż, że urządzenie nie ma śladów użytkowania" / "pokaż uszkodzenie", submit "Przeanalizuj sprawę", steps "Analiza zdjęcia", "Reguły", "Model decyzyjny", "Uzasadnienie", error banner "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.", retry "Spróbuj ponownie", warning "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień"), `case.ts` (PRD §9.3 strings: "Reguły", "Model decyzyjny", "Model decyzyjny niedostępny", "Propozycja", "Zatwierdź decyzję", "Zmień decyzję", "Zapisz", "Anuluj", "Sprawa zamknięta", "Wyślij", "Decyzja zapisana", "Nie udało się wygenerować uzasadnienia. Spróbuj ponownie.", tool status lines e.g. "Sprawdzam historię reklamacji klienta…", "Sprawdzam zamówienie…", "Przeszukuję karty produktów…", "Aktualizuję propozycję…"), `list.ts` ("Brak zapisanych spraw", column headers, "Oczekuje"), `analytics.ts`, `stats.ts` (placeholders for Phase 2/3: "Brak zamkniętych spraw"). `index.ts` re-exports all.

### `src/server/config.ts`
`import 'server-only'`. `loadConfig(env = process.env)` validates with zod every variable of ADR 000 §7 with the listed defaults (paths resolved relative to `process.cwd()`), returns a frozen object `AppConfig` with camelCase keys (`openrouterApiKey`, `llmModel`, `llmReasoningEffortChat`, `llmReasoningEffortVision`, `jevModel`, `jevBaseUrl`, `jevTimeoutMs`, `businessDate`, `dataDir`, `kbDir`, `exerciseDataDir`, `policiesDir`, `thresholdsFile`, `analyticsRowLimit`, `analyticsTimeoutMs`, `openrouterAppTitle`). Required: `OPENROUTER_API_KEY`, and `LLM_MODEL`/`JEV_MODEL` with defaults `openai/gpt-6-luna` / `typesafe/jev-1.13`. Invalid `BUSINESS_DATE` → throws `ConfigError` with message "Nieprawidłowa konfiguracja: BUSINESS_DATE musi być datą w formacie RRRR-MM-DD". Missing key → "Nieprawidłowa konfiguracja: brak OPENROUTER_API_KEY". `getConfig()` caches the first successful load (on `globalThis`). Reasoning effort enum: `low|medium|high`.

## TDD
Red first: `tests/unit/shared/form.test.ts` (each exact AC-04..07 message, whitespace description, return with empty description OK, purchase date == businessDate OK, +1 day error, orderNumber "12a" error, override reason 9 vs 10 chars), `enums.test.ts` (7 categories / 9 reasons exactly, label for each, `LOW_CONFIDENCE:next_step` valid, `LOW_CONFIDENCE:foo` invalid), `iso-date.test.ts`, `order.test.ts` (computeMismatches cases), `ui-messages.test.ts` (data part schemas accept/reject), `config.test.ts` (invalid BUSINESS_DATE `2026-02-30` rejects with the message; defaults applied; missing key rejects). Run `npx vitest run tests/unit/shared` → fails for missing modules; then implement → green.

## Verification
`npx vitest run --project unit`, `npm run typecheck`, `npm run lint` (report exit codes). Do not run the full `npm test` (the orchestrator does).

## Forbidden
git add/commit/stash/branch switch; editing files outside the list; `new Date()` without arguments in shared code.

## Concurrent tasks
None (G1 starts after you).

## Report
Files, exported names per module, test counts red→green, command exit codes, any spec contradiction found.
