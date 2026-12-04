import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderLookupViewSchema } from "@/shared/order";
import { closeAll, getReferenceReader } from "@/server/db/connections";
import { createCaseRepository } from "@/server/db/case-repository";
import { createReferenceQueries, type ReferenceQueries } from "@/server/db/reference-queries";
import { makeBundle, makeTempDir, removeDir, seedOrThrow } from "./helpers";

const dataDir = makeTempDir();
let refs: ReferenceQueries;

describe("ReferenceQueries", () => {
  beforeAll(() => {
    seedOrThrow(dataDir);
    refs = createReferenceQueries(dataDir);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("orderWithItems returns the order with product details, null when missing", () => {
    const row = getReferenceReader(dataDir).prepare("SELECT order_id FROM order_items LIMIT 1").get() as { order_id: number };
    const order = refs.orderWithItems(row.order_id);
    expect(order).not.toBeNull();
    expect(order!.id).toBe(row.order_id);
    expect(order!.items.length).toBeGreaterThan(0);
    expect(order!.items[0]).toEqual(
      expect.objectContaining({
        productId: expect.any(Number),
        name: expect.any(String),
        category: expect.any(String),
        quantity: expect.any(Number),
        unitPrice: expect.any(Number),
      }),
    );
    expect(refs.orderWithItems(99999999)).toBeNull();
  });

  it("orderLookupView matches the shared schema and counts earlier cases of the customer", () => {
    const view = refs.orderLookupView(4);
    expect(view).not.toBeNull();
    expect(orderLookupViewSchema.safeParse(view).success).toBe(true);
    expect(view!.customerId).toBe(513);
    expect(view!.earlierCases.returns + view!.earlierCases.complaints).toBeGreaterThanOrEqual(0);
    expect(refs.orderLookupView(99999999)).toBeNull();
  });

  it("product, categories and reasonCategories", () => {
    expect(refs.product(7)).toEqual(expect.objectContaining({ id: 7, name: expect.any(String) }));
    expect(refs.product(99999)).toBeNull();
    const cats = refs.categories();
    expect(cats).toEqual([...cats].sort());
    expect(new Set(cats).size).toBe(cats.length);
    expect(cats.length).toBeGreaterThan(3);
    const reasons = refs.reasonCategories();
    expect(reasons).toEqual([...reasons].sort());
    expect(reasons).toContain("battery issue");
  });

  it("customerHistory merges lab.db complaints and app cases newest first, with decisions", () => {
    const customerId = 513;
    const lab = refs.customerHistory(customerId, 100);
    const labCount = lab.length;
    expect(lab.every((e) => e.source === "historical")).toBe(true);
    const dates = lab.map((e) => e.date);
    expect(dates).toEqual([...dates].sort().reverse());

    const repo = createCaseRepository(dataDir);
    const id = repo.createCase(makeBundle({ customerId, businessDate: "2031-01-01", reasonCategory: "screen defect" }));
    repo.finalize(id, { action: "confirm", proposalId: repo.getCaseDTO(id)!.currentProposal.id });

    const merged = refs.customerHistory(customerId, 100);
    expect(merged).toHaveLength(labCount + 1);
    expect(merged[0]).toEqual(
      expect.objectContaining({
        source: "app",
        date: "2031-01-01",
        reasonCategory: "screen defect",
        decision: "accept",
        decisionSource: "ai",
        type: "complaint",
      }),
    );
    const mergedDates = merged.map((e) => e.date);
    expect(mergedDates).toEqual([...mergedDates].sort().reverse());
    expect(refs.customerHistory(customerId, 1)).toHaveLength(1);
  });

  it("customerHistory excludes the case being handled (T20 defect: the agent called the current case a previous return)", () => {
    const customerId = 514;
    const labCount = refs.customerHistory(customerId, 100).length;
    const repo = createCaseRepository(dataDir);
    const earlier = repo.createCase(makeBundle({ customerId, businessDate: "2031-02-01", reasonCategory: "changed mind" }));
    const current = repo.createCase(makeBundle({ customerId, businessDate: "2031-02-02", reasonCategory: "changed mind" }));

    expect(refs.customerHistory(customerId, 100, { excludeCaseId: current })).toHaveLength(labCount + 1);
    expect(refs.customerHistory(customerId, 100, { excludeCaseId: current })[0]).toEqual(
      expect.objectContaining({ source: "app", date: "2031-02-01" }),
    );
    expect(refs.customerHistory(customerId, 100)).toHaveLength(labCount + 2);
    expect(earlier).not.toBe(current);
  });

  it("customerHistoryCounts aggregates lab and app rows for Jev", () => {
    const customerId = 513;
    const before = refs.customerHistoryCounts(customerId, 7);
    const repo = createCaseRepository(dataDir);
    repo.createCase(makeBundle({ customerId, productId: 7, caseType: "return", reasonCategory: "changed mind" }));
    const after = refs.customerHistoryCounts(customerId, 7);
    expect(after.prior_returns).toBe(before.prior_returns + 1);
    expect(after.prior_complaints).toBe(before.prior_complaints);
    expect(after.prior_same_product).toBe(before.prior_same_product + 1);
    expect(after.prior_reason_categories).toContain("changed mind");
    expect(after.prior_reason_categories).toEqual([...after.prior_reason_categories].sort());
    expect(refs.customerHistoryCounts(customerId, null).prior_same_product).toBe(0);
  });
});
