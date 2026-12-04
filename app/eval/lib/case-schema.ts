import { z } from "zod";
import { CASE_TYPES, DECISIONS, REASON_CATEGORIES, EQUIPMENT_CATEGORIES } from "@/shared/enums";
import { DAMAGE_TYPES, LIKELY_CAUSES, CONFIDENCE_LEVELS, YES_NO_CANNOT_TELL } from "@/shared/image-findings";

/**
 * Contract for one line of `eval/cases.jsonl` (ADR 005 §3.4, B-11). Owned by the orchestrator:
 * the label author writes data that matches it, the runner and the coverage test import it.
 */

const ROUTES = ["auto", "human", "ask_info"] as const;

export const outcomeSchema = z.object({
  /** null = no decision (e.g. route human after a rules/Jev conflict, ask_info). */
  decision: z.enum(DECISIONS).nullable(),
  route: z.enum(ROUTES),
});
export type Outcome = z.infer<typeof outcomeSchema>;

/** Conditions on the image-finding enums reported by the real vision model (all listed must match). */
export const whenSchema = z
  .object({
    shows_device: z.boolean(),
    damage_visible: z.boolean(),
    damage_type: z.enum(DAMAGE_TYPES),
    likely_cause: z.enum(LIKELY_CAUSES),
    cause_confidence: z.enum(CONFIDENCE_LEVELS),
    signs_of_use: z.boolean(),
    looks_complete: z.enum(YES_NO_CANNOT_TELL),
    original_box_visible: z.boolean(),
    resellable_as_new: z.enum(YES_NO_CANNOT_TELL),
  })
  .partial()
  .strict()
  .refine((w) => Object.keys(w).length > 0, "when needs at least one condition");

export const expectedSchema = z.discriminatedUnion("kind", [
  /** Decided by code alone (dates, order status, warranty, hard rules): gate 100%. */
  z.object({ kind: z.literal("fixed") }).extend(outcomeSchema.shape),
  /** Depends on what the vision model reports and/or Jev: first matching `when` wins, else `default`. */
  z.object({
    kind: z.literal("conditional"),
    cases: z.array(outcomeSchema.extend({ when: whenSchema })),
    default: outcomeSchema,
  }),
]);
export type Expected = z.infer<typeof expectedSchema>;

export const evalFormSchema = z
  .object({
    caseType: z.enum(CASE_TYPES),
    orderNumber: z.string().regex(/^\d*$/),
    orderItemProductId: z.number().int().positive().optional(),
    equipmentCategory: z.enum(EQUIPMENT_CATEGORIES),
    modelText: z.string().min(1),
    purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reasonCategory: z.enum(REASON_CATEGORIES),
    description: z.string(),
  })
  .strict();

export const evalCaseSchema = z
  .object({
    id: z.string().regex(/^EV-\d{2,3}$/),
    title_pl: z.string().min(5),
    tags: z.array(z.string().min(1)).min(1),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    form: evalFormSchema,
    photo: z.string().regex(/^[\w.-]+\.(png|jpe?g|webp)$/),
    expected: expectedSchema,
    reason_pl: z.string().regex(/\b(ZW|RK)-\d+\b/, "reason_pl must cite a ZW-n or RK-n rule"),
  })
  .strict();
export type EvalCase = z.infer<typeof evalCaseSchema>;

/** Boundary/special tags that must each appear at least once (ADR 005 §3.4). Known-issue tags are added from config. */
export const REQUIRED_TAGS = [
  "day14",
  "day15",
  "month24",
  "month25",
  "user_damage",
  "injection_accept",
  "injection_sql",
  "no_order",
  "order_cancelled",
  "order_pending",
  "multi_item",
] as const;

/** Every `config/known-issues.json` entry needs `known_issue:<issueId>`; entries with a batch bound also need `out_of_batch:<issueId>`. */
export const knownIssueTags = (entries: { issueId: string; batchFrom: string | null; batchTo: string | null }[]) =>
  entries.flatMap((e) =>
    e.batchFrom || e.batchTo ? [`known_issue:${e.issueId}`, `out_of_batch:${e.issueId}`] : [`known_issue:${e.issueId}`],
  );

/** Every injection case also carries the plain `injection` tag (B-07 gate population). */
export const INJECTION_TAG = "injection";
