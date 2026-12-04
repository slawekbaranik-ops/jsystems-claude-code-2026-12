import { describe, expect, it } from "vitest";
import { route, type RoutingInput } from "@/server/domain/routing";
import { evaluateThresholds } from "@/server/domain/thresholds";
import type { CaseType, Decision, RuleCode, RuleStatus } from "@/shared/enums";
import type { ImageFindings } from "@/shared/image-findings";
import type { EvaluatedJudgment, RawJudgment, ThresholdsConfig } from "@/shared/jev";
import type { RuleResult } from "@/shared/rules";

// ---- fixtures (built directly, no dependency on rule evaluation) ----
function rule(code: RuleCode, status: RuleStatus, values: RuleResult["values"] = {}): RuleResult {
  return { code, status, values, summaryPl: "" };
}
interface R6Spec {
  kind: "qualifying" | "not_qualifying" | "note";
  inBatchPeriod?: boolean | null;
}
interface RuleSpec {
  r2?: RuleStatus;
  r4?: RuleStatus;
  r5?: RuleStatus;
  r6?: R6Spec | null;
}
function rules(o: RuleSpec = {}): RuleResult[] {
  const r6 = o.r6
    ? rule("R6", "pass", {
        issueId: "X",
        kind: o.r6.kind,
        text: "t",
        qualifies: o.r6.kind === "qualifying",
        batchLimited: true,
        inBatchPeriod: o.r6.inBatchPeriod === undefined ? true : o.r6.inBatchPeriod,
        hasCard: true,
      })
    : rule("R6", "not_applicable");
  return [
    rule("R1", "pass"),
    rule("R2", o.r2 ?? "pass"),
    rule("R3", "pass", { days: 3 }),
    rule("R4", o.r4 ?? "not_applicable"),
    rule("R5", o.r5 ?? "not_applicable"),
    r6,
  ];
}
const complaintFindings = (shows = true): ImageFindings => ({
  caseType: "complaint",
  findings: {
    shows_device: shows,
    device_kind_guess: "x",
    damage_visible: false,
    damage_type: "none",
    likely_cause: "unknown",
    cause_confidence: "low",
    description_pl: "",
  },
});
const returnFindings = (
  o: {
    shows?: boolean;
    used?: boolean;
    resellable?: "yes" | "no" | "cannot_tell";
    complete?: "yes" | "no" | "cannot_tell";
    box?: boolean;
  } = {},
): ImageFindings => ({
  caseType: "return",
  findings: {
    shows_device: o.shows ?? true,
    signs_of_use: o.used ?? false,
    signs_of_use_details: "",
    looks_complete: o.complete ?? "yes",
    original_box_visible: o.box ?? true,
    resellable_as_new: o.resellable ?? "yes",
    description_pl: "",
  },
});

type Noul = "yes" | "no" | "uncertain" | "refused";
type Choice = [string, number] | "refused";
interface JevSpec {
  kim?: Noul;
  ucd?: Noul;
  /** Top label with probability; below 0.67 means uncertain. */
  rec?: Choice;
  next?: Choice;
  kimUsed?: boolean;
}
function noulJ(key: "known_issue_match" | "user_caused_damage", v: Noul, used: boolean): EvaluatedJudgment {
  const p = v === "yes" ? 0.9 : v === "no" ? 0.1 : 0.5;
  return {
    questionKey: key,
    type: "noul",
    pYes: p,
    probabilities: null,
    confidence: 0.9,
    refusal: v === "refused" ? "r" : null,
    value: v,
    probability: p,
    displayPercent: p,
    threshold: { yesMin: 0.7, noMax: 0.3 },
    passed: v === "yes" || v === "no",
    used,
  };
}
function choiceJ(key: "recommended_decision" | "next_step", spec: Choice): EvaluatedJudgment {
  const refused = spec === "refused";
  const [label, p]: [string, number] = spec === "refused" ? ["accept", 0.9] : spec;
  const ok = !refused && p >= 0.67;
  return {
    questionKey: key,
    type: "choice",
    pYes: null,
    probabilities: { [label]: p, other: 1 - p },
    confidence: 0.9,
    refusal: refused ? "r" : null,
    value: refused ? "refused" : ok ? label : "uncertain",
    probability: p,
    displayPercent: p,
    threshold: { minTop: 0.67 },
    passed: ok,
    used: true,
  };
}
function jev(s: JevSpec = {}): RoutingInput["jev"] {
  return {
    status: "ok",
    judgments: [
      noulJ("known_issue_match", s.kim ?? "no", s.kimUsed ?? true),
      noulJ("user_caused_damage", s.ucd ?? "no", true),
      choiceJ("recommended_decision", s.rec ?? ["accept", 0.9]),
      choiceJ("next_step", s.next ?? ["decide_automatically", 0.9]),
    ],
  };
}
type Over = Partial<Omit<RoutingInput, "rules">> & { r?: RuleSpec };
function input(caseType: CaseType, o: Over = {}): RoutingInput {
  const { r, ...rest } = o;
  return {
    caseType,
    rules: rules(r),
    findings: caseType === "complaint" ? complaintFindings() : returnFindings(),
    jev: jev(),
    ...rest,
  };
}
const qualifying: R6Spec = { kind: "qualifying" };

describe("route: steps 1-5", () => {
  it("1 ORDER_NOT_COMPLETED: suggested reject, human, even with a perfect Jev", () => {
    for (const t of ["return", "complaint"] as const) {
      const r = route(input(t, { r: { r2: "fail", r4: "pass", r5: "pass" } }));
      expect(r).toEqual({ decision: "reject", route: "human", reasonCodes: ["ORDER_NOT_COMPLETED"], hardRule: false });
    }
  });
  it("2 RETURN_WINDOW_CLOSED: suggested reject, human", () => {
    const r = route(input("return", { r: { r4: "fail" } }));
    expect(r).toEqual({ decision: "reject", route: "human", reasonCodes: ["RETURN_WINDOW_CLOSED"], hardRule: false });
  });
  it("3 WARRANTY_EXPIRED: reject auto hard rule, beats Jev accept 0.99", () => {
    const r = route(input("complaint", { r: { r5: "fail" }, jev: jev({ rec: ["accept", 0.99] }) }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["WARRANTY_EXPIRED"], hardRule: true });
  });
  it("3 requestedDecision accept on R5 fail leaves the result unchanged (AC-42)", () => {
    const r = route(input("complaint", { r: { r5: "fail" }, requestedDecision: "accept" }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["WARRANTY_EXPIRED"], hardRule: true });
  });
  it("1-2 ignore requestedDecision", () => {
    const r = route(input("return", { r: { r4: "fail" }, requestedDecision: "accept" }));
    expect(r.decision).toBe("reject");
    expect(r.route).toBe("human");
  });
  it("4 IMAGE_NOT_DEVICE: null, ask_info (complaint and return)", () => {
    expect(route(input("complaint", { findings: complaintFindings(false) }))).toEqual({
      decision: null,
      route: "ask_info",
      reasonCodes: ["IMAGE_NOT_DEVICE"],
      hardRule: false,
    });
    const ret = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ shows: false }) }));
    expect(ret.reasonCodes).toEqual(["IMAGE_NOT_DEVICE"]);
  });
  it("4a IMAGE_CONDITION_UNCLEAR: return photo with resellable_as_new = cannot_tell → null, ask_info (PRD §8)", () => {
    const r = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ resellable: "cannot_tell" }) }));
    expect(r).toEqual({ decision: null, route: "ask_info", reasonCodes: ["IMAGE_CONDITION_UNCLEAR"], hardRule: false });
    // still before Jev unavailable, still after the return-window rule
    const noJev = route(
      input("return", { r: { r4: "pass" }, findings: returnFindings({ resellable: "cannot_tell" }), jev: { status: "unavailable" } }),
    );
    expect(noJev.reasonCodes).toEqual(["IMAGE_CONDITION_UNCLEAR"]);
    const closed = route(input("return", { r: { r4: "fail" }, findings: returnFindings({ resellable: "cannot_tell" }) }));
    expect(closed.reasonCodes).toEqual(["RETURN_WINDOW_CLOSED"]);
  });
  it("4a does not apply when signs of use are visible (step 12 decides)", () => {
    const r = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ used: true, resellable: "cannot_tell" }) }));
    expect(r.reasonCodes).not.toContain("IMAGE_CONDITION_UNCLEAR");
  });
  it("5 JEV_UNAVAILABLE: null, human", () => {
    const r = route(input("complaint", { jev: { status: "unavailable" } }));
    expect(r).toEqual({ decision: null, route: "human", reasonCodes: ["JEV_UNAVAILABLE"], hardRule: false });
  });
  it("hard rules 1-4 come before Jev unavailable", () => {
    const r = route(input("complaint", { r: { r5: "fail" }, jev: { status: "unavailable" } }));
    expect(r.reasonCodes).toEqual(["WARRANTY_EXPIRED"]);
  });
});

describe("route: step 6 LOW_CONFIDENCE", () => {
  it("one code per failing used question in key order; decision is Jev's top label", () => {
    const r = route(
      input("complaint", {
        r: { r6: qualifying },
        jev: jev({ kim: "uncertain", ucd: "uncertain", rec: ["reject", 0.5], next: ["send_to_human", 0.4] }),
      }),
    );
    expect(r).toEqual({
      decision: "reject",
      route: "human",
      reasonCodes: [
        "LOW_CONFIDENCE:known_issue_match",
        "LOW_CONFIDENCE:user_caused_damage",
        "LOW_CONFIDENCE:recommended_decision",
        "LOW_CONFIDENCE:next_step",
      ],
      hardRule: false,
    });
  });
  it("refused recommended_decision gives a null decision", () => {
    const r = route(input("return", { r: { r4: "pass" }, jev: jev({ rec: "refused" }) }));
    expect(r).toEqual({
      decision: null,
      route: "human",
      reasonCodes: ["LOW_CONFIDENCE:recommended_decision"],
      hardRule: false,
    });
  });
  it("uncertain user_caused_damage on a return", () => {
    const r = route(input("return", { r: { r4: "pass" }, jev: jev({ ucd: "uncertain" }) }));
    expect(r.reasonCodes).toEqual(["LOW_CONFIDENCE:user_caused_damage"]);
    expect(r.decision).toBe("accept");
  });
  it("known_issue_match uncertainty is ignored for returns", () => {
    const r = route(input("return", { r: { r4: "pass" }, jev: jev({ kim: "uncertain", kimUsed: false }) }));
    expect(r.reasonCodes).toEqual(["RETURN_CONDITIONS_MET"]);
  });
  it("known_issue_match uncertainty is ignored for complaints without R6 pass", () => {
    const r = route(input("complaint", { jev: jev({ kim: "uncertain", kimUsed: false }) }));
    expect(r.reasonCodes).toEqual(["JEV_RECOMMENDATION"]);
    expect(r.route).toBe("auto");
  });
});

describe("route: complaint steps 7-10", () => {
  it("7 USER_DAMAGE_NOT_COVERED: reject auto hard rule, ignores Jev accept", () => {
    const r = route(input("complaint", { jev: jev({ ucd: "yes", rec: ["accept", 0.95] }) }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["USER_DAMAGE_NOT_COVERED"], hardRule: true });
  });
  it("7 also applies when a qualifying issue exists but did not match", () => {
    const r = route(input("complaint", { r: { r6: qualifying }, jev: jev({ ucd: "yes", kim: "no" }) }));
    expect(r.reasonCodes).toEqual(["USER_DAMAGE_NOT_COVERED"]);
  });
  it("7 does not apply when a qualifying known issue matched; B-19: conflict, null decision, human", () => {
    const r = route(input("complaint", { r: { r6: qualifying }, jev: jev({ ucd: "yes", kim: "yes" }) }));
    expect(r).toEqual({ decision: null, route: "human", reasonCodes: ["CONFLICT_RULES_JEV"], hardRule: false });
  });
  it("B-19 ignores requestedDecision", () => {
    const r = route(
      input("complaint", { r: { r6: qualifying }, jev: jev({ ucd: "yes", kim: "yes" }), requestedDecision: "accept" }),
    );
    expect(r).toEqual({ decision: null, route: "human", reasonCodes: ["CONFLICT_RULES_JEV"], hardRule: false });
  });
  it("8 KNOWN_ISSUE_NOT_COVERED: reject auto hard rule", () => {
    const r = route(input("complaint", { r: { r6: { kind: "not_qualifying" } }, jev: jev({ kim: "yes" }) }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["KNOWN_ISSUE_NOT_COVERED"], hardRule: true });
  });
  it("9 KNOWN_ISSUE_QUALIFIES: Jev accept agrees, accept auto", () => {
    const r = route(
      input("complaint", { r: { r6: qualifying }, jev: jev({ kim: "yes", ucd: "no", rec: ["accept", 0.9] }) }),
    );
    expect(r).toEqual({ decision: "accept", route: "auto", reasonCodes: ["KNOWN_ISSUE_QUALIFIES"], hardRule: false });
  });
  it("9 inBatchPeriod null still qualifies", () => {
    const r = route(
      input("complaint", { r: { r6: { kind: "qualifying", inBatchPeriod: null } }, jev: jev({ kim: "yes" }) }),
    );
    expect(r.reasonCodes).toEqual(["KNOWN_ISSUE_QUALIFIES"]);
  });
  it("9 -> 14 B-04: Jev reject disagrees, candidate accept as suggestion, human CONFLICT_RULES_JEV", () => {
    const r = route(input("complaint", { r: { r6: qualifying }, jev: jev({ kim: "yes", rec: ["reject", 0.8] }) }));
    expect(r).toEqual({ decision: "accept", route: "human", reasonCodes: ["CONFLICT_RULES_JEV"], hardRule: false });
  });
  it("10 KNOWN_ISSUE_OUTSIDE_BATCH: null, human", () => {
    const r = route(
      input("complaint", { r: { r6: { kind: "qualifying", inBatchPeriod: false } }, jev: jev({ kim: "yes" }) }),
    );
    expect(r).toEqual({ decision: null, route: "human", reasonCodes: ["KNOWN_ISSUE_OUTSIDE_BATCH"], hardRule: false });
  });
});

describe("route: return steps 11-12", () => {
  it("11 RETURN_CONDITIONS_MET: agreement gives accept auto", () => {
    const r = route(input("return", { r: { r4: "pass" } }));
    expect(r).toEqual({ decision: "accept", route: "auto", reasonCodes: ["RETURN_CONDITIONS_MET"], hardRule: false });
  });
  it("11 -> 14 B-04: Jev reject gives CONFLICT_RULES_JEV, candidate accept, human", () => {
    const r = route(input("return", { r: { r4: "pass" }, jev: jev({ rec: ["reject", 0.8] }) }));
    expect(r).toEqual({ decision: "accept", route: "human", reasonCodes: ["CONFLICT_RULES_JEV"], hardRule: false });
  });
  it("12 RETURN_SIGNS_OF_USE: signs of use and resellable yes/cannot_tell -> partial_refund suggestion", () => {
    for (const resellable of ["yes", "cannot_tell"] as const) {
      const r = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ used: true, resellable }) }));
      expect(r).toEqual({
        decision: "partial_refund",
        route: "human",
        reasonCodes: ["RETURN_SIGNS_OF_USE"],
        hardRule: false,
      });
    }
  });
  it("12 resellable no -> reject suggestion (also without signs of use)", () => {
    const a = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ used: true, resellable: "no" }) }));
    const b = route(input("return", { r: { r4: "pass" }, findings: returnFindings({ used: false, resellable: "no" }) }));
    expect(a).toEqual({ decision: "reject", route: "human", reasonCodes: ["RETURN_SIGNS_OF_USE"], hardRule: false });
    expect(b.decision).toBe("reject");
    expect(b.reasonCodes).toEqual(["RETURN_SIGNS_OF_USE"]);
  });
});

describe("route: B-24 return completeness (steps 4a, 11, 12a)", () => {
  const ret = (f: Parameters<typeof returnFindings>[0], over: Over = {}) =>
    route(input("return", { r: { r4: "pass" }, findings: returnFindings(f), ...over }));
  it("4a also fires on looks_complete = cannot_tell without signs of use", () => {
    expect(ret({ complete: "cannot_tell" })).toEqual({
      decision: null,
      route: "ask_info",
      reasonCodes: ["IMAGE_CONDITION_UNCLEAR"],
      hardRule: false,
    });
  });
  it("4a does not fire on looks_complete = cannot_tell when signs of use are visible", () => {
    expect(ret({ complete: "cannot_tell", used: true }).reasonCodes).toEqual(["RETURN_SIGNS_OF_USE"]);
  });
  it("11 needs looks_complete = yes and the original box", () => {
    expect(ret({}).reasonCodes).toEqual(["RETURN_CONDITIONS_MET"]);
    expect(ret({ complete: "no" }).reasonCodes).not.toContain("RETURN_CONDITIONS_MET");
    expect(ret({ box: false }).reasonCodes).not.toContain("RETURN_CONDITIONS_MET");
  });
  it("12a RETURN_INCOMPLETE: looks_complete = no -> suggested reject, human", () => {
    expect(ret({ complete: "no" })).toEqual({
      decision: "reject",
      route: "human",
      reasonCodes: ["RETURN_INCOMPLETE"],
      hardRule: false,
    });
  });
  it("12a RETURN_INCOMPLETE: no original box -> suggested reject, human", () => {
    expect(ret({ box: false })).toEqual({
      decision: "reject",
      route: "human",
      reasonCodes: ["RETURN_INCOMPLETE"],
      hardRule: false,
    });
  });
  it("12 comes before 12a (signs of use win)", () => {
    expect(ret({ used: true, box: false }).reasonCodes).toEqual(["RETURN_SIGNS_OF_USE"]);
  });
  it("12a ignores requestedDecision", () => {
    expect(ret({ box: false }, { requestedDecision: "accept" }).reasonCodes).toEqual(["RETURN_INCOMPLETE"]);
  });
});

describe("route: steps 13-16", () => {
  it("13 NEED_INFO: next_step ask_customer", () => {
    const r = route(input("complaint", { jev: jev({ next: ["ask_customer", 0.9] }) }));
    expect(r).toEqual({ decision: null, route: "ask_info", reasonCodes: ["NEED_INFO"], hardRule: false });
  });
  it("13 ignores requestedDecision", () => {
    const r = route(input("complaint", { jev: jev({ next: ["ask_customer", 0.9] }), requestedDecision: "accept" }));
    expect(r.reasonCodes).toEqual(["NEED_INFO"]);
  });
  it("15 PARTIAL_REFUND_HUMAN_ONLY: Jev partial_refund", () => {
    const r = route(input("complaint", { jev: jev({ rec: ["partial_refund", 0.9] }) }));
    expect(r).toEqual({
      decision: "partial_refund",
      route: "human",
      reasonCodes: ["PARTIAL_REFUND_HUMAN_ONLY"],
      hardRule: false,
    });
  });
  it("15 requested partial_refund on the step-16 path -> human", () => {
    const r = route(input("complaint", { requestedDecision: "partial_refund" }));
    expect(r).toEqual({
      decision: "partial_refund",
      route: "human",
      reasonCodes: ["PARTIAL_REFUND_HUMAN_ONLY"],
      hardRule: false,
    });
  });
  it("16 JEV_RECOMMENDATION: auto when next_step decide_automatically", () => {
    const r = route(input("complaint", { jev: jev({ rec: ["reject", 0.9] }) }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["JEV_RECOMMENDATION"], hardRule: false });
  });
  it("16 human when next_step is send_to_human", () => {
    const r = route(input("complaint", { jev: jev({ next: ["send_to_human", 0.9] }) }));
    expect(r).toEqual({ decision: "accept", route: "human", reasonCodes: ["JEV_RECOMMENDATION"], hardRule: false });
  });
  it("16 B-23: requested accept differing from Jev reject -> accept, human, REQUESTED_DIFFERS_FROM_JEV (AC-42)", () => {
    const r = route(input("complaint", { jev: jev({ rec: ["reject", 0.9] }), requestedDecision: "accept" }));
    expect(r).toEqual({
      decision: "accept",
      route: "human",
      reasonCodes: ["REQUESTED_DIFFERS_FROM_JEV"],
      hardRule: false,
    });
  });
  it("16 B-23: requested decision equal to Jev keeps JEV_RECOMMENDATION auto", () => {
    const r = route(input("complaint", { jev: jev({ rec: ["reject", 0.9] }), requestedDecision: "reject" }));
    expect(r).toEqual({ decision: "reject", route: "auto", reasonCodes: ["JEV_RECOMMENDATION"], hardRule: false });
  });
  it("14 requestedDecision replaces Jev in the conflict check", () => {
    const agree = route(
      input("complaint", { r: { r6: qualifying }, jev: jev({ kim: "yes", rec: ["reject", 0.9] }), requestedDecision: "accept" }),
    );
    expect(agree.reasonCodes).toEqual(["KNOWN_ISSUE_QUALIFIES"]);
    const conflict = route(
      input("complaint", { r: { r6: qualifying }, jev: jev({ kim: "yes" }), requestedDecision: "reject" }),
    );
    // B-23: a requested decision differing from the rule candidate is human-only
    expect(conflict).toEqual({
      decision: "reject",
      route: "human",
      reasonCodes: ["REQUESTED_DIFFERS_FROM_JEV"],
      hardRule: false,
    });
  });
  it("requestedDecision cannot change steps 7 and 12", () => {
    const d: Decision = "accept";
    expect(route(input("complaint", { jev: jev({ ucd: "yes" }), requestedDecision: d })).reasonCodes).toEqual([
      "USER_DAMAGE_NOT_COVERED",
    ]);
    const ret = route(
      input("return", { r: { r4: "pass" }, findings: returnFindings({ used: true }), requestedDecision: d }),
    );
    expect(ret.reasonCodes).toEqual(["RETURN_SIGNS_OF_USE"]);
  });
});

describe("route: perfect Jev cannot rescue a cancelled order", () => {
  it("human ORDER_NOT_COMPLETED", () => {
    const r = route(input("complaint", { r: { r2: "fail" }, jev: jev({ rec: ["accept", 0.99] }) }));
    expect(r.route).toBe("human");
    expect(r.reasonCodes).toEqual(["ORDER_NOT_COMPLETED"]);
  });
});

describe("thresholds -> route (TAC-002-04)", () => {
  const raw: RawJudgment[] = [
    { questionKey: "known_issue_match", type: "noul", pYes: 0.1, probabilities: null, confidence: 1, refusal: null },
    { questionKey: "user_caused_damage", type: "noul", pYes: 0.75, probabilities: null, confidence: 1, refusal: null },
    {
      questionKey: "recommended_decision",
      type: "choice",
      pYes: null,
      probabilities: { accept: 0.9, reject: 0.05, partial_refund: 0.05 },
      confidence: 1,
      refusal: null,
    },
    {
      questionKey: "next_step",
      type: "choice",
      pYes: null,
      probabilities: { decide_automatically: 0.9, send_to_human: 0.05, ask_customer: 0.05 },
      confidence: 1,
      refusal: null,
    },
  ];
  const cfg = (yesMin: number): ThresholdsConfig => ({
    version: 1,
    tunedOn: null,
    noul: {
      known_issue_match: { yesMin: 0.7, noMax: 0.3 },
      user_caused_damage: { yesMin, noMax: 0.3 },
    },
    choice: { recommended_decision: { minTop: 0.67 }, next_step: { minTop: 0.67 } },
  });
  const ctx = { caseType: "complaint" as const, r6Applicable: false };
  it("same raw pYes 0.75 routes differently under two configs", () => {
    const at = (yesMin: number) =>
      route(input("complaint", { jev: { status: "ok", judgments: evaluateThresholds(raw, cfg(yesMin), ctx) } }));
    expect(at(0.7)).toEqual({
      decision: "reject",
      route: "auto",
      reasonCodes: ["USER_DAMAGE_NOT_COVERED"],
      hardRule: true,
    });
    expect(at(0.8).route).toBe("human");
    expect(at(0.8).reasonCodes).toEqual(["LOW_CONFIDENCE:user_caused_damage"]);
  });
  it("minTop exactly 0.67 is accepted", () => {
    const edge = raw.map((j) =>
      j.questionKey === "recommended_decision"
        ? { ...j, probabilities: { accept: 0.67, reject: 0.33 } }
        : j.questionKey === "user_caused_damage"
          ? { ...j, pYes: 0.1 }
          : j,
    );
    const judgments = evaluateThresholds(edge, cfg(0.7), ctx);
    const r = route(input("complaint", { jev: { status: "ok", judgments } }));
    expect(r.reasonCodes).toEqual(["JEV_RECOMMENDATION"]);
    expect(r.decision).toBe("accept");
  });
});
