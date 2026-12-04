import { describe, expect, it } from "vitest";
import { computeMismatches, type OrderLookupView } from "@/shared/order";

const order: OrderLookupView = {
  orderId: 5001,
  status: "completed",
  orderDate: "2026-06-10",
  customerId: 42,
  items: [
    { productId: 1, name: "Nexon X15", category: "laptop", quantity: 1 },
    { productId: 2, name: "Aero Buds", category: "headphones", quantity: 2 },
  ],
  earlierCases: { returns: 0, complaints: 1 },
};

const form = { purchaseDate: "2026-06-10", equipmentCategory: "laptop", modelText: "Nexon X15" } as const;

describe("computeMismatches", () => {
  it("returns none when all fields match", () => {
    expect(computeMismatches(form, order, 1)).toEqual([]);
  });

  it("flags purchase date", () => {
    expect(computeMismatches({ ...form, purchaseDate: "2026-06-12" }, order, 1)).toEqual([
      { field: "purchaseDate", formValue: "2026-06-12", orderValue: "2026-06-10" },
    ]);
  });

  it("flags equipment category against the selected item", () => {
    expect(computeMismatches({ ...form, equipmentCategory: "monitor" }, order, 1)).toEqual([
      { field: "equipmentCategory", formValue: "monitor", orderValue: "laptop" },
    ]);
  });

  it("compares the model case-insensitively and trimmed", () => {
    expect(computeMismatches({ ...form, modelText: "  nexon x15 " }, order, 1)).toEqual([]);
  });

  it("a model not in the order is a mismatch with the item name", () => {
    expect(computeMismatches({ ...form, modelText: "Other" }, order, 1)).toEqual([
      { field: "modelText", formValue: "Other", orderValue: "Nexon X15" },
    ]);
  });

  it("uses the selected product, not the first item", () => {
    expect(
      computeMismatches({ ...form, equipmentCategory: "headphones", modelText: "aero buds" }, order, 2),
    ).toEqual([]);
  });

  it("falls back to the only item when none is selected", () => {
    const single = { ...order, items: [order.items[0]!] };
    expect(computeMismatches({ ...form, modelText: "x" }, single, null)).toEqual([
      { field: "modelText", formValue: "x", orderValue: "Nexon X15" },
    ]);
  });

  it("with several items and no selection only the date is compared", () => {
    expect(computeMismatches({ ...form, purchaseDate: "2026-06-11", modelText: "x" }, order, null)).toEqual([
      { field: "purchaseDate", formValue: "2026-06-11", orderValue: "2026-06-10" },
    ]);
  });

  it("an unknown selected product compares only the date", () => {
    expect(computeMismatches({ ...form, modelText: "x" }, order, 999)).toEqual([]);
  });
});
