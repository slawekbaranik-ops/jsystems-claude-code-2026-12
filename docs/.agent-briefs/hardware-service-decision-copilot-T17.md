# Brief T17 — Case page (chat + decision panel) and case list

Plan row T17. Sources: [ADR 004 §3.2–3.5, §8, §9](../ADR/004-frontend-and-scaffold.md), [ADR 001 §4, §5.2, §9](../ADR/001-llm-and-chat.md), [PRD §4.4–4.5, §4.8–4.9, §4.12, §9.3–9.4, AC-36..38, AC-43..46, AC-49..50](../PRD.md), [design-guidelines.md](../design-guidelines.md), the T16 layout and form (read `app/src/components/layout/**`, `app/src/app/globals.css` for the tokens in use).

## Goal
`/cases/[id]`: chat with the part switch (kickoff hidden, tool status lines, `data-proposal` → panel), decision panel (header with photo thumbnail + collapsible image description, rules, Jev %, proposal with history, warnings), confirm/override, closed state, retry after an agent error. `/cases` list with empty state.

## Editable files
`app/src/app/cases/**` (pages), `app/src/components/chat/**`, `app/src/components/case/panel/**`, `app/src/components/case/list/**`, `app/tests/unit/ui/case-page.test.tsx`.

## Data and APIs (T15)
- Server: `createCaseRepository().getCaseDTO(id)` (404 → `notFound()`), `listCases({ limit: 50 })` — call the repository directly in server components (ADR 004 §3.3); `export const dynamic = 'force-dynamic'` if needed (check Next 16 in Context7).
- Client: `POST /api/cases/{id}/chat` body `{ message }` (last message only); `POST /api/cases/{id}/decision` `{action:'confirm'}` / `{action:'override', decision, reason}`; `GET /api/cases/{id}/photo`.
- T15 facts: a failed or empty kickoff persists **no** assistant message (the chat route stores messages in `onEnd` only when the stream had no error), so retry after a failed first turn = send the kickoff again; a second kickoff when an assistant message exists → 409 `kickoff_exists`. `data-proposal` parts are non-transient and persisted inside the assistant message. Assistant metadata may carry `check` (ignore in the UI).
- Types: `CaseDTO`, `CaseListRow`, `AppUIMessage`, labels in `@/shared/enums`, strings in `@/shared/strings-pl` (all UI text Polish, AC-66).

## Case page
- Layout ≥ 1280 px: two columns, chat ≈ 2/3 left, panel ≈ 1/3 right scrolling independently; below 1280 px the panel stacks above the chat (ADR 004 §3.5).
- `CaseChat` (client): `useChat<AppUIMessage>({ id: caseId, messages: dto.messages, transport: new DefaultChatTransport({ api: '/api/cases/' + id + '/chat', prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }) }), onData })`. On mount, if the case is not closed and has no assistant message, send the kickoff once: `sendMessage({ text: KICKOFF_TEXT, metadata: { kind: 'kickoff', createdAt } })` (guard against React strict-mode double effects with a ref). Compose the shadcn AI Elements patterns from the installed primitives (`message-scroller`, `message`, `bubble`, `input-group`, `trace`/`collapsible`, `item`) per https://ui.shadcn.com/docs/ai-elements — ADR 004 §9.
- **Part switch** (`components/chat/MessageParts.tsx`, pure and unit-tested): `text` → markdown via Streamdown; `tool-*` → one-line Polish status (strings: "Sprawdzam zamówienie…", "Sprawdzam historię reklamacji klienta…", "Przeszukuję karty produktów…", "Aktualizuję propozycję…"; finished state may show "✓"); `data-proposal` → not rendered in the bubble; `reasoning` → never rendered; unknown part → ignored. Messages with `metadata.kind === 'kickoff'` are filtered out.
- Typing indicator while `status` is `submitted`/`streaming`. Chat log container `aria-live="polite"`.
- Input "Wyślij" disabled while streaming/submitted and when closed; closed → disabled input showing "Sprawa zamknięta" (AC-43).
- Agent error (`status === 'error'` or kickoff failed): in place of the first message an error box "Nie udało się wygenerować uzasadnienia. Spróbuj ponownie." with a "Spróbuj ponownie" button calling `regenerate()` (or re-sending the kickoff when no assistant message exists — check what `regenerate` does after a failed first turn and choose the one that works; verify by hand). The panel stays visible.
- `DecisionPanel` (top to bottom, PRD §9.3): header (case type, product, order number or "brak", photo thumbnail → click opens a dialog with the full image, image description collapsible); "Reguły": each rule label + status icon/colour (pass success, fail error, not_verified/not_applicable grey) + `summaryPl` (AC-36); "Model decyzyjny": 4 judgments with value label (noul "Tak 82%" / "Nie 91%" using `displayPercent`; choice → label + %), threshold and ✓/✗ (AC-37), or "Model decyzyjny niedostępny"; "Propozycja": decision label, route badge (auto primary, human warning, ask_info info) and the label "Wymaga decyzji człowieka" / "Potrzebne dodatkowe informacje"; reason-code labels; form-vs-order warnings and other `warnings` (AC-38); superseded proposals collapsible ("Poprzednie propozycje"); `data-proposal` parts from `useChat` (via `onData` or by scanning messages) replace the current proposal and push the previous one to history (AC-42).
- `DecisionActions`: "Zatwierdź decyzję" enabled only when route `auto`, decision non-null and no final decision (AC-44); one click → POST confirm → toast "Decyzja zapisana" → `router.refresh()`. "Zmień decyzję" opens an inline form (Confirmation pattern): decision select (3 labels), reason textarea, "Zapisz"/"Anuluj"; reason < 10 chars after trim → "Podaj powód zmiany decyzji" without a request (AC-45). Closed case: actions hidden; panel shows final decision, source "AI"/"człowiek", override reason, date (PRD §9.3).
- Lift shared state (current proposal, closed flag) into a client wrapper component so chat and panel stay in sync.

## Case list (`/cases`, AC-49)
Table: creation date (YYYY-MM-DD HH:mm), case type label, product, reason label, proposed decision label, final decision label or "Oczekuje", decision source ("AI"/"człowiek"/"—"); newest first; each row links to `/cases/{id}`. Empty: "Brak zapisanych spraw" with a link "Nowa sprawa".

## Tests (TDD, `tests/unit/ui/case-page.test.tsx`, jsdom, data objects only — no fetch stubs; inject callbacks via props like T16 did)
Red first: part switch (text rendered; tool part → Polish status line; `data-proposal` not in the bubble; kickoff hidden; unknown part ignored); judgment rendering ("Nie" shows 1−P(yes)); confirm disabled for route human; override requires ≥ 10 chars and does not call the submit callback below that; closed case hides actions and shows "Sprawa zamknięta"; list empty state.

## Verification
`npx vitest run tests/unit/ui`, `npm run typecheck`, `npm run lint`, `npm run build`. Then with `npm run dev`: create a real case through the form (real models), watch the first message stream on the case page, ask one question, confirm or override, open `/cases`. Screenshots with the Playwright CLI into `app/test-results/manual-qa/2026-12-04/` (case streaming, after confirm/override, list). Stop the server afterwards.

## Forbidden
git add/commit/stash/branch switch; editing other files; fetch stubs; English UI text.

## Report
Files, red/green, screenshot paths, what you observed in the real flow, exit codes, contradictions.
