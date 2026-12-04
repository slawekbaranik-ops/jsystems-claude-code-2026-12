import { z } from "zod";
import { DECISIONS, JEV_NEXT_STEPS, JEV_QUESTION_KEYS, type JevQuestionKey } from "@/shared/enums";
import type { RawJudgment } from "@/shared/jev";

const unit = z.number().min(0).max(1);

const noulAnswer = z.object({ type: z.literal("noul"), noul: unit, confidence: unit.optional() });
const choiceAnswer = z.object({
  type: z.literal("choice"),
  choice: z.string(),
  probabilities: z.record(z.string(), unit),
  confidence: unit.optional(),
});
const refusalAnswer = z.object({ type: z.literal("refusal") });

const usageSchema = z
  .object({
    cost: z.number().optional(),
    cost_details: z.object({ upstream_inference_cost: z.number().optional() }).passthrough().optional(),
  })
  .passthrough();

const bodySchema = z.object({
  id: z.string().optional(),
  model: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
  usage: usageSchema.optional(),
});

const EXPECTED_TYPE: Record<JevQuestionKey, "noul" | "choice"> = {
  known_issue_match: "noul",
  user_caused_damage: "noul",
  recommended_decision: "choice",
  next_step: "choice",
};

const CHOICE_LABELS: Record<string, readonly string[]> = {
  recommended_decision: DECISIONS,
  next_step: JEV_NEXT_STEPS,
};

export type ParsedJev =
  | { ok: true; judgments: RawJudgment[]; snapshot: string; requestId: string | null; costUsd: number | null }
  | { ok: false; reason: string };

/** B-20: BYOK keys report `usage.cost = 0`; use the upstream cost then. */
export function costFromUsage(usage: z.infer<typeof usageSchema> | undefined): number | null {
  if (!usage) return null;
  if (typeof usage.cost === "number" && usage.cost > 0) return usage.cost;
  return usage.cost_details?.upstream_inference_cost ?? null;
}

/** Parses a Jev response body. Any missing or malformed answer makes the whole result unusable (AC-25). */
export function parseJevResponse(body: unknown): ParsedJev {
  const top = bodySchema.safeParse(body);
  if (!top.success) return { ok: false, reason: "malformed_response" };
  const judgments: RawJudgment[] = [];
  for (const key of JEV_QUESTION_KEYS) {
    const expected = EXPECTED_TYPE[key];
    const raw = top.data.answers[key];
    if (raw === undefined) return { ok: false, reason: `missing_answer:${key}` };
    if (refusalAnswer.safeParse(raw).success) {
      judgments.push({
        questionKey: key,
        type: expected,
        pYes: null,
        probabilities: null,
        confidence: null,
        refusal: "refused",
      });
      continue;
    }
    if (expected === "noul") {
      const a = noulAnswer.safeParse(raw);
      if (!a.success) return { ok: false, reason: `malformed_answer:${key}` };
      judgments.push({
        questionKey: key,
        type: "noul",
        pYes: a.data.noul,
        probabilities: null,
        confidence: a.data.confidence ?? null,
        refusal: null,
      });
    } else {
      const a = choiceAnswer.safeParse(raw);
      if (!a.success) return { ok: false, reason: `malformed_answer:${key}` };
      const allowed = CHOICE_LABELS[key] ?? [];
      // An unknown top label (or unknown distribution key) would otherwise reach routing as a bogus decision.
      if (!allowed.includes(a.data.choice) || !Object.keys(a.data.probabilities).every((k) => allowed.includes(k))) {
        return { ok: false, reason: `malformed_answer:${key}` };
      }
      judgments.push({
        questionKey: key,
        type: "choice",
        pYes: null,
        probabilities: a.data.probabilities,
        confidence: a.data.confidence ?? null,
        refusal: null,
      });
    }
  }
  return {
    ok: true,
    judgments,
    snapshot: top.data.model,
    requestId: top.data.id ?? null,
    costUsd: costFromUsage(top.data.usage),
  };
}
