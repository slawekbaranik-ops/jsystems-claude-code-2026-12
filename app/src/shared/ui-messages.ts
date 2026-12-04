// Client-safe: only `import type` from "ai".
import type { UIMessage } from "ai";
import { z } from "zod";
import { caseStatusSchema, decisionSchema, reasonCodeSchema, routeSchema, type Decision } from "./enums";

export const KICKOFF_TEXT = "Rozpocznij analizę sprawy";
export const DISCLAIMER_PL = "To jest propozycja – ostateczną decyzję zatwierdza pracownik.";

export const messageMetadataSchema = z.object({
  kind: z.enum(["kickoff", "normal"]),
  createdAt: z.string(),
  /** Post-check of the first (kickoff) assistant message (ADR 001 §3.4); read by the eval. */
  check: z.object({ hasDecisionLabel: z.boolean(), hasDisclaimer: z.boolean() }).optional(),
});
export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

/** Data-part schemas for `validateUIMessages({ dataSchemas })`. Keys are part names without the `data-` prefix. */
export const dataPartSchemas = {
  status: z.object({
    step: z.enum(["image", "rules", "jev", "saving"]),
    state: z.enum(["running", "done", "error"]),
  }),
  case: z.object({ caseId: z.string(), status: caseStatusSchema }),
  proposal: z.object({
    proposalId: z.string(),
    decision: decisionSchema.nullable(),
    route: routeSchema,
    reasonCodes: z.array(reasonCodeSchema),
  }),
  "sql-result": z.object({
    columns: z.array(z.string()),
    rows: z.array(z.array(z.unknown())),
    truncated: z.boolean(),
    sql: z.string(),
  }),
};

export type AppDataTypes = {
  [K in keyof typeof dataPartSchemas]: z.infer<(typeof dataPartSchemas)[K]>;
};

/** Type-only description of the four chat tools (ADR 001 §3.5). Inputs per ADR; outputs are loose. */
export type AppTools = {
  lookup_order: {
    input: { orderId: number };
    output: unknown;
  };
  lookup_customer_history: {
    input: { customerId: number };
    output: unknown;
  };
  search_product_cards: {
    input: { query: string; productId?: number };
    output: unknown;
  };
  publish_updated_proposal: {
    input: { decision: Decision; reason_pl: string };
    output: unknown;
  };
};

export type AppUIMessage = UIMessage<MessageMetadata, AppDataTypes, AppTools>;
