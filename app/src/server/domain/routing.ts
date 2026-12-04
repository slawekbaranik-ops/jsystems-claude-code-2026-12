import {
  DECISIONS,
  JEV_QUESTION_KEYS,
  lowConfidenceCode,
  type CaseType,
  type Decision,
  type JevQuestionKey,
  type ReasonCode,
  type RuleCode,
} from "@/shared/enums";
import type { ImageFindings } from "@/shared/image-findings";
import type { EvaluatedJudgment } from "@/shared/jev";
import type { RoutingResult } from "@/shared/proposal";
import type { RuleResult } from "@/shared/rules";

export interface RoutingInput {
  caseType: CaseType;
  rules: RuleResult[];
  findings: ImageFindings;
  jev: { status: "ok"; judgments: EvaluatedJudgment[] } | { status: "unavailable" };
  /** From the chat tool `publish_updated_proposal`. Replaces Jev's recommended decision in steps 14-16 only. */
  requestedDecision?: Decision;
}

function result(
  decision: Decision | null,
  routeValue: RoutingResult["route"],
  reasonCodes: ReasonCode[],
  hardRule = false,
): RoutingResult {
  return { decision, route: routeValue, reasonCodes, hardRule };
}

function isDecision(v: string | undefined): v is Decision {
  return v !== undefined && (DECISIONS as readonly string[]).includes(v);
}

/** Top label of a choice judgment, even when below the threshold; null when refused or absent. */
function topLabel(j: EvaluatedJudgment | undefined): string | null {
  if (!j || j.refusal !== null || j.value === "refused" || !j.probabilities) return null;
  let best: string | null = null;
  let bestP = -1;
  for (const [label, p] of Object.entries(j.probabilities)) {
    if (p > bestP) {
      best = label;
      bestP = p;
    }
  }
  return best;
}

/** ADR 002 §3.6 with ADR 006 B-04. Pure; first matching step wins. */
export function route(input: RoutingInput): RoutingResult {
  const { caseType, findings } = input;
  const isReturn = caseType === "return";
  const isComplaint = caseType === "complaint";
  const rule = (code: RuleCode): RuleResult | undefined => input.rules.find((r) => r.code === code);
  const status = (code: RuleCode) => rule(code)?.status;

  // 1-2: suggested rejects, human decides.
  if (status("R2") === "fail") return result("reject", "human", ["ORDER_NOT_COMPLETED"]);
  if (isReturn && status("R4") === "fail") return result("reject", "human", ["RETURN_WINDOW_CLOSED"]);
  // 3: hard rule.
  if (isComplaint && status("R5") === "fail") return result("reject", "auto", ["WARRANTY_EXPIRED"], true);
  // 4
  if (findings.findings.shows_device === false) return result(null, "ask_info", ["IMAGE_NOT_DEVICE"]);
  // 4a (PRD §8, B-22): a return photo that does not show the condition clearly, with no visible signs of use.
  if (
    findings.caseType === "return" &&
    (findings.findings.resellable_as_new === "cannot_tell" || findings.findings.looks_complete === "cannot_tell") &&
    !findings.findings.signs_of_use
  ) {
    return result(null, "ask_info", ["IMAGE_CONDITION_UNCLEAR"]);
  }
  // 5
  if (input.jev.status === "unavailable") return result(null, "human", ["JEV_UNAVAILABLE"]);

  const judgments = input.jev.judgments;
  const get = (key: JevQuestionKey) => judgments.find((j) => j.questionKey === key);
  const kim = get("known_issue_match");
  const ucd = get("user_caused_damage");
  const rec = get("recommended_decision");
  const next = get("next_step");

  // 6
  const failing = JEV_QUESTION_KEYS.filter((k) => {
    const j = get(k);
    return j !== undefined && j.used && !j.passed;
  });
  if (failing.length > 0) {
    const label = topLabel(rec);
    return result(isDecision(label ?? undefined) ? (label as Decision) : null, "human", failing.map(lowConfidenceCode));
  }

  const r6 = rule("R6");
  const r6Pass = r6?.status === "pass";
  const r6Qualifies = r6Pass && r6?.values.qualifies === true;
  const r6NotQualifying = r6Pass && r6?.values.qualifies === false && r6?.values.kind !== "note";
  const kimYes = kim?.value === "yes";
  const ucdValue = ucd?.value;
  const inBatch = r6?.values.inBatchPeriod;

  if (isComplaint) {
    // 7
    if (ucdValue === "yes" && !(r6Qualifies && kimYes)) {
      return result("reject", "auto", ["USER_DAMAGE_NOT_COVERED"], true);
    }
    // 8
    if (r6NotQualifying && kimYes) return result("reject", "auto", ["KNOWN_ISSUE_NOT_COVERED"], true);
  }

  // Steps 9 and 11 yield a candidate that goes through the step-14 conflict check (B-04).
  let candidate: { decision: Decision; code: ReasonCode } | null = null;
  if (isComplaint && r6Qualifies && kimYes) {
    if (inBatch !== false && ucdValue === "no") {
      candidate = { decision: "accept", code: "KNOWN_ISSUE_QUALIFIES" };
    } else if (inBatch !== false && ucdValue === "yes") {
      // ADR 006 B-19: qualifying defect vs user damage is a conflict; a person decides.
      return result(null, "human", ["CONFLICT_RULES_JEV"]);
    } else if (inBatch === false) {
      // 10
      return result(null, "human", ["KNOWN_ISSUE_OUTSIDE_BATCH"]);
    }
  }
  if (isReturn && status("R4") === "pass" && findings.caseType === "return") {
    const f = findings.findings;
    // 11
    if (
      !f.signs_of_use &&
      f.resellable_as_new === "yes" &&
      f.looks_complete === "yes" &&
      f.original_box_visible === true
    ) {
      candidate = { decision: "accept", code: "RETURN_CONDITIONS_MET" };
    } else if (f.signs_of_use || f.resellable_as_new === "no") {
      // 12
      const decision: Decision = f.signs_of_use && f.resellable_as_new !== "no" ? "partial_refund" : "reject";
      return result(decision, "human", ["RETURN_SIGNS_OF_USE"]);
    } else if (f.looks_complete === "no" || f.original_box_visible === false) {
      // 12a (B-24, ZW-3)
      return result("reject", "human", ["RETURN_INCOMPLETE"]);
    }
  }

  // Effective recommendation for steps 14-16: the chat agent's request replaces Jev's accepted label.
  const jevLabel = rec?.passed ? rec.value : undefined;
  const requested = input.requestedDecision;
  const effective: string | undefined = requested ?? jevLabel;

  if (candidate) {
    // B-23: a chat-requested decision that differs from the rule candidate is never auto.
    if (requested !== undefined && requested !== candidate.decision) {
      return result(requested, "human", ["REQUESTED_DIFFERS_FROM_JEV"]);
    }
    // 14
    if (effective !== candidate.decision) return result(candidate.decision, "human", ["CONFLICT_RULES_JEV"]);
    return result(candidate.decision, "auto", [candidate.code]);
  }

  // 13
  if (next?.value === "ask_customer") return result(null, "ask_info", ["NEED_INFO"]);
  // 15
  if (effective === "partial_refund") return result("partial_refund", "human", ["PARTIAL_REFUND_HUMAN_ONLY"]);
  // 16 (B-23: a requested decision that differs from Jev's accepted label needs a person)
  if (requested !== undefined && requested !== jevLabel) {
    return result(requested, "human", ["REQUESTED_DIFFERS_FROM_JEV"]);
  }
  const decision = isDecision(effective) ? effective : null;
  return result(decision, next?.value === "decide_automatically" ? "auto" : "human", ["JEV_RECOMMENDATION"]);
}
