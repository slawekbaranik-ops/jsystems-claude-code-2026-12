import { describe, expect, it } from "vitest";
import { evaluateRules } from "@/server/domain/rules";
import type { Facts } from "@/shared/rules";
import type { KnownIssueEntry } from "@/shared/known-issues";

const issue = (over: Partial<KnownIssueEntry> = {}): KnownIssueEntry => ({
  productId: 1,
  cardFile: "nexon-x15.md",
  issueId: "screen-flicker",
  kind: "qualifying",
  textPl: "Migotanie ekranu",
  batchFrom: null,
  batchTo: null,
  remedyPl: "Wymiana",
  policyRef: "RK-3",
  ...over,
});

const facts = (over: Partial<Facts> = {}): Facts => ({
  businessDate: "2026-07-01",
  caseType: "return",
  order: { id: 4, status: "completed", orderDate: "2026-06-17" },
  purchaseDate: "2026-06-17",
  productId: 1,
  hasCard: true,
  knownIssue: null,
  ...over,
});

const byCode = (f: Facts, code: string) => {
  const r = evaluateRules(f);
  expect(r.map((x) => x.code)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6"]);
  return r.find((x) => x.code === code)!;
};

describe("R1/R2 order", () => {
  it("completed order passes", () => {
    const f = facts();
    expect(byCode(f, "R1")).toMatchObject({ status: "pass", values: { orderId: 4 } });
    expect(byCode(f, "R1").summaryPl).toBe("Zamówienie nr 4 znalezione");
    expect(byCode(f, "R2")).toMatchObject({ status: "pass", values: { status: "completed" } });
  });
  it.each(["cancelled", "pending"] as const)("%s fails R2", (status) => {
    const f = facts({ order: { id: 4, status, orderDate: "2026-06-17" } });
    expect(byCode(f, "R2")).toMatchObject({ status: "fail", values: { status } });
  });
  it("no order -> not_verified", () => {
    const f = facts({ order: null });
    expect(byCode(f, "R1").status).toBe("not_verified");
    expect(byCode(f, "R1").summaryPl).toBe("Brak numeru zamówienia – nie zweryfikowano");
    expect(byCode(f, "R2").status).toBe("not_verified");
  });
});

describe("R3/R4 return window", () => {
  it("14 days passes", () => {
    const f = facts({ purchaseDate: "2026-06-17" });
    expect(byCode(f, "R3")).toMatchObject({
      status: "pass",
      values: { days: 14, purchaseDate: "2026-06-17", businessDate: "2026-07-01" },
    });
    expect(byCode(f, "R3").summaryPl).toBe("Dni od zakupu: 14");
    expect(byCode(f, "R4")).toMatchObject({ status: "pass", values: { days: 14, limit: 14 } });
    expect(byCode(f, "R4").summaryPl).toBe("Dni od zakupu: 14 (limit 14)");
  });
  it("15 days fails", () => {
    const f = facts({ purchaseDate: "2026-06-16" });
    expect(byCode(f, "R3").values.days).toBe(15);
    expect(byCode(f, "R4")).toMatchObject({ status: "fail", values: { days: 15, limit: 14 } });
    expect(byCode(f, "R4").summaryPl).toBe("Dni od zakupu: 15 (limit 14)");
  });
  it("purchase on business date is 0 days", () => {
    const f = facts({ purchaseDate: "2026-07-01" });
    expect(byCode(f, "R3").values.days).toBe(0);
    expect(byCode(f, "R4").status).toBe("pass");
  });
  it("depends on the business date, not the clock", () => {
    const f = facts({ purchaseDate: "2026-06-17", businessDate: "2026-08-01" });
    expect(byCode(f, "R3").values.days).toBe(45);
    expect(byCode(f, "R4").status).toBe("fail");
  });
  it("complaint -> R4 not_applicable, return -> R5 not_applicable", () => {
    expect(byCode(facts({ caseType: "complaint" }), "R4").status).toBe("not_applicable");
    expect(byCode(facts(), "R5").status).toBe("not_applicable");
  });
});

describe("R5 warranty", () => {
  const c = (purchaseDate: string) => facts({ caseType: "complaint", purchaseDate });
  it("active on the last day", () => {
    const r = byCode(c("2024-07-01"), "R5");
    expect(r.status).toBe("pass");
    expect(r.values).toMatchObject({ purchaseDate: "2024-07-01", warrantyEnd: "2026-07-01", daysPastEnd: 0 });
  });
  it("expired one day ago", () => {
    const r = byCode(c("2024-06-30"), "R5");
    expect(r.status).toBe("fail");
    expect(r.values).toMatchObject({ warrantyEnd: "2026-06-30", daysPastEnd: 1 });
    expect(r.summaryPl).toBe("Gwarancja do 2026-06-30 – po terminie o 1 dzień");
  });
  it("plural days", () => {
    const r = byCode(c("2024-06-28"), "R5");
    expect(r.values.daysPastEnd).toBe(3);
    expect(r.summaryPl).toBe("Gwarancja do 2026-06-28 – po terminie o 3 dni");
  });
  it("leap purchase date", () => {
    expect(byCode(c("2024-02-29"), "R5").values.warrantyEnd).toBe("2026-02-28");
  });
  it("active summary", () => {
    expect(byCode(c("2024-07-01"), "R5").summaryPl).toContain("2026-07-01");
  });
});

describe("R6 known issue", () => {
  it("no card -> not_applicable", () => {
    const r = byCode(facts({ hasCard: false, knownIssue: null }), "R6");
    expect(r.status).toBe("not_applicable");
    expect(r.values).toMatchObject({ hasCard: false, issueId: null });
  });
  it("card without entry -> not_applicable", () => {
    const r = byCode(facts({ hasCard: true, knownIssue: null }), "R6");
    expect(r.status).toBe("not_applicable");
    expect(r.values).toMatchObject({ hasCard: true, issueId: null });
  });
  it("non-batch entry", () => {
    const r = byCode(facts({ knownIssue: issue() }), "R6");
    expect(r.status).toBe("pass");
    expect(r.values).toEqual({
      issueId: "screen-flicker",
      kind: "qualifying",
      text: "Migotanie ekranu",
      qualifies: true,
      batchLimited: false,
      inBatchPeriod: null,
      hasCard: true,
    });
    expect(r.summaryPl).toContain("Migotanie ekranu");
    expect(r.summaryPl).not.toContain("partia ustalona");
  });
  it("not qualifying kind", () => {
    const r = byCode(facts({ knownIssue: issue({ kind: "note" }) }), "R6");
    expect(r.values.qualifies).toBe(false);
  });
  const nexon = issue({ batchFrom: "2025-10-01", batchTo: null });
  it.each([
    ["2025-09-30", false],
    ["2025-10-01", true],
  ])("Nexon batch %s -> %s", (purchaseDate, inBatch) => {
    const r = byCode(facts({ purchaseDate, knownIssue: nexon }), "R6");
    expect(r.values).toMatchObject({ batchLimited: true, inBatchPeriod: inBatch });
    expect(r.summaryPl).toContain("partia ustalona na podstawie daty zakupu");
  });
  const sonic = issue({ batchFrom: null, batchTo: "2024-10-31" });
  it.each([
    ["2024-10-31", true],
    ["2024-11-01", false],
  ])("SonicWave batch %s -> %s", (purchaseDate, inBatch) => {
    const r = byCode(facts({ purchaseDate, knownIssue: sonic }), "R6");
    expect(r.values).toMatchObject({ batchLimited: true, inBatchPeriod: inBatch });
  });
});
