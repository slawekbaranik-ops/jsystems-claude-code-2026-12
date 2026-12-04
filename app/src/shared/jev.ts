import { z } from "zod";
import { jevQuestionKeySchema } from "./enums";
import { isoDateSchema } from "./iso-date";

const unit = z.number().min(0).max(1);

/**
 * Raw judgment from Jev. `noul` questions carry `pYes`; `choice` questions carry `probabilities`.
 */
export const rawJudgmentSchema = z.object({
  questionKey: jevQuestionKeySchema,
  type: z.enum(["noul", "choice"]),
  pYes: unit.nullable(),
  probabilities: z.record(z.string(), unit).nullable(),
  confidence: unit.nullable(),
  refusal: z.string().nullable(),
});
export type RawJudgment = z.infer<typeof rawJudgmentSchema>;

const noulThresholdSchema = z
  .object({ yesMin: unit, noMax: unit })
  .refine((t) => t.noMax < t.yesMin, { error: "noMax musi być mniejsze niż yesMin" });
const choiceThresholdSchema = z.object({ minTop: unit });

export const thresholdsConfigSchema = z.object({
  version: z.number(),
  tunedOn: z
    .object({ runId: z.string(), date: isoDateSchema, caseCount: z.number().int().min(0) })
    .nullable(),
  noul: z.object({
    known_issue_match: noulThresholdSchema,
    user_caused_damage: noulThresholdSchema,
  }),
  choice: z.object({
    recommended_decision: choiceThresholdSchema,
    next_step: choiceThresholdSchema,
  }),
});
export type ThresholdsConfig = z.infer<typeof thresholdsConfigSchema>;

export const evaluatedJudgmentSchema = rawJudgmentSchema.extend({
  /** `yes` / `no` / `uncertain` / `refused` for noul questions; the winning choice label for choice questions. */
  value: z.string(),
  /** noul: P(yes); choice: top probability. */
  probability: z.number().nullable(),
  /** noul "no" is shown as 1 - P(yes). */
  displayPercent: z.number().nullable(),
  threshold: z.union([z.object({ yesMin: unit, noMax: unit }), choiceThresholdSchema]),
  passed: z.boolean(),
  used: z.boolean(),
});
export type EvaluatedJudgment = z.infer<typeof evaluatedJudgmentSchema>;

export const jevOutcomeSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    judgments: z.array(evaluatedJudgmentSchema),
    snapshot: z.string(),
    requestId: z.string().nullable(),
    costUsd: z.number().nullable(),
    latencyMs: z.number(),
  }),
  z.object({ status: z.literal("unavailable"), reason: z.string() }),
]);
export type JevOutcome = z.infer<typeof jevOutcomeSchema>;
