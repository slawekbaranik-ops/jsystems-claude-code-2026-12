import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseJevResponse } from "@/server/jev/parse";

type Body = { answers: Record<string, unknown>; usage: { cost: number } };
const capture = JSON.parse(
  readFileSync(path.join(process.cwd(), "tests/fixtures/captured/jev-2026-12-04.json"), "utf8"),
) as { response: { body: Body } };
const body = () => structuredClone(capture.response.body);

describe("parseJevResponse", () => {
  it("parses the real capture into 4 judgments with raw probabilities", () => {
    const r = parseJevResponse(body());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot).toBe("typesafe/jev-1.13-20260917");
    expect(r.requestId).toMatch(/^gen-dec-/);
    expect(r.judgments.map((j) => j.questionKey)).toEqual([
      "known_issue_match",
      "user_caused_damage",
      "recommended_decision",
      "next_step",
    ]);
    expect(r.judgments[0]!.pYes).toBe(0.93);
    expect(r.judgments[1]!.pYes).toBe(0.03);
    expect(r.judgments[2]!.probabilities).toEqual({ accept: 0.99, reject: 0.01, partial_refund: 0 });
    expect(r.judgments[3]!.probabilities).toEqual({
      decide_automatically: 0.7,
      send_to_human: 0.21,
      ask_customer: 0.09,
    });
    expect(r.judgments[3]!.confidence).toBe(0.55);
  });

  it("takes cost from upstream_inference_cost when usage.cost is 0 (B-20)", () => {
    const r = parseJevResponse(body());
    expect(r.ok && r.costUsd).toBe(5.817e-5);
  });

  it("prefers usage.cost when it is greater than 0", () => {
    const b = body();
    b.usage.cost = 0.01;
    const r = parseJevResponse(b);
    expect(r.ok && r.costUsd).toBe(0.01);
  });

  it("is not ok when an answer is missing (AC-25)", () => {
    const b = body();
    delete b.answers.next_step;
    expect(parseJevResponse(b).ok).toBe(false);
  });

  it("is not ok when an answer has the wrong type", () => {
    const b = body();
    b.answers.known_issue_match = { type: "choice", choice: "true", probabilities: { true: 1 } };
    expect(parseJevResponse(b).ok).toBe(false);
  });

  it("is not ok on a non-object body", () => {
    expect(parseJevResponse("oops").ok).toBe(false);
    expect(parseJevResponse({ error: { code: 500, message: "x" } }).ok).toBe(false);
  });

  it("maps a refusal answer to a refused judgment", () => {
    const b = body();
    b.answers.user_caused_damage = { type: "refusal" };
    const r = parseJevResponse(b);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const j = r.judgments[1]!;
    expect(j.refusal).toBe("refused");
    expect(j.pYes).toBeNull();
    expect(j.probabilities).toBeNull();
  });
});

describe("parseJevResponse label validation (T21 finding 8)", () => {
  it("is malformed when recommended_decision has an unknown label", () => {
    const b = body();
    const a = b.answers.recommended_decision as { choice: string; probabilities: Record<string, number> };
    a.choice = "full_refund";
    a.probabilities = { full_refund: 0.9, reject: 0.1 };
    const r = parseJevResponse(b);
    expect(r).toEqual({ ok: false, reason: "malformed_answer:recommended_decision" });
  });

  it("is malformed when next_step has an unknown label", () => {
    const b = body();
    const a = b.answers.next_step as { choice: string; probabilities: Record<string, number> };
    a.choice = "escalate";
    a.probabilities = { escalate: 0.8, send_to_human: 0.2 };
    const r = parseJevResponse(b);
    expect(r).toEqual({ ok: false, reason: "malformed_answer:next_step" });
  });
});
