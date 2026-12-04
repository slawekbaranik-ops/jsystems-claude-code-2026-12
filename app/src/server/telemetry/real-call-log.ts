import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type RealCall = {
  kind: "llm" | "jev";
  model: string;
  snapshot: string | null;
  costUsd: number | null;
  at: string;
};

/**
 * Records one real (non-mocked) model call for the test runner's summary and cost gate.
 * No-op unless REAL_CALL_LOG_DIR is set. Never throws.
 */
export function recordRealCall(call: Omit<RealCall, "at">): void {
  const dir = process.env.REAL_CALL_LOG_DIR;
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${process.env.TEST_STAGE ?? "dev"}.jsonl`);
    const entry: RealCall = { ...call, at: new Date().toISOString() };
    appendFileSync(file, JSON.stringify(entry) + "\n");
  } catch (err) {
    console.warn("real-call-log: could not record call:", err instanceof Error ? err.message : err);
  }
}
