import { z } from "zod";

/** Model output schema for complaint photos (ADR 001 §3.3). Flat, all fields required (structured outputs). */
export const DAMAGE_TYPES = [
  "none",
  "crack",
  "dent",
  "scratch",
  "liquid",
  "burn",
  "broken_part",
  "screen_defect",
  "other",
] as const;
export const LIKELY_CAUSES = ["user", "transport", "manufacturing", "unknown"] as const;
export const CONFIDENCE_LEVELS = ["low", "medium", "high"] as const;
export const YES_NO_CANNOT_TELL = ["yes", "no", "cannot_tell"] as const;

export const complaintFindingsSchema = z.object({
  shows_device: z.boolean(),
  device_kind_guess: z.string(),
  damage_visible: z.boolean(),
  damage_type: z.enum(DAMAGE_TYPES),
  likely_cause: z.enum(LIKELY_CAUSES),
  cause_confidence: z.enum(CONFIDENCE_LEVELS),
  description_pl: z.string().max(600),
});
export type ComplaintFindings = z.infer<typeof complaintFindingsSchema>;

/** Model output schema for return photos (ADR 001 §3.3). */
export const returnFindingsSchema = z.object({
  shows_device: z.boolean(),
  signs_of_use: z.boolean(),
  signs_of_use_details: z.string(),
  looks_complete: z.enum(YES_NO_CANNOT_TELL),
  original_box_visible: z.boolean(),
  resellable_as_new: z.enum(YES_NO_CANNOT_TELL),
  description_pl: z.string().max(600),
});
export type ReturnFindings = z.infer<typeof returnFindingsSchema>;

/** Stored/DTO form: discriminated by case type (the model schemas themselves have no discriminator). */
export const imageFindingsSchema = z.discriminatedUnion("caseType", [
  z.object({ caseType: z.literal("complaint"), findings: complaintFindingsSchema }),
  z.object({ caseType: z.literal("return"), findings: returnFindingsSchema }),
]);
export type ImageFindings = z.infer<typeof imageFindingsSchema>;
