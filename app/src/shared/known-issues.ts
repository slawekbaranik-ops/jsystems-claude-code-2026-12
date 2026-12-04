import { z } from "zod";
import { knownIssueKindSchema } from "./enums";
import { isoDateSchema } from "./iso-date";

/** One known-issue entry of the product-card index (ADR 002 §3.3). */
export const knownIssueEntrySchema = z.object({
  productId: z.number().int().positive(),
  /** Product card file name, e.g. `nexon-x15.md`. */
  cardFile: z.string().min(1),
  issueId: z.string().min(1),
  kind: knownIssueKindSchema,
  textPl: z.string(),
  batchFrom: isoDateSchema.nullable(),
  batchTo: isoDateSchema.nullable(),
  remedyPl: z.string(),
  /** Policy reference, e.g. `RK-3`. */
  policyRef: z.string(),
});
export type KnownIssueEntry = z.infer<typeof knownIssueEntrySchema>;

export const knownIssuesConfigSchema = z.object({
  version: z.number(),
  entries: z.array(knownIssueEntrySchema),
});
export type KnownIssuesConfig = z.infer<typeof knownIssuesConfigSchema>;
