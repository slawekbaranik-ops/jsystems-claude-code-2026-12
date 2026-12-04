import { z } from "zod";
import {
  caseStatusSchema,
  caseTypeSchema,
  decisionSchema,
  decisionSourceSchema,
  equipmentCategorySchema,
  orderStatusSchema,
  reasonCategorySchema,
} from "./enums";
import { caseFormValuesSchema } from "./form";
import { imageFindingsSchema } from "./image-findings";
import { isoDateSchema } from "./iso-date";
import { evaluatedJudgmentSchema } from "./jev";
import { mismatchSchema } from "./order";
import { proposalSchema } from "./proposal";
import { ruleResultSchema } from "./rules";
import type { AppUIMessage } from "./ui-messages";

export const finalDecisionSchema = z.object({
  decision: decisionSchema,
  decisionSource: decisionSourceSchema,
  overrideReason: z.string().nullable(),
  proposalId: z.string(),
  decidedAt: z.string(),
});
export type FinalDecision = z.infer<typeof finalDecisionSchema>;

/** Messages are validated separately with `validateUIMessages`; here they are only type-asserted. */
const messagesSchema = z.array(z.custom<AppUIMessage>((v) => typeof v === "object" && v !== null));

export const caseDtoSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  businessDate: isoDateSchema,
  caseType: caseTypeSchema,
  status: caseStatusSchema,
  jevStatus: z.enum(["ok", "unavailable"]),
  form: caseFormValuesSchema,
  order: z
    .object({
      id: z.number().int(),
      status: orderStatusSchema,
      orderDate: isoDateSchema,
      customerId: z.number().int(),
    })
    .nullable(),
  product: z.object({
    id: z.number().int().nullable(),
    name: z.string(),
    category: equipmentCategorySchema,
  }),
  customerId: z.number().int().nullable(),
  mismatches: z.array(mismatchSchema),
  warnings: z.array(z.string()),
  photoUrl: z.string(),
  imageAnalysis: z.object({
    modelId: z.string(),
    promptVersion: z.string(),
    findings: imageFindingsSchema,
  }),
  rules: z.array(ruleResultSchema),
  jev: z.object({
    status: z.enum(["ok", "unavailable"]),
    snapshot: z.string().nullable(),
    judgments: z.array(evaluatedJudgmentSchema),
  }),
  currentProposal: proposalSchema,
  supersededProposals: z.array(proposalSchema),
  finalDecision: finalDecisionSchema.nullable(),
  messages: messagesSchema,
});
export type CaseDTO = z.infer<typeof caseDtoSchema>;

/** Row of the case list (PRD AC-49). */
export const caseListRowSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  caseType: caseTypeSchema,
  productName: z.string(),
  reasonCategory: reasonCategorySchema,
  proposedDecision: decisionSchema.nullable(),
  finalDecision: decisionSchema.nullable(),
  decisionSource: decisionSourceSchema.nullable(),
});
export type CaseListRow = z.infer<typeof caseListRowSchema>;
