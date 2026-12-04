import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ConfigError, getConfig, loadConfig } from "@/server/config";

const base = { OPENROUTER_API_KEY: "sk-test" };

describe("loadConfig", () => {
  it("applies defaults", () => {
    const c = loadConfig(base);
    expect(c.openrouterApiKey).toBe("sk-test");
    expect(c.llmModel).toBe("openai/gpt-6-luna");
    expect(c.jevModel).toBe("typesafe/jev-1.13");
    expect(c.llmReasoningEffortChat).toBe("medium");
    expect(c.llmReasoningEffortVision).toBe("low");
    expect(c.jevBaseUrl).toBe("https://openrouter.ai/api/alpha/decisions");
    expect(c.jevTimeoutMs).toBe(20000);
    expect(c.businessDate).toBe("2026-07-01");
    expect(c.analyticsRowLimit).toBe(200);
    expect(c.analyticsTimeoutMs).toBe(5000);
    expect(c.openrouterAppTitle).toBe("Hardware Service Decision Copilot (PoC)");
  });

  it("resolves paths relative to cwd", () => {
    const c = loadConfig(base);
    expect(c.dataDir).toBe(path.resolve(process.cwd(), "./data"));
    expect(c.kbDir).toBe(path.resolve(process.cwd(), "../course-materials/exercise-data/kb"));
    expect(c.exerciseDataDir).toBe(path.resolve(process.cwd(), "../course-materials/exercise-data"));
    expect(c.policiesDir).toBe(path.resolve(process.cwd(), "../docs/policies"));
    expect(c.thresholdsFile).toBe(path.resolve(process.cwd(), "./config/decision-thresholds.json"));
  });

  it("reads overrides, treating empty strings as unset", () => {
    const c = loadConfig({
      ...base,
      LLM_MODEL: "x/y",
      JEV_TIMEOUT_MS: "1500",
      BUSINESS_DATE: "2026-08-15",
      LLM_REASONING_EFFORT_CHAT: "high",
      JEV_MODEL: "",
      DATA_DIR: "/abs/data",
    });
    expect(c.llmModel).toBe("x/y");
    expect(c.jevTimeoutMs).toBe(1500);
    expect(c.businessDate).toBe("2026-08-15");
    expect(c.llmReasoningEffortChat).toBe("high");
    expect(c.jevModel).toBe("typesafe/jev-1.13");
    expect(path.resolve(c.dataDir)).toBe(path.resolve("/abs/data"));
  });

  it("returns a frozen object", () => {
    expect(Object.isFrozen(loadConfig(base))).toBe(true);
  });

  it("rejects an invalid BUSINESS_DATE with the Polish message", () => {
    for (const bad of ["2026-02-30", "abc", "2026-13-01"]) {
      expect(() => loadConfig({ ...base, BUSINESS_DATE: bad })).toThrow(ConfigError);
      expect(() => loadConfig({ ...base, BUSINESS_DATE: bad })).toThrow(
        "Nieprawidłowa konfiguracja: BUSINESS_DATE musi być datą w formacie RRRR-MM-DD",
      );
    }
  });

  it("rejects a missing or empty API key", () => {
    expect(() => loadConfig({})).toThrow("Nieprawidłowa konfiguracja: brak OPENROUTER_API_KEY");
    expect(() => loadConfig({ OPENROUTER_API_KEY: "" })).toThrow("Nieprawidłowa konfiguracja: brak OPENROUTER_API_KEY");
  });

  it("rejects bad reasoning effort and non-numeric timeout", () => {
    expect(() => loadConfig({ ...base, LLM_REASONING_EFFORT_CHAT: "extreme" })).toThrow(/LLM_REASONING_EFFORT_CHAT/);
    expect(() => loadConfig({ ...base, JEV_TIMEOUT_MS: "abc" })).toThrow(/JEV_TIMEOUT_MS/);
  });
});

describe("getConfig", () => {
  beforeEach(() => {
    delete (globalThis as Record<string, unknown>).__appConfig;
  });

  it("caches the first successful load", () => {
    const prev = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = "k1";
    try {
      const a = getConfig();
      process.env.OPENROUTER_API_KEY = "k2";
      const b = getConfig();
      expect(b).toBe(a);
      expect(b.openrouterApiKey).toBe("k1");
    } finally {
      if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prev;
      delete (globalThis as Record<string, unknown>).__appConfig;
    }
  });
});
