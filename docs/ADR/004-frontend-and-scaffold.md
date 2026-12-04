# ADR-004: Project Initialisation, Frontend and UI Components

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD §9, `docs/design-guidelines.md`

---

## 1. Scope

This ADR covers:
- how the agent initialises the empty `app/` folder
- project conventions
- the page and component structure
- the choice of chat UI components
- how the decision flow maps to endpoints and components
- the brand-token integration

Server logic is covered in 001–003.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Next.js 16.5 | `/vercel/next.js`; https://nextjs.org/docs/app/api-reference/cli/create-next-app | Scaffold, App Router, route handlers |
| AI SDK UI (`@ai-sdk/react` 4.x) | `/vercel/ai` | `useChat`, `DefaultChatTransport`, typed UI message parts |
| shadcn/ui CLI 4.x | https://ui.shadcn.com/docs | Base components (button, select, textarea, card, badge, dialog, table, sonner) |
| AI Elements patterns (shadcn/ui) | https://ui.shadcn.com/docs/ai-elements | Chat, Message, Prompt Input, Tool, Confirmation patterns |
| AI Elements legacy (compared) | https://elements.ai-sdk.dev | Deprecated end of November 2026; reference only |
| assistant-ui (compared) | https://www.assistant-ui.com/docs/runtimes/ai-sdk/use-chat | Comparison only |
| Tailwind CSS 4 | https://tailwindcss.com/docs | Tokens as CSS variables |
| Brand reference | `docs/design-guidelines.md`, `assets/design-tokens.json`, `assets/homepage.png`, `assets/logo.svg`, `assets/favicon.png` | Visual design |

---

## 3. Component Design

### 3.1 Project initialisation (the agent runs this from an empty `app/`)

Facts that drive the steps:
- `create-next-app` refuses a folder that contains files other than a small allow-list. `app/README.md` is not on the list.
- The repository already has git, so the scaffold must not create a nested repository.
- The default scaffold enables `cacheComponents` and generates an `AGENTS.md`.

Steps, in PowerShell from the repository root:
1. Move `app/README.md` to a temporary location outside `app/`.
2. Run `npx create-next-app@latest app --ts --app --tailwind --eslint --src-dir --import-alias "@/*" --use-npm --disable-git --no-agent-feedback --yes`. Check the flags first with `npx create-next-app@latest --help` (AGENTS.md: CLI help first).
3. Restore `app/README.md`. Merge its checklist with the generated README, so the course checklist stays at the top.
4. Verify `tsconfig.json` has `"strict": true`. Add `"noUncheckedIndexedAccess": true`.
5. In `next.config.ts`, set `cacheComponents: false`. All pages read live local data and need no build-time caching. This also avoids hidden previous pages staying in the DOM during Playwright runs. Add no `serverExternalPackages` (sharp is on the automatic list; `node:` built-ins need none). Add no `proxy.ts`: its 10 MB default body limit would truncate uploads.
6. Install runtime packages: `ai@^7`, `@ai-sdk/react@^4`, `@openrouter/ai-sdk-provider@^3`, `zod@^4`, `sharp@^0.35`, `node-sql-parser@^5` (needed only in Phase 2), plus `streamdown` (or the markdown renderer recommended by the shadcn AI Elements Message pattern; check when adding the pattern).
7. Install dev packages: `vitest@^5`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/dom`, `vite-tsconfig-paths`, `@types/node@24`, `@playwright/test@^1.65`. Then run `npx playwright install chromium`.
8. Run `npx shadcn@latest init`, then add the base components: button, input, textarea, select, label, card, badge, table, dialog, separator, sonner, tooltip.
9. Add the AI Elements patterns Chat, Message, Prompt Input, Tool and Confirmation from https://ui.shadcn.com/docs/ai-elements by following each pattern's page. Do not mix in the legacy `ai-elements` CLI.
10. Extend `.env.example` with the variables from 000 §7. Add `data/uploads/` to the root `.gitignore`.
11. Add npm scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `db:seed`, `db:migrate`, `test` (005).
12. Extend the generated `app/AGENTS.md` with:
    - the verified commands (seed, migrate, dev, test)
    - the AI SDK v7 naming rules (001 §6)
    - "query Context7 `/vercel/ai` before writing AI SDK code"
    - the real-endpoint test rule (005)
    - the pointer to `assets/example-images`
    - the rule that `src/server/domain` stays framework-free

    The root `AGENTS.md` stays generic.

A scaffold is done when `npm run build` and `npm run start` serve the default page on Windows without native compilation (TAC-004-01).

### 3.2 Chat UI component choice

| Option | Status (2026-12-03) | Fit | Verdict |
|---|---|---|---|
| **shadcn/ui AI Elements patterns** | Successor of AI Elements, code copied into the repo. Includes Chat, Message, Prompt Input, Tool, Reasoning and Confirmation. Existing installs keep working. | Works directly with our `useChat` state. Full control over the decision panel layout and the Polish strings. Styling comes from our Tailwind tokens. | **Chosen** |
| AI Elements legacy package (`ai-elements` CLI) | Announced as deprecated from the end of November 2026 | Same components, but no longer the maintained path | Rejected; fallback only for a missing pattern |
| assistant-ui (`@assistant-ui/ai-sdk` 0.0.20 for AI SDK 7) | Pre-1.0 adapter for v7 | Adds its own runtime and state layer over `useChat`. Per-case persistence, the kickoff message and `data-*` panel parts need extra adapters. | Rejected |
| Vercel Chatbot template components | Tied to its auth, DB and artifacts | Reference only | Rejected |

How the components connect:
- **Message** renders `UIMessage.parts`. We write one small switch over the part types:
  - text: rendered as markdown
  - `tool-*`: the Tool pattern, collapsed as a one-line status in Polish
  - `data-proposal`: ignored in the bubble; it updates the panel state
  - `reasoning`: never received (001 §6)
- **Prompt Input** sends via `sendMessage`. It is disabled while the status is `streaming` or `submitted`, and when the case is closed.
- **Confirmation** pattern is used for the "Zmień decyzję" inline form (decision select + reason).
- Kickoff messages (`metadata.kind = 'kickoff'`) are filtered out before rendering.

### 3.3 Pages and components

| Route | Type | Components | Data |
|---|---|---|---|
| `/` (Nowa sprawa) | Client page in a server layout | `CaseForm`, `OrderLookup`, `OrderItemPicker`, `PhotoDropzone`, `ProcessingSteps`, `FieldWarning` | `GET /api/meta` (server-fetched), `GET /api/orders/{id}` (debounced 400 ms after typing stops, digits only), `POST /api/cases` (stream) |
| `/cases/[id]` | Server component loads the case DTO + messages; client island for chat and panel | `CaseChat` (`useChat`), `DecisionPanel` (`RuleList`, `JevJudgmentList`, `ProposalCard`, `DecisionActions`), `PhotoThumb` | `GET` via repository on the server; `POST /api/cases/{id}/chat`; `POST /api/cases/{id}/decision` |
| `/cases` | Server component | `CaseTable`, empty state | repository list |
| `/analytics` (Phase 2) | Client | `AnalyticsChat`, `SqlResultTable`, `SqlToggle`, example chips | `POST /api/analytics/chat` |
| `/stats/overrides` (Phase 3) | Server component | `OverrideTables` | `GET /api/stats/overrides` |
| Layout | Server | `TopBar` with logo, nav and "Data robocza: …" | config |

State handling:
- **Form state**: React state plus zod validation on submit. All PRD messages are in Polish, and field errors are listed under the fields. On a processing error, the form keeps its values and the `File` object, so a retry needs no re-entry (PRD US-8).
- **Processing steps**: the client reads the `POST /api/cases` UI message stream and updates `ProcessingSteps` from the `data-status` parts. When the `data-case` part arrives, it calls `router.push('/cases/{id}')`.
- **Panel state**: initialised from the server DTO. `data-proposal` parts seen in `useChat` messages update the current proposal. After a decision action, the client calls `router.refresh()`.
- **One-click confirm**:
  - "Zatwierdź decyzję" is enabled only when `route = auto` and there is no final decision.
  - It posts `{action: confirm}` and shows a toast "Decyzja zapisana".
  - It does not ask for an extra confirmation dialog (PRD: one click).
- All user-visible strings live in `src/shared/strings-pl.ts`. There is no i18n framework (Polish only).

### 3.4 Decision flow → endpoints → components

| Flow step (Polish UI name) | Client component | Endpoint | Server module |
|---|---|---|---|
| Formularz | `CaseForm`, `OrderLookup`, `OrderItemPicker` | `GET /api/meta`, `GET /api/orders/{id}` | `ReferenceQueries` |
| Wysłanie + analiza zdjęcia | `ProcessingSteps` ("Analiza zdjęcia") | `POST /api/cases` | `images`, `ai/analyzeImage` |
| Reguły | `ProcessingSteps` ("Reguły") | same stream | `domain/rules` |
| Jev | `ProcessingSteps` ("Model decyzyjny") | same stream | `jev`, `domain/routing` |
| Decyzja LLM (first message) | `CaseChat` (auto kickoff), `ProcessingSteps` replaced by a streaming bubble | `POST /api/cases/{id}/chat` | decision agent (001 §3.4) |
| Panel | `DecisionPanel` | server DTO + `data-proposal` parts | repository |
| Czat | `CaseChat` | `POST /api/cases/{id}/chat` | chat agent + tools |
| Zatwierdź / Zmień | `DecisionActions` | `POST /api/cases/{id}/decision` | `CaseRepository.finalize` |

### 3.5 Brand and layout
- Map `assets/design-tokens.json` to CSS variables in `globals.css` and to the Tailwind 4 `@theme`. Map them to shadcn's semantic variables (`--primary` = `brand.primary` `#800000`, `--destructive` = `brand.error`, warning = `brand.warning`, and so on).
- `brand.logoRed` is used only inside the logo, per the guidelines.
- The logo goes in the top bar, and the favicon comes from `assets/favicon.png` (copied into `app/public/`).
- Status colours: rule pass uses success, fail uses error, not verified is grey. Jev passed or uncertain uses the warning colour for uncertain. Route badges: auto uses primary, human uses warning, ask_info uses info.
- The case screen is two columns at 1280 px or wider (chat about 2/3, panel about 1/3, the panel scrolls independently). Below 1280 px the panel stacks above the chat. The PRD targets desktop.
- Accessibility: every form control has a label, errors are linked with `aria-describedby`, the chat log uses `aria-live="polite"`, and focus moves to the first invalid field on a submit error.

---

## 4. Data Structures

- `CaseFormValues`: caseType, orderNumber?, orderItemProductId?, equipmentCategory, modelText, purchaseDate, reasonCategory, description, photo (File). The zod schema is shared with the server, which validates it again.
- `OrderLookupView`: status, orderDate, items, earlierCasesCount, plus the mismatch map computed on the client for live warnings. The server recomputes the mismatches and stores them.
- `CaseDTO`: case header, image findings, rules, judgments (with thresholds), current proposal, superseded proposals, final decision, warnings, messages (`AppUIMessage[]`).

---

## 5. Interface Contracts

The client uses only the endpoints in 000 §6. It never calls OpenRouter and never reads environment variables except `NEXT_PUBLIC_` ones (none are needed).

---

## 6. Technical Decisions

### Scaffold with create-next-app into the existing `app/` folder
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The app starts empty, the course checklist lives in `app/README.md`, and git already exists at the repository root.
**Decision:** The steps in §3.1, with `--disable-git`, `--src-dir`, `--use-npm` and `cacheComponents: false`.
**Rejected alternatives:**
- The Vercel Chatbot template: see 001 §3.1.
- Manual config files: the app README warns against them.
**Consequences:**
- (+) The official, current template with an AGENTS.md.
- (-) README.md must be moved aside temporarily.
**Review trigger:** create-next-app adds README.md to its allowed files.

### shadcn AI Elements patterns with useChat
**Status:** Accepted
**Date:** 2026-12-03
**Context:** We need streaming chat UI quickly without an extra runtime.
**Decision:** See §3.2.
**Consequences:**
- (+) Components owned in the repo, brand tokens applied directly.
- (-) The part-type rendering switch is ours to write and test.
**Review trigger:** The patterns stop supporting AI SDK 7 `UIMessage` parts.

### Cache Components disabled
**Status:** Accepted
**Date:** 2026-12-03
**Context:** The Next 16 default enables Cache Components. Our pages are dynamic reads of local SQLite.
**Decision:** `cacheComponents: false`.
**Review trigger:** Deployment beyond local use.

---

## 7. Diagrams

### Component Diagram

```mermaid
flowchart TD
    Layout[RootLayout + TopBar] --> Form[/ Nowa sprawa/]
    Layout --> Case[/cases/id/]
    Layout --> List[/cases/]
    Layout --> An[/analytics - Phase 2/]
    Form --> CaseForm --> OrderLookup & OrderItemPicker & PhotoDropzone
    CaseForm --> ProcessingSteps
    Case --> CaseChat --> Message[Message pattern + part switch]
    CaseChat --> PromptInput[Prompt Input pattern]
    Message --> ToolPart[Tool pattern]
    Case --> DecisionPanel --> RuleList & JevJudgmentList & ProposalCard & DecisionActions
    DecisionActions --> Confirmation[Confirmation pattern: override form]
```

### Sequence: form submission to case screen (client view)

```mermaid
sequenceDiagram
    actor U as Support agent
    participant F as CaseForm
    participant API as /api
    participant P as /cases/id page
    participant C as CaseChat (useChat)
    U->>F: type order number
    F->>API: GET /api/orders/123 (debounced)
    API-->>F: order + items
    F-->>U: prefill or item picker - yellow warnings on mismatch
    U->>F: submit
    F->>F: zod validate (Polish messages) - block if invalid
    F->>API: POST /api/cases (multipart)
    loop data-status parts
        API-->>F: step running/done
        F-->>U: ProcessingSteps highlight
    end
    API-->>F: data-case {caseId}
    F->>P: router.push(/cases/caseId)
    P-->>C: initial messages = []
    C->>API: kickoff message
    API-->>C: streamed first message
    C-->>U: bubble renders progressively - panel already visible
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Scaffold health | Build | `npm run build`, `npm run typecheck`, `npm run lint` | exit 0, no warnings introduced | — |
| Form validation | Unit (jsdom) | complaint with empty description; future purchase date; no photo; 11 MB file; `.txt` renamed `.jpg` | exact Polish messages from PRD AC-04..07; no request sent | whitespace-only description |
| Order prefill | Unit (jsdom, real API not needed: component given the order view) | single-item order / multi-item order | prefill / picker required | mismatch warning per field |
| Part switch | Unit (jsdom) | UIMessage with text, tool, data-proposal, kickoff metadata | text and tool rendered; kickoff hidden; proposal not in bubble | unknown part type ignored |
| Decision actions | Unit (jsdom) | route human | confirm disabled; override requires ≥10 chars | closed case hides actions |
| E2E flows | E2E (005) | real app, real models | see 005 | — |

The jsdom component tests use data objects, not network mocks. They do not involve OpenRouter, so they stay within the real-endpoint policy.

### Technical acceptance criteria
- TAC-004-01: On the Windows VM, `npm ci && npm run build && npm run start` completes without node-gyp or compiler output, and `GET /` returns 200.
- TAC-004-02: `tsconfig.json` has `strict: true` and `noUncheckedIndexedAccess: true`. `npm run typecheck` passes with zero errors.
- TAC-004-03: The client bundle (`.next/static`) contains no imports of `node:sqlite`, `sharp` or `src/server/**` (build fails on violation via the `server-only` package import in server modules).
- TAC-004-04: All visible UI strings on the four Phase 1 screens are Polish. A Playwright check on the rendered page text finds no English words from a small deny-list ("Submit", "Loading", "Error", "Send").
- TAC-004-05: The primary button background is `#800000` and the logo is rendered in the top bar (asserted by Playwright computed style + screenshot comparison in manual QA).

---

## 9. Verification notes (R1 and T02, 2026-12-04)

- The shadcn AI Elements patterns are composition examples, not installable components. T02 installed their primitives (`message-scroller`, `message`, `bubble`, `input-group`, `attachment`, `dropdown-menu`, `trace`, `code-block`, `collapsible`, `item`). The chat tasks compose Chat, Message, Prompt Input, Tool and Confirmation from the pattern pages in `src/components/chat/` and `src/components/case/`.
- The Message pattern does not render `UIMessage.parts` itself; our part switch (§3.2) does. Markdown uses **Streamdown** (installed).
- `shadcn init` produced style `base-nova`; brand tokens override its CSS variables (§3.5). `TooltipProvider` must wrap the app in `layout.tsx` (T16).
