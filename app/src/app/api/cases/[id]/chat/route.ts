import { randomUUID } from "node:crypto";
import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, toUIMessageStream, validateUIMessages } from "ai";
import { streamChatAgent } from "@/server/ai/chat-agent";
import { checkFirstMessage, streamDecisionAgent } from "@/server/ai/decision-agent";
import { mapProviderError } from "@/server/ai/provider";
import { createChatTools } from "@/server/ai/tools";
import { createCaseRepository } from "@/server/db/case-repository";
import type { ApiError } from "@/shared/api";
import { dataPartSchemas, messageMetadataSchema, type AppUIMessage, type MessageMetadata } from "@/shared/ui-messages";

export const runtime = "nodejs";
export const maxDuration = 120;

const json = (status: number, error: ApiError["error"]) => Response.json({ error } satisfies ApiError, { status });
const MSG_STREAM_ERROR = "Nie udało się wygenerować odpowiedzi. Spróbuj ponownie.";

/** POST /api/cases/[id]/chat (ADR 001 §5.2). Body: `{ message }` – the last message only. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id: caseId } = await ctx.params;

  let body: { message?: AppUIMessage };
  try {
    body = (await request.json()) as { message?: AppUIMessage };
  } catch {
    return json(400, { code: "validation_error", message: "Nieprawidłowe żądanie" });
  }
  const message = body.message;
  if (!message || typeof message !== "object" || message.role !== "user" || !Array.isArray(message.parts)) {
    return json(400, { code: "validation_error", message: "Nieprawidłowa wiadomość" });
  }

  const repo = createCaseRepository();
  const dto = repo.getCaseDTO(caseId);
  if (!dto) return json(404, { code: "case_not_found", message: "Nie znaleziono sprawy" });
  if (dto.status === "closed") return json(409, { code: "case_closed", message: "Sprawa jest już zamknięta" });

  const isKickoff = message.metadata?.kind === "kickoff";
  if (isKickoff && dto.messages.some((m) => m.role === "assistant")) {
    return json(409, { code: "kickoff_exists", message: "Analiza początkowa została już wygenerowana" });
  }

  const tools = createChatTools({ caseId });
  let messages: AppUIMessage[];
  try {
    messages = await validateUIMessages<AppUIMessage>({
      messages: [...dto.messages.filter((m) => m.id !== message.id), message],
      metadataSchema: messageMetadataSchema,
      dataSchemas: dataPartSchemas,
      tools,
    });
  } catch {
    return json(400, { code: "validation_error", message: "Nieprawidłowa wiadomość" });
  }
  const modelMessages = await convertToModelMessages(messages, { tools });

  let hadError = false;
  const onError = (err: unknown): string => {
    hadError = true;
    console.error("chat: stream error:", err instanceof Error ? err.message : err);
    return mapProviderError(err) ?? MSG_STREAM_ERROR;
  };
  const responseId = "msg_" + randomUUID();
  const createdAt = new Date().toISOString();

  const stream = createUIMessageStream<AppUIMessage>({
    originalMessages: messages,
    generateId: () => responseId,
    onError,
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: responseId, messageMetadata: { kind: "normal", createdAt } });
      const result = isKickoff
        ? streamDecisionAgent(dto, modelMessages)
        : streamChatAgent({
            dto,
            messages: modelMessages,
            tools: createChatTools({
              caseId,
              emit: (data) => writer.write({ type: "data-proposal", data }),
            }),
          });
      writer.merge(
        toUIMessageStream<never, AppUIMessage>({
          stream: result.stream as never,
          sendReasoning: false,
          sendStart: false,
          onError,
        }),
      );
    },
    onEnd: ({ messages: all, responseMessage }) => {
      if (hadError || responseMessage.parts.length === 0) return;
      const toStore = all.map((m) => {
        if (!isKickoff || m.id !== responseMessage.id) return m;
        const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
        const metadata: MessageMetadata = { kind: "normal", createdAt, check: checkFirstMessage(text, dto) };
        return { ...m, metadata };
      });
      if (isKickoff) repo.appendMessagesIfNoAssistant(caseId, toStore);
      else repo.appendMessages(caseId, toStore);
    },
  });
  return createUIMessageStreamResponse({ stream });
}
