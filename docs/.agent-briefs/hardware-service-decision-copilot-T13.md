# Brief T13 — Provider factory + image analysis

Plan row T13. Sources: [ADR 001 §3.2–3.3, §5.3, §9 (verified API names)](../ADR/001-llm-and-chat.md), PRD AC-12..15, TAC-001-01/02, `assets/example-images/README.md`, [ADR 006](../ADR/006-plan-clarifications.md) B-01, B-20.

## Goal
`analyzeImage({ jpeg, caseType, reasonCategory })` returns schema-valid findings for all 5 photos × 2 case types on the real `openai/gpt-6-luna`: `{ ok: true, findings: ImageFindings, modelId, promptVersion, costUsd, latencyMs } | { ok: false, code: 'image_analysis_failed', messagePl: 'Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.' }`.

## Editable files
`app/src/server/ai/provider.ts`, `app/src/server/ai/analyze-image.ts`, `app/src/server/ai/prompts.ts` (prompt loader, new — orchestrator addition), `app/src/prompts/image-complaint.md`, `app/src/prompts/image-return.md`, `app/tests/integration/analyze-image.test.ts`, `app/tests/unit/ai/prompts.test.ts`.

## Provider (`provider.ts`, `import 'server-only'`) — use ADR 001 §9 names
- `getOpenRouter()` = `createOpenRouter({ apiKey, appUrl: 'http://localhost:3000', appName: OPENROUTER_APP_TITLE })` (cached).
- `llm()` = `getOpenRouter()(config.llmModel)`.
- `openrouterOptions({ effort, structured })` → `{ openrouter: { usage: { include: true }, reasoning: { effort, exclude: true }, ...(structured ? { provider: { require_parameters: true } } : {}) } }`.
- `extractCost(providerMetadata)` per **B-20**: `usage.cost > 0 ? usage.cost : usage.costDetails?.upstreamInferenceCost ?? usage.cost_details?.upstream_inference_cost ?? null` — check the real `providerMetadata.openrouter.usage` shape in your first integration run and handle the actual key casing. Export it; T15 reuses it.
- `recordLlmCall(result)` → `recordRealCall({ kind: 'llm', model: config.llmModel, snapshot: result.response?.modelId ?? null, costUsd })` from `@/server/telemetry/real-call-log`. Export; T15 reuses it.
- 401/402 → map to "Błąd konfiguracji modelu (klucz/kredyty)" (ADR 001 §5.3) as an exported helper `mapProviderError(err)`.

## Image analysis (`analyze-image.ts`, ADR 001 §3.3)
- `generateText({ model: llm(), output: Output.object({ schema }), instructions?: <system text only>, messages: [{ role: 'user', content: [{ type: 'text', text }, { type: 'file', mediaType: 'image/jpeg', data: jpeg }] }], providerOptions: openrouterOptions({ effort: config.llmReasoningEffortVision, structured: true }), maxOutputTokens: enough for reasoning (e.g. 2000), abortSignal: AbortSignal.timeout(45000) })`; read `result.output`. Check in Context7 `/vercel/ai` whether v7 uses `system` or `instructions` for generateText (AGENTS.md says `instructions`).
- Schemas: `complaintFindingsSchema` / `returnFindingsSchema` from `@/shared/image-findings`. Text part first, then image (OpenRouter guidance). The customer's description is NOT sent (ADR 001 §3.3).
- One retry on timeout, 5xx or schema failure; then `image_analysis_failed`. Never throw.
- Prompts: `src/prompts/image-complaint.md` and `image-return.md` in Polish, with a first line `<!-- version: image-complaint@1 -->` (resp. `image-return@1`); `prompts.ts` exports `loadPrompt(name) → { text, version }` reading from `src/prompts` relative to `process.cwd()` (CRLF-safe, cached). Complaint prompt: is there an electronic device; visible damage; damage type; likely cause (user / transport / manufacturing / unknown) with confidence; describe only what is visible; `description_pl` ≤ 600 chars; if no device, `shows_device=false`. Return prompt: signs of use, completeness, original box visible, resellable as new; same honesty rules. Include case type and reason category in the user text, never the description.

## TDD — red first
- Unit `prompts.test.ts`: both prompts load with versions `image-complaint@1` / `image-return@1`.
- Integration `analyze-image.test.ts` (real model, B-01; no mocks): for each of the 5 files in `assets/example-images/` (unchanged; compress first with `processUpload` from `@/server/images/process`) × both case types → `ok`, findings parse with the schema, enums valid, `description_pl` non-empty Polish (contains at least one Polish letter or common Polish word — keep it loose), `modelId` non-empty, cost recorded (number ≥ 0 or null). **Never assert what a photo shows.** Run with `maxConcurrency` from the project config. Also a real failure: `LLM_MODEL` overridden to `openai/does-not-exist` via an explicit option → `image_analysis_failed`, no throw (add an optional `{ modelId }` override param to `analyzeImage` for this).
- Record the total cost of the run in the report.

## Verification
`npx vitest run tests/unit/ai`, `npx vitest run --project integration tests/integration/analyze-image.test.ts` (key loaded as in other briefs; never print it), `npm run typecheck`, `npm run lint`.

## Concurrent tasks (G2)
T12 (Jev client), T16 (UI form), R2. Disjoint files.

## Forbidden
git add/commit/stash/branch switch; editing other files; mocking the provider/fetch; generating or renaming images.

## Report
Files, red/green, per-image findings summary (enum values only), real providerMetadata usage shape, total cost, exit codes, contradictions.
