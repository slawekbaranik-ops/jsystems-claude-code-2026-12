// `npm test` — ADR 005 §3.1 stages 0-7, fail-fast. Real endpoints only (ADR 006 B-01).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { totalCost } from "./real-endpoint-summary.mjs";

const COST_LIMIT_USD = 5;
const RESULTS = path.resolve("test-results");
const LLM_MODEL = process.env.LLM_MODEL || "openai/gpt-6-luna";
const JEV_MODEL = process.env.JEV_MODEL || "typesafe/jev-1.13";
const NAMES = ["preflight", "no-fakes guard", "static", "unit", "integration", "eval", "e2e", "summary"];

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Real-endpoint tests require OPENROUTER_API_KEY");
  process.exit(1);
}

const runId = new Date().toISOString().replace(/[:.]/g, "-");
const logDir = path.join(RESULTS, "real-calls", runId);
const startedAt = new Date().toISOString();
const stages = NAMES.map((name, n) => ({ n, name, status: "not_run", durationMs: 0 }));
const childEnv = { ...process.env, RUN_ID: runId, REAL_CALL_LOG_DIR: logDir };

mkdirSync(logDir, { recursive: true });
rmSync(path.join(RESULTS, "eval-summary.json"), { force: true });

function writeState() {
  writeFileSync(
    path.join(RESULTS, "runner-state.json"),
    JSON.stringify({ runId, startedAt, logDir, llmModel: LLM_MODEL, jevModel: JEV_MODEL, stages }, null, 2),
  );
}

function runSummary() {
  return spawnSync("node scripts/real-endpoint-summary.mjs", { shell: true, stdio: "inherit", env: childEnv }).status ?? 1;
}

function finish(code) {
  writeState();
  if (stages[7].status === "not_run") runSummary();
  process.exit(code);
}

function sh(cmd, extraEnv = {}) {
  return spawnSync(cmd, { shell: true, stdio: "inherit", env: { ...childEnv, ...extraEnv } }).status ?? 1;
}

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}
const countFiles = (dir, re) => [...walk(dir)].filter((f) => re.test(f)).length;

function hashDir(dir) {
  const h = createHash("sha256");
  for (const f of [...walk(dir)].sort()) {
    h.update(path.relative(dir, f));
    h.update(readFileSync(f));
  }
  return h.digest("hex");
}

function checkCost() {
  const cost = totalCost(logDir);
  if (cost > COST_LIMIT_USD) {
    console.error("Koszt przebiegu przekroczył USD 5 — zatrzymano (B-10)");
    finish(3);
  }
}

// TAC-005-06: developer data/ must stay untouched.
const dataBefore = existsSync("data") ? hashDir("data") : null;

async function stage(n, fn) {
  console.log(`\n== Stage ${n}: ${NAMES[n]} ==`);
  const t0 = Date.now();
  const r = await fn();
  stages[n].durationMs = Date.now() - t0;
  stages[n].status = r === "empty" ? "empty" : r === 0 ? "passed" : "failed";
  console.log(`-- Stage ${n} ${stages[n].status} in ${stages[n].durationMs} ms`);
  writeState();
  if (stages[n].status === "failed") finish(typeof r === "number" && r > 0 ? r : 1);
}

async function listIds(url, key) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return (await res.json()).data ?? [];
}
const matches = (item, model) => item.id === model || (item.canonical_slug ?? "").startsWith(model);

writeState();

await stage(0, async () => {
  const key = process.env.OPENROUTER_API_KEY;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } });
    if (res.status !== 200) {
      console.error(`Preflight: GET /api/v1/key returned ${res.status}, expected 200`);
      return 1;
    }
    console.log("preflight: OpenRouter key accepted (GET /api/v1/key -> 200)");
    for (const [label, model, url] of [
      ["LLM_MODEL", LLM_MODEL, "https://openrouter.ai/api/v1/models"],
      ["JEV_MODEL", JEV_MODEL, "https://openrouter.ai/api/v1/models?output_modalities=decisions"],
    ]) {
      const found = (await listIds(url, key)).find((m) => matches(m, model));
      if (!found) {
        console.error(`Preflight: ${label}=${model} not found in ${url}`);
        return 1;
      }
      console.log(`preflight: ${label}=${model} matched id=${found.id} canonical_slug=${found.canonical_slug ?? "-"}`);
    }
  } catch (err) {
    console.error("Preflight failed:", err instanceof Error ? err.message : err);
    return 1;
  }
  if (existsSync("scripts/seed.mjs")) {
    rmSync(path.join(RESULTS, "data-template"), { recursive: true, force: true });
    return sh("node scripts/seed.mjs", { DATA_DIR: "test-results/data-template" });
  }
  console.log("seed: not yet available");
  return 0;
});

await stage(1, () => sh("node scripts/no-fakes-guard.mjs"));

await stage(2, () => sh("npm run typecheck") || sh("npm run lint"));

await stage(3, () => sh("npx vitest run --project unit"));

await stage(4, () => {
  const empty = countFiles("tests/integration", /\.test\.ts$/) === 0;
  const code = sh("npx vitest run --project integration --passWithNoTests", { TEST_STAGE: "integration" });
  return code === 0 && empty ? "empty" : code;
});
checkCost();

await stage(5, () => {
  const empty = countFiles("eval", /\.eval\.ts$/) === 0;
  const code = sh("npx vitest run --project eval --passWithNoTests", { TEST_STAGE: "eval" });
  return code === 0 && empty ? "empty" : code;
});
checkCost();

await stage(6, () => {
  const empty = countFiles("tests/e2e", /\.(spec|test)\.(ts|js|mts|mjs)$/) === 0;
  const e2eData = path.join(RESULTS, "e2e-data");
  rmSync(e2eData, { recursive: true, force: true });
  const template = path.join(RESULTS, "data-template");
  if (existsSync(template)) cpSync(template, e2eData, { recursive: true });
  else mkdirSync(e2eData, { recursive: true });
  const code = sh("npx playwright test --pass-with-no-tests", { TEST_STAGE: "e2e", E2E_DATA_DIR: e2eData });
  return code === 0 && empty ? "empty" : code;
});
checkCost();

await stage(7, () => {
  stages[7].status = "passed"; // so the summary file records it; corrected below if the script fails
  writeState();
  return runSummary();
});

const dataAfter = existsSync("data") ? hashDir("data") : null;
if (dataBefore !== dataAfter) {
  console.error("TAC-005-06: app/data/ was modified during the test run");
  process.exit(4);
}
console.log("\nnpm test: all stages passed");
process.exit(0);
