import { randomUUID } from "node:crypto";
import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, toUIMessageStream, validateUIMessages } from "ai";
import { createAnalyticsTools, streamAnalyticsAgent } from "@/server/ai/analytics-agent";
import { mapProviderError } from "@/server/ai/provider";
import { createAuditLog } from "@/server/db/audit-log";
import {
  analyticsDataSchemas,
  analyticsMetadataSchema,
  analyticsRequestSchema,
  type AnalyticsUIMessage,
} from "@/shared/analytics";
import type { ApiError } from "@/shared/api";

export const runtime = "nodejs";
export const maxDuration = 120;

const json = (status: number, error: ApiError["error"]) => Response.json({ error } satisfies ApiError, { status });
const MSG_STREAM_ERROR = "Nie udało się wygenerować odpowiedzi. Spróbuj ponownie.";

/** POST /api/analytics/chat (ADR 000 §5). Body: `{ sessionId, message }` – the last user message only. */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json(400, { code: "validation_error", message: "Nieprawidłowe żądanie" });
  }
  const parsed = analyticsRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return json(400, { code: "validation_error", message: "Nieprawidłowe żądanie: podaj identyfikator sesji i pytanie (1–2000 znaków)" });
  }
  const { sessionId } = parsed.data;
  const message = {
    ...parsed.data.message,
    metadata: { createdAt: new Date().toISOString(), ...parsed.data.message.metadata },
  } as AnalyticsUIMessage;

  const store = createAuditLog();
  const validationTools = createAnalyticsTools({ sessionId });
  let messages: AnalyticsUIMessage[];
  try {
    messages = await validateUIMessages<AnalyticsUIMessage>({
      messages: [...store.listMessages(sessionId).filter((m) => m.id !== message.id), message],
      metadataSchema: analyticsMetadataSchema,
      dataSchemas: analyticsDataSchemas,
      tools: validationTools,
    });
  } catch {
    return json(400, { code: "validation_error", message: "Nieprawidłowa wiadomość" });
  }
  const modelMessages = await convertToModelMessages(messages, { tools: validationTools });

  let hadError = false;
  const onError = (err: unknown): string => {
    hadError = true;
    console.error("analytics: stream error:", err instanceof Error ? err.message : err);
    return mapProviderError(err) ?? MSG_STREAM_ERROR;
  };
  const responseId = "msg_" + randomUUID();
  const createdAt = new Date().toISOString();

  const stream = createUIMessageStream<AnalyticsUIMessage>({
    originalMessages: messages,
    generateId: () => responseId,
    onError,
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: responseId, messageMetadata: { createdAt } });
      const result = streamAnalyticsAgent({
        messages: modelMessages,
        tools: createAnalyticsTools({
          sessionId,
          emit: (data, toolCallId) => writer.write({ type: "data-sql-result", id: toolCallId, data }),
        }),
      });
      writer.merge(
        toUIMessageStream<never, AnalyticsUIMessage>({
          stream: result.stream as never,
          sendReasoning: false,
          sendStart: false,
          onError,
        }),
      );
    },
    onEnd: ({ messages: all, responseMessage }) => {
      if (hadError || responseMessage.parts.length === 0) return;
      store.appendMessages(sessionId, all);
    },
  });
  return createUIMessageStreamResponse({ stream });
}
