// Stage 7 (ADR 005 §4 RealEndpointSummary). Reads test-results/runner-state.json written by test-runner.mjs
// and the real-call logs; writes and prints test-results/real-endpoint-summary.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RESULTS = path.resolve("test-results");
const STAGES = ["integration", "eval", "e2e"];

export function readCalls(logDir, stage) {
  const file = path.join(logDir, `${stage}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function totalCost(logDir) {
  return STAGES.reduce((sum, s) => sum + readCalls(logDir, s).reduce((a, c) => a + (c.costUsd ?? 0), 0), 0);
}

export function buildSummary(state) {
  const logDir = state.logDir;
  const callsByStage = {};
  const costByStage = {};
  const snaps = { llm: new Set(), jev: new Set() };
  for (const s of STAGES) {
    const calls = readCalls(logDir, s);
    callsByStage[s] = calls.length;
    costByStage[s] = calls.reduce((a, c) => a + (c.costUsd ?? 0), 0);
    for (const c of calls) if (c.snapshot && snaps[c.kind]) snaps[c.kind].add(c.snapshot);
  }
  const evalFile = path.join(RESULTS, "eval-summary.json");
  let evalSummary = null;
  if (existsSync(evalFile)) {
    try {
      evalSummary = JSON.parse(readFileSync(evalFile, "utf8"));
    } catch {
      evalSummary = null;
    }
  }
  return {
    runId: state.runId,
    startedAt: state.startedAt,
    finishedAt: new Date().toISOString(),
    llmModel: state.llmModel,
    llmSnapshotsSeen: [...snaps.llm],
    jevModel: state.jevModel,
    jevSnapshotsSeen: [...snaps.jev],
    callsByStage,
    costByStage,
    totalCostUsd: Object.values(costByStage).reduce((a, b) => a + b, 0),
    stages: state.stages,
    eval: evalSummary,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stateFile = path.join(RESULTS, "runner-state.json");
  if (!existsSync(stateFile)) {
    console.error("real-endpoint-summary: test-results/runner-state.json missing (run via npm test)");
    process.exit(1);
  }
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  const summary = buildSummary(state);
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(path.join(RESULTS, "real-endpoint-summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}
