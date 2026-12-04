// Client-safe: only `import type` from "ai".
import type { UIMessage } from "ai";
import { z } from "zod";
import { dataPartSchemas } from "./ui-messages";

/** One user question allows 1 + 2 corrections (ADR 003 §3.6, PRD AC-62). */
export const RUN_SQL_MAX_ATTEMPTS = 3;
export const RUN_SQL_MODEL_ROWS = 50;

export const runSqlInputSchema = z.object({
  sql: z.string().min(1).max(5000),
  purpose: z.string().max(300),
});
export type RunSqlInput = z.infer<typeof runSqlInputSchema>;

export type SqlResultData = z.infer<(typeof dataPartSchemas)["sql-result"]>;

export type RunSqlOutput =
  | { columns: string[]; rows: unknown[][]; rowCount: number; truncated: boolean; rowLimit: number; sql: string }
  | { error: string; code: "rejected" | "error" | "timeout"; attemptsLeft: number }
  | { error: "attempt_limit_reached"; lastError: string };

export const analyticsMetadataSchema = z.object({ createdAt: z.string().optional() });
export type AnalyticsMetadata = z.infer<typeof analyticsMetadataSchema>;

/** Data-part schemas for `validateUIMessages` (reuses the shared `sql-result` part). */
export const analyticsDataSchemas = { "sql-result": dataPartSchemas["sql-result"] };
export type AnalyticsDataTypes = { "sql-result": SqlResultData };

export type AnalyticsTools = {
  run_sql: { input: RunSqlInput; output: RunSqlOutput };
};

export type AnalyticsUIMessage = UIMessage<AnalyticsMetadata, AnalyticsDataTypes, AnalyticsTools>;

/** The user message the client sends: one text part. */
export const analyticsUserMessageSchema = z.object({
  id: z.string().min(1).max(200),
  role: z.literal("user"),
  parts: z.array(z.object({ type: z.literal("text"), text: z.string().trim().min(1).max(2000) })).length(1),
  metadata: analyticsMetadataSchema.optional(),
});

/** Body of `POST /api/analytics/chat` (ADR 000 §5). */
export const analyticsRequestSchema = z.object({
  sessionId: z.uuid(),
  message: analyticsUserMessageSchema,
});
export type AnalyticsRequest = z.infer<typeof analyticsRequestSchema>;
