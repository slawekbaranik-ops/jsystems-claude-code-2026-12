<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project rules

### Verified commands (run from `app/`)
- `npm run dev` / `npm run build` / `npm run start` — Next.js 16 (port 3000)
- `npm run typecheck` (`tsc --noEmit`), `npm run lint` (`eslint`)
- `npm run db:seed` (`node scripts/seed.mjs`), `npm run db:migrate` (`node scripts/migrate.mjs`) — scripts arrive in T03
- `npm test` (`node scripts/test-runner.mjs`) — the single test command; the runner arrives in T08

### AI SDK v7 naming (ADR 001 §6)
Agents and tutorials still produce v5/v6 code. Use v7 names:
- `instructions`, not `system`
- `onEnd` / `onStepEnd`
- `isStepCount`
- `result.stream`
- `createUIMessageStreamResponse` + `toUIMessageStream` (not the deprecated `toUIMessageStreamResponse`)
- file parts with `mediaType` (not image parts)
- `Output.object` with `generateText` for structured output
- `context`, not `experimental_context`
- `sendReasoning: false` on all UI streams

Query Context7 `/vercel/ai` (and `/openrouterteam/ai-sdk-provider`, `/vercel/next.js`) before writing AI SDK / Next code.

### Tests (ADR 006 B-01)
Integration, eval, E2E and manual tests call the real OpenRouter LLM and Jev. Nothing mocks `src/server/ai`, `src/server/jev`, `@openrouter/*` or fetch. The root AGENTS.md "Integration: mock LLM" row does not apply here. One command: `npm test`.

### Data (ADR 006 B-03)
The app reads `../course-materials/exercise-data/` only (CSV, loader, `kb/`). No other `course-materials/` folder.
Test photos are in `../assets/example-images/`. Use them unchanged and never assume what they show; read its README.

### Architecture
- `src/server/domain/**` stays framework-free: no `next`, `ai`, `@openrouter/*` or `node:sqlite` imports.
- Server modules import `server-only`.
