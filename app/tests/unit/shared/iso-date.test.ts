import { describe, expect, it } from "vitest";
import { isIsoDate, isoDateSchema } from "@/shared/iso-date";

describe("isIsoDate", () => {
  it.each(["2026-07-01", "2024-02-29", "2026-12-31", "2000-02-29"])("accepts %s", (s) => {
    expect(isIsoDate(s)).toBe(true);
    expect(isoDateSchema.safeParse(s).success).toBe(true);
  });

  it.each([
    "2026-02-30",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2025-02-29",
    "1900-02-29",
    "2026-7-1",
    "26-07-01",
    "2026/07/01",
    "2026-07-01T00:00:00Z",
    " 2026-07-01",
    "",
    "abc",
  ])("rejects %s", (s) => {
    expect(isIsoDate(s)).toBe(false);
    expect(isoDateSchema.safeParse(s).success).toBe(false);
  });

  it("rejects non-strings", () => {
    expect(isoDateSchema.safeParse(20260701).success).toBe(false);
    expect(isoDateSchema.safeParse(undefined).success).toBe(false);
  });
});
