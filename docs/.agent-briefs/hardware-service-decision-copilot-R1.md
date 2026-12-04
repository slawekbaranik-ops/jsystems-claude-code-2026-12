# Brief R1 — API research (read-only)

Plan row R1, rule B-13 in [ADR 006](../ADR/006-plan-clarifications.md). You only read documentation and the installed packages. **Do not modify any file.**

## Context
The app in `app/` uses these installed packages (read exact versions from `app/package-lock.json`): `ai` (v7), `@ai-sdk/react` (v4), `@openrouter/ai-sdk-provider` (v3), `next` (16), `zod` (4). The installed sources are under `app/node_modules/<pkg>/` (read `dist/*.d.ts` and the package README/docs) — the installed version wins over web pages.

## Questions — answer each with: the exact current name/signature, a minimal TypeScript usage example for the installed version, and a source (file path in node_modules or a URL)
1. **Stream reader** in `ai` v7 to read a UI message stream on the client from a `fetch` response (expected `readUIMessageStream`): exact export name, its input (a `ReadableStream` of what chunk type?), how to turn `response.body` into that input (e.g. a parse helper for SSE/JSON chunks), and how custom `data-*` parts (including **transient** ones) are delivered to the reader. If transient data parts never reach `readUIMessageStream`, say which API exposes them (e.g. `onData` in `useChat`, or parsing chunks directly).
2. **Server stream creation**: `createUIMessageStream` writer API (`writer.write({ type: 'data-status', data, transient: true })`?), `createUIMessageStreamResponse`, and `streamText(...).toUIMessageStream({ originalMessages, generateMessageId, onEnd })` — confirm `onEnd` (or the current name) receives the full updated `messages` for persistence, and whether `sendReasoning` is an option there. Also `validateUIMessages` signature with `dataSchemas`, `metadataSchema`, `tools`; and `convertToModelMessages` (sync or async in v7?).
3. **OpenRouter provider** (`@openrouter/ai-sdk-provider` v3): `createOpenRouter` options for custom headers (`headers`? `extraBody`?), how to send `HTTP-Referer` and `X-OpenRouter-Title`; how to enable usage accounting (`usage: { include: true }`) and where cost appears (`providerMetadata.openrouter.usage.cost`?); how to set provider routing `require_parameters: true`; how to set reasoning effort and exclude reasoning; whether the response model id/snapshot is exposed (`response.modelId`).
4. **Structured output** in `ai` v7: `generateText({ output: Output.object({ schema }) })` → how to read the parsed object (`result.output`?), and how a file part with `mediaType: 'image/jpeg'` and a Buffer is written in a user message.
5. **Tools** in v7: `tool({ description, inputSchema, execute })` names, `stopWhen: isStepCount(5)` exact export, how tool parts are typed in `UIMessage` (`tool-<name>` with `state` values), and how to pass per-request `context` to tools.
6. **useChat** (`@ai-sdk/react` v4): `useChat({ id, messages, transport: new DefaultChatTransport({ api, prepareSendMessagesRequest }) })`, `sendMessage({ text, metadata })`, `status` values, `onData` for data parts, `error` + `regenerate`/retry.
7. **shadcn AI Elements patterns** (https://ui.shadcn.com/docs/ai-elements): which patterns exist (Chat/Conversation, Message, Prompt Input, Tool, Confirmation), how they are added (CLI command), and how the Message pattern renders `UIMessage.parts` (does it expect us to switch over parts ourselves?) and which markdown renderer it uses.

## Output
A markdown report with one section per question, ≤ 1,500 words total. Mark anything you could not verify as **UNVERIFIED**. No speculation presented as fact.
