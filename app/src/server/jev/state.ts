import type { CaseType } from "@/shared/enums";
import type { ImageFindings } from "@/shared/image-findings";
import type { KnownIssueEntry } from "@/shared/known-issues";
import type { RuleResult } from "@/shared/rules";

export const MAX_REPORT_CHARS = 2000;
export const MAX_STATE_CHARS = 8000;

export interface BuildJevStateInput {
  caseType: CaseType;
  reasonCategory: string;
  description: string;
  findings: ImageFindings;
  product: { category: string; name: string; hasCard: boolean };
  knownIssue: KnownIssueEntry | null;
  ruleResults: RuleResult[];
  policySummary: string[];
  history: {
    prior_returns: number;
    prior_complaints: number;
    prior_same_product: number;
    prior_reason_categories: string[];
  };
}

export interface JevState extends Record<string, unknown> {
  customer_report: { untrusted: true; text: string };
  image_findings: Record<string, unknown>;
}

const ISO_DATE = /\d{4}-\d{2}-\d{2}/g;
const stripDates = (s: string) => s.replace(ISO_DATE, "").replace(/ {2,}/g, " ").trim();

function stripDatesDeep<T>(v: T): T {
  if (typeof v === "string") return stripDates(v) as T;
  if (Array.isArray(v)) return v.map(stripDatesDeep) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripDatesDeep(x)])) as T;
  }
  return v;
}

function ruleOutcome(rules: RuleResult[], code: RuleResult["code"]): boolean | null {
  const r = rules.find((x) => x.code === code);
  if (!r) return null;
  if (r.status === "pass") return true;
  if (r.status === "fail") return false;
  return null;
}

/**
 * Builds the compact Jev state (ADR 002 §4.1). No personal data and no calendar dates (TAC-002-03).
 * Deviation from the ADR sketch: `product.name` is sent as `product.model` because TAC-002-03 forbids a `name` key.
 * The serialized state is capped at 8,000 characters (report text first, then the photo description).
 */
export function buildJevState(input: BuildJevStateInput): JevState {
  const { findings, knownIssue, product, ruleResults } = input;
  const r6 = ruleResults.find((r) => r.code === "R6");
  const known =
    knownIssue && product.hasCard
      ? {
          present: true,
          text: stripDates(knownIssue.textPl),
          qualifies_under_policy: knownIssue.kind === "qualifying",
          batch_limited: knownIssue.batchFrom !== null || knownIssue.batchTo !== null,
          in_batch_period: typeof r6?.values.inBatchPeriod === "boolean" ? r6.values.inBatchPeriod : true,
        }
      : { present: false };

  const state: JevState = {
    case_type: input.caseType,
    reason_category: input.reasonCategory,
    customer_report: { untrusted: true, text: stripDates(input.description.slice(0, MAX_REPORT_CHARS)) },
    image_findings: stripDatesDeep({ ...(findings.findings as Record<string, unknown>) }),
    product: { category: product.category, model: product.name, has_card: product.hasCard },
    known_issue: known,
    rule_outcomes: {
      order_verified: ruleOutcome(ruleResults, "R1") === true,
      order_completed: ruleOutcome(ruleResults, "R2") === true,
      return_window_open: input.caseType === "return" ? ruleOutcome(ruleResults, "R4") : null,
      warranty_active: input.caseType === "complaint" ? ruleOutcome(ruleResults, "R5") : null,
    },
    policy_summary: input.policySummary.map(stripDates),
    customer_history: stripDatesDeep({ ...input.history }),
  };

  shrinkToFit(state);
  return state;
}

function shrinkToFit(state: JevState): void {
  const size = () => JSON.stringify(state).length;
  let over = size() - MAX_STATE_CHARS;
  if (over <= 0) return;
  const report = state.customer_report;
  report.text = report.text.slice(0, Math.max(0, report.text.length - over));
  over = size() - MAX_STATE_CHARS;
  if (over <= 0) return;
  const desc = state.image_findings.description_pl;
  if (typeof desc === "string") {
    state.image_findings.description_pl = desc.slice(0, Math.max(0, desc.length - over));
  }
}
