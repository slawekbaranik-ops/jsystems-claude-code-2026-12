# Brief T02 — Scaffold the Next.js app

Plan: [implementation plan](../plans/hardware-service-decision-copilot-implementation-plan.md) row T02. Sources: [ADR 004 §3.1](../ADR/004-frontend-and-scaffold.md), [ADR 000 §7](../ADR/000-main-architecture.md), [ADR 001 §6](../ADR/001-llm-and-chat.md) (AI SDK v7 names), [ADR 006](../ADR/006-plan-clarifications.md) B-01, B-03.

## Goal / observable outcome
`app/` is a Next.js 16 TypeScript-strict project. `npm run build && npm run start` serves `/` with HTTP 200 on this Windows VM without native compilation. `app/AGENTS.md` lists the verified commands, AI SDK v7 names, B-01 and B-03.

## Editable files
- `app/**` (generated + config), except do not delete `app/README.md` content (restore and merge it, ADR 004 §3.1 step 3)
- root `.env.example`
- root `.gitignore`: add only the line `data/uploads/` (and nothing else)

## Steps (ADR 004 §3.1, follow exactly; PowerShell or Git Bash from the repo root `D:\jsystems-claude-code-2026-12`)
1. `npx create-next-app@latest --help` first; check the flags exist. Move `app/README.md` to the scratch dir, run `npx create-next-app@latest app --ts --app --tailwind --eslint --src-dir --import-alias "@/*" --use-npm --disable-git --no-agent-feedback --yes` (drop a flag only if `--help` shows it does not exist; report it). Restore README: course checklist on top, generated content below.
2. `tsconfig.json`: `strict: true`, add `noUncheckedIndexedAccess: true`.
3. `next.config.ts`: `cacheComponents: false`; no `serverExternalPackages`; no `proxy.ts`.
4. Runtime deps: `ai@^7 @ai-sdk/react@^4 @openrouter/ai-sdk-provider@^3 zod@^4 sharp@^0.35 node-sql-parser@^5 server-only` plus the markdown renderer recommended by the shadcn AI Elements Message pattern (check its page; `streamdown` expected).
5. Dev deps: `vitest@^5 @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom @testing-library/user-event vite-tsconfig-paths @types/node@24 @playwright/test@^1.65`; then `npx playwright install chromium`.
6. `npx shadcn@latest init` (accept defaults, neutral base), then add: button input textarea select label card badge table dialog separator sonner tooltip. Then add AI Elements patterns Chat, Message, Prompt Input, Tool, Confirmation per https://ui.shadcn.com/docs/ai-elements (do not use the legacy `ai-elements` CLI). If a pattern cannot be added by CLI, record that in the report rather than hand-writing large components.
7. Root `.env.example`: all variables from ADR 000 §7 with the example values shown there; `OPENROUTER_API_KEY=` empty.
8. `app/package.json` scripts: `dev`, `build`, `start`, `lint` (`eslint`), `typecheck` (`tsc --noEmit`), `db:seed` (`node scripts/seed.mjs`), `db:migrate` (`node scripts/migrate.mjs`), `test` (`node scripts/test-runner.mjs`). The script files are created by later tasks; that is fine.
9. Extend the generated `app/AGENTS.md` (keep generated content) with a section "Project rules":
   - verified commands (seed, migrate, dev, build, start, typecheck, lint, test) — note seed/migrate/test scripts arrive in T03/T08
   - AI SDK v7 naming rules — copy them from ADR 001 §6
   - "Query Context7 `/vercel/ai` (and `/openrouterteam/ai-sdk-provider`, `/vercel/next.js`) before writing AI SDK / Next code"
   - B-01 real-endpoint rule: integration, eval, E2E and manual tests call the real OpenRouter LLM and Jev; nothing mocks `src/server/ai`, `src/server/jev`, `@openrouter/*` or fetch; the root AGENTS.md "Integration: mock LLM" row does not apply; one command `npm test`
   - B-03: the app reads `../course-materials/exercise-data/` (CSV, loader, kb/) only; no other course-materials folder
   - test photos are in `../assets/example-images/` — use unchanged, never assume what they show (read its README)
   - `src/server/domain/**` stays framework-free (no `next`, `ai`, `@openrouter/*`, `node:sqlite` imports)
   - server modules import `server-only`
10. Default home page may stay as generated (T16 replaces it).

## Verification commands (run each, report output tail and exit code separately)
From `app/`: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, then `npm run start` in the background, `curl -s -o NUL -w "%{http_code}" http://localhost:3000/` → 200, then stop the server. Confirm no node-gyp/compiler output during `npm ci`.

## Forbidden
- `git add`, `git commit`, `git stash`, branch switches
- editing files outside the list
- reading `course-materials/` other than `exercise-data/`
- printing the value of `OPENROUTER_API_KEY`

## Concurrent tasks
None.

## Report format
1. Files created/changed (summary, not full generated content). 2. Each command with exit code and key output. 3. Installed versions of next, react, ai, @ai-sdk/react, @openrouter/ai-sdk-provider, zod, sharp, vitest, @playwright/test, tailwindcss. 4. AI Elements patterns added and how. 5. Any contradiction or deviation.
