import type { CaseType } from "@/shared/enums";
import {
  thresholdsConfigSchema,
  type EvaluatedJudgment,
  type RawJudgment,
  type ThresholdsConfig,
} from "@/shared/jev";

export interface ThresholdContext {
  caseType: CaseType;
  /** True when rule R6 has status `pass` (a known-issue card entry exists). */
  r6Applicable: boolean;
}

/** Validates a parsed JSON value with the shared schema. Reading the file happens elsewhere. */
export function loadThresholds(json: unknown): ThresholdsConfig {
  return thresholdsConfigSchema.parse(json);
}

function topEntry(probabilities: Record<string, number> | null): { label: string; p: number } | null {
  if (!probabilities) return null;
  let best: { label: string; p: number } | null = null;
  for (const [label, p] of Object.entries(probabilities)) {
    if (best === null || p > best.p) best = { label, p };
  }
  return best;
}

/** ADR 002 §3.5. Pure; inclusive boundaries. */
export function evaluateThresholds(
  raw: RawJudgment[],
  cfg: ThresholdsConfig,
  ctx: ThresholdContext,
): EvaluatedJudgment[] {
  return raw.map((j): EvaluatedJudgment => {
    const used = j.questionKey === "known_issue_match" ? ctx.caseType === "complaint" && ctx.r6Applicable : true;
    const refused = j.refusal !== null;

    if (j.type === "noul") {
      const threshold = cfg.noul[j.questionKey as "known_issue_match" | "user_caused_damage"];
      const p = j.pYes;
      let value: string;
      if (refused) value = "refused";
      else if (p === null) value = "uncertain";
      else if (p >= threshold.yesMin) value = "yes";
      else if (p <= threshold.noMax) value = "no";
      else value = "uncertain";
      const displayPercent = refused || p === null ? null : value === "no" ? 1 - p : p;
      return {
        ...j,
        value,
        probability: p,
        displayPercent,
        threshold,
        passed: value === "yes" || value === "no",
        used,
      };
    }

    const threshold = cfg.choice[j.questionKey as "recommended_decision" | "next_step"];
    const top = topEntry(j.probabilities);
    let value: string;
    if (refused) value = "refused";
    else if (top === null || top.p < threshold.minTop) value = "uncertain";
    else value = top.label;
    return {
      ...j,
      value,
      probability: top?.p ?? null,
      displayPercent: top?.p ?? null,
      threshold,
      passed: value !== "uncertain" && value !== "refused",
      used,
    };
  });
}
