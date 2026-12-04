import { describe, expect, it } from "vitest";
import { loadPrompt } from "@/server/ai/prompts";

describe("loadPrompt", () => {
  it("loads the complaint prompt with its version", () => {
    const p = loadPrompt("image-complaint");
    expect(p.version).toBe("image-complaint@1");
    expect(p.text.length).toBeGreaterThan(100);
    expect(p.text).not.toContain("<!-- version");
    expect(p.text).not.toContain("\r");
  });

  it("loads the return prompt with its version", () => {
    const p = loadPrompt("image-return");
    expect(p.version).toBe("image-return@1");
    expect(p.text.length).toBeGreaterThan(100);
  });
});
