import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateThresholds, loadThresholds } from "@/server/domain/thresholds";
import type { RawJudgment, ThresholdsConfig } from "@/shared/jev";

const cfg: ThresholdsConfig = {
  version: 1,
  tunedOn: null,
  noul: {
    known_issue_match: { yesMin: 0.7, noMax: 0.3 },
    user_caused_damage: { yesMin: 0.7, noMax: 0.3 },
  },
  choice: { recommended_decision: { minTop: 0.67 }, next_step: { minTop: 0.67 } },
};

const ctx = { caseType: "complaint" as const, r6Applicable: true };

function noul(key: "known_issue_match" | "user_caused_damage", pYes: number | null, refusal: string | null = null): RawJudgment {
  return { questionKey: key, type: "noul", pYes, probabilities: null, confidence: 0.9, refusal };
}
function choice(
  key: "recommended_decision" | "next_step",
  probabilities: Record<string, number> | null,
  refusal: string | null = null,
): RawJudgment {
  return { questionKey: key, type: "choice", pYes: null, probabilities, confidence: 0.9, refusal };
}
const one = (raw: RawJudgment, c = cfg, x = ctx) => evaluateThresholds([raw], c, x)[0]!;

describe("evaluateThresholds noul", () => {
  it("yes at exactly yesMin (inclusive)", () => {
    const r = one(noul("user_caused_damage", 0.7));
    expect(r.value).toBe("yes");
    expect(r.passed).toBe(true);
    expect(r.probability).toBe(0.7);
    expect(r.displayPercent).toBe(0.7);
    expect(r.threshold).toEqual({ yesMin: 0.7, noMax: 0.3 });
  });
  it("no at exactly noMax (inclusive), displayPercent is 1 - pYes", () => {
    const r = one(noul("user_caused_damage", 0.3));
    expect(r.value).toBe("no");
    expect(r.passed).toBe(true);
    expect(r.probability).toBe(0.3);
    expect(r.displayPercent).toBeCloseTo(0.7, 10);
  });
  it("uncertain between the bounds, displayPercent is pYes", () => {
    const r = one(noul("user_caused_damage", 0.5));
    expect(r.value).toBe("uncertain");
    expect(r.passed).toBe(false);
    expect(r.displayPercent).toBe(0.5);
  });
  it("refusal gives refused and not passed", () => {
    const r = one(noul("user_caused_damage", 0.99, "cannot answer"));
    expect(r.value).toBe("refused");
    expect(r.passed).toBe(false);
    expect(r.refusal).toBe("cannot answer");
  });
  it("two configs change the value (TAC-002-04)", () => {
    const strict: ThresholdsConfig = {
      ...cfg,
      noul: { ...cfg.noul, user_caused_damage: { yesMin: 0.8, noMax: 0.3 } },
    };
    expect(one(noul("user_caused_damage", 0.75), cfg).value).toBe("yes");
    expect(one(noul("user_caused_damage", 0.75), strict).value).toBe("uncertain");
  });
});

describe("evaluateThresholds choice", () => {
  it("top label accepted at exactly minTop (inclusive), probabilities untouched", () => {
    const probs = { accept: 0.67, reject: 0.2123456789, partial_refund: 0.1176543211 };
    const r = one(choice("recommended_decision", probs));
    expect(r.value).toBe("accept");
    expect(r.passed).toBe(true);
    expect(r.probability).toBe(0.67);
    expect(r.probabilities).toEqual(probs);
    expect(r.threshold).toEqual({ minTop: 0.67 });
  });
  it("below minTop is uncertain with top probability", () => {
    const r = one(choice("next_step", { decide_automatically: 0.6, send_to_human: 0.3, ask_customer: 0.1 }));
    expect(r.value).toBe("uncertain");
    expect(r.passed).toBe(false);
    expect(r.probability).toBe(0.6);
  });
  it("refusal gives refused", () => {
    const r = one(choice("next_step", { decide_automatically: 0.9 }, "no"));
    expect(r.value).toBe("refused");
    expect(r.passed).toBe(false);
  });
});

describe("evaluateThresholds used", () => {
  const all = [
    noul("known_issue_match", 0.9),
    noul("user_caused_damage", 0.1),
    choice("recommended_decision", { accept: 0.9, reject: 0.1 }),
    choice("next_step", { decide_automatically: 0.9, send_to_human: 0.1 }),
  ];
  const used = (c: { caseType: "return" | "complaint"; r6Applicable: boolean }) =>
    Object.fromEntries(evaluateThresholds(all, cfg, c).map((j) => [j.questionKey, j.used]));

  it("known_issue_match used only for a complaint with R6 pass", () => {
    expect(used({ caseType: "complaint", r6Applicable: true }).known_issue_match).toBe(true);
    expect(used({ caseType: "complaint", r6Applicable: false }).known_issue_match).toBe(false);
    expect(used({ caseType: "return", r6Applicable: true }).known_issue_match).toBe(false);
  });
  it("the other questions are always used", () => {
    const u = used({ caseType: "return", r6Applicable: false });
    expect(u.user_caused_damage && u.recommended_decision && u.next_step).toBe(true);
  });
});

describe("loadThresholds", () => {
  it("parses the committed config file (tuned at RG-2, ADR 005)", () => {
    const json: unknown = JSON.parse(readFileSync("config/decision-thresholds.json", "utf8"));
    const parsed = loadThresholds(json);
    expect(parsed.noul.known_issue_match).toEqual({ yesMin: 0.75, noMax: 0.35 });
    expect(parsed.choice.next_step.minTop).toBe(0.5);
    expect(parsed.tunedOn).toMatchObject({ date: "2026-12-04", caseCount: 38 });
  });
  it("rejects an invalid config", () => {
    expect(() => loadThresholds({ version: 1 })).toThrow();
  });
});
