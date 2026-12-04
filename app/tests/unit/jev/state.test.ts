import { describe, expect, it } from "vitest";
import { buildJevState, type BuildJevStateInput } from "@/server/jev/state";
import type { KnownIssueEntry } from "@/shared/known-issues";
import type { RuleResult } from "@/shared/rules";

const rule = (code: RuleResult["code"], status: RuleResult["status"], values: RuleResult["values"] = {}): RuleResult => ({
  code,
  status,
  values,
  summaryPl: "x",
});

const knownIssue: KnownIssueEntry = {
  productId: 1,
  cardFile: "nexon-x15.md",
  issueId: "battery",
  kind: "qualifying",
  textPl: "Znany problem: partie 2025-Q4 i 2026, degradacja baterii od 2025-10-01.",
  batchFrom: "2025-10-01",
  batchTo: null,
  remedyPl: "Wymiana",
  policyRef: "RK-3",
};

function input(over: Partial<BuildJevStateInput> = {}): BuildJevStateInput {
  return {
    caseType: "complaint",
    reasonCategory: "battery issue",
    description: "Laptop wyłącza się nagle.",
    findings: {
      caseType: "complaint",
      findings: {
        shows_device: true,
        device_kind_guess: "laptop",
        damage_visible: false,
        damage_type: "none",
        likely_cause: "unknown",
        cause_confidence: "low",
        description_pl: "Laptop bez uszkodzeń, naklejka 2025-01-02.",
      },
    },
    product: { category: "laptop", name: "Nexon X15", hasCard: true },
    knownIssue,
    ruleResults: [
      rule("R1", "pass"),
      rule("R2", "pass"),
      rule("R3", "pass"),
      rule("R4", "not_applicable"),
      rule("R5", "pass"),
      rule("R6", "pass", { inBatchPeriod: true }),
    ],
    policySummary: ["Gwarancja: 24 miesiące."],
    history: { prior_returns: 0, prior_complaints: 1, prior_same_product: 0, prior_reason_categories: [] },
    ...over,
  };
}

const FORBIDDEN_KEYS = ["date", "purchase_date", "name", "email", "customer_id"];

function walk(v: unknown, visit: (key: string | null, value: unknown) => void, key: string | null = null): void {
  visit(key, v);
  if (Array.isArray(v)) v.forEach((x) => walk(x, visit, null));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
}

describe("buildJevState", () => {
  it("TAC-002-03: no forbidden keys and no ISO dates anywhere", () => {
    const state = buildJevState(input({ description: "Kupiłem 2026-03-04, nie działa." }));
    walk(state, (key, value) => {
      if (key) expect(FORBIDDEN_KEYS).not.toContain(key);
      if (typeof value === "string") expect(value).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    });
    expect(JSON.stringify(state)).toContain("2025-Q4");
    expect((state.product as Record<string, unknown>).model).toBe("Nexon X15");
  });

  it("marks the report untrusted and truncates it to 2,000 chars", () => {
    const state = buildJevState(input({ description: "a".repeat(5000) }));
    expect(state.customer_report.untrusted).toBe(true);
    expect(state.customer_report.text).toHaveLength(2000);
  });

  it("caps the serialized state at 8,000 chars (report first, then photo description)", () => {
    const policy = Array.from({ length: 6 }, () => "p".repeat(900));
    const s1 = buildJevState(input({ description: "a".repeat(2000), policySummary: policy }));
    expect(JSON.stringify(s1).length).toBeLessThanOrEqual(8000);
    const long = "d".repeat(600);
    const base = input({ description: "a".repeat(100), policySummary: Array.from({ length: 6 }, () => "p".repeat(1150)) });
    if (base.findings.caseType === "complaint") base.findings.findings.description_pl = long;
    const s2 = buildJevState(base);
    expect(JSON.stringify(s2).length).toBeLessThanOrEqual(8000);
    expect(s2.customer_report.text).toBe("");
    expect(String(s2.image_findings.description_pl).length).toBeLessThan(600);
  });

  it("maps rule outcomes for a complaint (R4 not applicable -> null)", () => {
    const state = buildJevState(input());
    expect(state.rule_outcomes).toEqual({
      order_verified: true,
      order_completed: true,
      return_window_open: null,
      warranty_active: true,
    });
  });

  it("maps rule outcomes for a return with failures and not_verified", () => {
    const state = buildJevState(
      input({
        caseType: "return",
        ruleResults: [rule("R1", "not_verified"), rule("R2", "not_verified"), rule("R4", "fail"), rule("R5", "not_applicable")],
      }),
    );
    expect(state.rule_outcomes).toEqual({
      order_verified: false,
      order_completed: false,
      return_window_open: false,
      warranty_active: null,
    });
  });

  it("describes a known issue with qualification and batch flags", () => {
    const state = buildJevState(input());
    expect(state.known_issue).toMatchObject({
      present: true,
      qualifies_under_policy: true,
      batch_limited: true,
      in_batch_period: true,
    });
  });

  it("sends known_issue present:false without a card or without an entry", () => {
    expect(buildJevState(input({ product: { category: "laptop", name: "X", hasCard: false } })).known_issue).toEqual({
      present: false,
    });
    expect(buildJevState(input({ knownIssue: null })).known_issue).toEqual({ present: false });
  });
});
