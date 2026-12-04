import { z } from "zod";
import { ruleCodeSchema, ruleStatusSchema, type CaseType, type OrderStatus } from "./enums";
import type { IsoDate } from "./iso-date";
import type { KnownIssueEntry } from "./known-issues";

/**
 * Result of one business rule (ADR 002 §3.2). `summaryPl` is the code-produced display line,
 * e.g. "Dni od zakupu: 15 (limit 14)". `values` keys per rule:
 * - R1 `{ orderId }`
 * - R2 `{ status }`
 * - R3 `{ days, purchaseDate, businessDate }`
 * - R4 `{ days, limit }`
 * - R5 `{ purchaseDate, warrantyEnd, daysPastEnd }`
 * - R6 `{ issueId, kind, text, qualifies, batchLimited, inBatchPeriod, hasCard }`
 * The schema accepts the generic record.
 */
export const ruleResultSchema = z.object({
  code: ruleCodeSchema,
  status: ruleStatusSchema,
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  summaryPl: z.string(),
});
export type RuleResult = z.infer<typeof ruleResultSchema>;

/** Input of `evaluateRules` (pure). */
export interface Facts {
  businessDate: IsoDate;
  caseType: CaseType;
  order: { id: number; status: OrderStatus; orderDate: IsoDate } | null;
  purchaseDate: IsoDate;
  productId: number | null;
  hasCard: boolean;
  knownIssue: KnownIssueEntry | null;
}
