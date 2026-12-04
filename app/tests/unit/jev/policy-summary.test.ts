import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadPolicySummary } from "@/server/jev/policy-summary";

const dir = path.resolve(process.cwd(), "../docs/policies");

describe("loadPolicySummary", () => {
  it.each(["return", "complaint"] as const)("reads 6 lines from the %s policy", (caseType) => {
    const lines = loadPolicySummary(dir, caseType);
    expect(lines).toHaveLength(6);
    for (const l of lines) {
      expect(l.startsWith("-")).toBe(false);
      expect(l.includes("\r")).toBe(false);
    }
  });

  it("complaint summary starts with the warranty line", () => {
    expect(loadPolicySummary(dir, "complaint")[0]).toMatch(/^Gwarancja: 24 miesiące/);
  });
});
