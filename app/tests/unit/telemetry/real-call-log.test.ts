import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordRealCall } from "@/server/telemetry/real-call-log";

let dir: string;
const saved = { ...process.env };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "rcl-"));
});
afterEach(() => {
  process.env = { ...saved };
  rmSync(dir, { recursive: true, force: true });
});

describe("recordRealCall", () => {
  it("appends one JSON line per call to <stage>.jsonl", () => {
    const logDir = path.join(dir, "nested", "run");
    process.env.REAL_CALL_LOG_DIR = logDir;
    process.env.TEST_STAGE = "integration";
    recordRealCall({ kind: "llm", model: "m1", snapshot: "s1", costUsd: 0.01 });
    recordRealCall({ kind: "jev", model: "m2", snapshot: null, costUsd: null });
    const lines = readFileSync(path.join(logDir, "integration.jsonl"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]!);
    expect(first).toMatchObject({ kind: "llm", model: "m1", snapshot: "s1", costUsd: 0.01 });
    expect(typeof first.at).toBe("string");
  });

  it("defaults the stage to dev", () => {
    process.env.REAL_CALL_LOG_DIR = dir;
    delete process.env.TEST_STAGE;
    recordRealCall({ kind: "llm", model: "m", snapshot: null, costUsd: null });
    expect(existsSync(path.join(dir, "dev.jsonl"))).toBe(true);
  });

  it("is a no-op when REAL_CALL_LOG_DIR is unset", () => {
    delete process.env.REAL_CALL_LOG_DIR;
    process.env.TEST_STAGE = "integration";
    recordRealCall({ kind: "llm", model: "m", snapshot: null, costUsd: null });
    expect(existsSync(path.join(dir, "integration.jsonl"))).toBe(false);
  });

  it("never throws on an unwritable location", () => {
    process.env.REAL_CALL_LOG_DIR = path.join(dir, "x\0bad");
    expect(() => recordRealCall({ kind: "llm", model: "m", snapshot: null, costUsd: null })).not.toThrow();
  });
});
