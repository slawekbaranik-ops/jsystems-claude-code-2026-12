import { describe, expect, it } from "vitest";
import { addMonthsClamped, compareIso, daysBetween, isWithinBatch } from "@/server/domain/dates";

describe("daysBetween", () => {
  it("counts whole calendar days", () => {
    expect(daysBetween("2026-06-17", "2026-07-01")).toBe(14);
    expect(daysBetween("2026-07-01", "2026-07-01")).toBe(0);
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2026-07-01", "2026-06-30")).toBe(-1);
  });
  it("throws on invalid ISO", () => {
    expect(() => daysBetween("2026-02-30", "2026-03-01")).toThrow(Error);
    expect(() => daysBetween("nope", "2026-03-01")).toThrow(Error);
  });
});

describe("addMonthsClamped", () => {
  it("clamps to month end", () => {
    expect(addMonthsClamped("2024-02-29", 24)).toBe("2026-02-28");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClamped("2025-01-31", 1)).toBe("2025-02-28");
  });
  it("keeps the day otherwise", () => {
    expect(addMonthsClamped("2024-07-01", 24)).toBe("2026-07-01");
    expect(addMonthsClamped("2024-11-15", 3)).toBe("2025-02-15");
  });
  it("throws on invalid ISO", () => {
    expect(() => addMonthsClamped("2024-13-01", 1)).toThrow(Error);
  });
});

describe("years 0001-0099 (finding 7)", () => {
  it("does not map them to 19xx", () => {
    expect(daysBetween("0001-01-01", "0001-01-02")).toBe(1);
    expect(daysBetween("0001-01-01", "2026-01-01")).toBe(739_616);
    expect(addMonthsClamped("0001-01-31", 1)).toBe("0001-02-28");
    expect(compareIso("0001-01-01", "1970-01-01")).toBeLessThan(0);
  });
});

describe("isWithinBatch", () => {
  it("is inclusive on both ends", () => {
    expect(isWithinBatch("2025-10-01", "2025-10-01", null)).toBe(true);
    expect(isWithinBatch("2025-09-30", "2025-10-01", null)).toBe(false);
    expect(isWithinBatch("2024-10-31", null, "2024-10-31")).toBe(true);
    expect(isWithinBatch("2024-11-01", null, "2024-10-31")).toBe(false);
    expect(isWithinBatch("2025-01-01", "2025-01-01", "2025-01-31")).toBe(true);
  });
  it("returns null when not batch-limited", () => {
    expect(isWithinBatch("2025-01-01", null, null)).toBeNull();
  });
});

describe("compareIso", () => {
  it("orders ISO dates", () => {
    expect(compareIso("2026-01-01", "2026-01-02")).toBeLessThan(0);
    expect(compareIso("2026-01-02", "2026-01-01")).toBeGreaterThan(0);
    expect(compareIso("2026-01-01", "2026-01-01")).toBe(0);
  });
});
