// `npm run eval:tune -- --report <file> [--write]` (ADR 005 §3.4, T18).
// Offline analysis of a saved eval report (no model calls): sweeps the Jev thresholds, recomputes the route with the
// real domain code (evaluateThresholds + route) and ranks candidates by wrong auto decisions, then human-route volume.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createJiti } from "jiti";

const APP = process.cwd();
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const reportArg = opt("report");
if (!reportArg) {
  console.error("Usage: npm run eval:tune -- --report <eval/reports/<timestamp>.json> [--write]");
  process.exit(1);
}
const reportFile = path.resolve(reportArg);
if (!existsSync(reportFile)) {
  console.error(`Report not found: ${reportFile}`);
  process.exit(1);
}
const report = JSON.parse(readFileSync(reportFile, "utf8"));
if (report.filtered) console.warn("Warning: the report comes from a filtered run; the sweep covers only those cases.");

// The domain modules are TypeScript with `@/` imports; jiti loads them without a build step.
const jiti = createJiti(pathToFileURL(path.join(APP, "scripts", "eval-tune.mjs")).href, {
  alias: { "@/": `${path.join(APP, "src").replaceAll("\\", "/")}/` },
});
const { evaluateThresholds, loadThresholds } = await jiti.import(path.join(APP, "src/server/domain/thresholds.ts"));
const { route } = await jiti.import(path.join(APP, "src/server/domain/routing.ts"));

const thresholdsFile = path.resolve(APP, process.env.THRESHOLDS_FILE || "./config/decision-thresholds.json");
const current = loadThresholds(JSON.parse(readFileSync(thresholdsFile, "utf8")));

const RAW_KEYS = ["questionKey", "type", "pYes", "probabilities", "confidence", "refusal"];
const usable = report.results.filter((r) => r.ok && r.expected && r.findings);

function routeFor(r, cfg) {
  const rawJudgments = r.judgments.map((j) => Object.fromEntries(RAW_KEYS.map((k) => [k, j[k]])));
  const r6 = r.rules.find((x) => x.code === "R6");
  const evaluated = rawJudgments.length
    ? evaluateThresholds(rawJudgments, cfg, { caseType: r.caseType, r6Applicable: r6?.status === "pass" })
    : [];
  return route({
    caseType: r.caseType,
    rules: r.rules,
    findings: { caseType: r.caseType, findings: r.findings },
    jev: rawJudgments.length ? { status: "ok", judgments: evaluated } : { status: "unavailable" },
  });
}

function score(cfg) {
  let wrongAuto = 0;
  let human = 0;
  let routeMismatch = 0;
  for (const r of usable) {
    const out = routeFor(r, cfg);
    if (out.route === "human") human++;
    if (out.route !== r.expected.route) routeMismatch++;
    if (out.route === "auto" && !(r.expected.route === "auto" && r.expected.decision === out.decision)) wrongAuto++;
  }
  return { wrongAuto, human, routeMismatch };
}

const step = (from, to) => {
  const out = [];
  for (let v = Math.round(from * 100); v <= Math.round(to * 100); v += 5) out.push(v / 100);
  return out;
};
const round2 = (x) => Math.round(x * 100) / 100;

const candidates = [];
for (const yesMin of step(0.55, 0.9)) {
  for (const noMaxSide of step(0.55, 0.9)) {
    const noMax = round2(1 - noMaxSide); // noMax 0.45..0.10 mirrors the 0.55..0.90 confidence sweep
    for (const minTop of step(0.5, 0.95)) {
      const cfg = {
        ...current,
        noul: {
          known_issue_match: { yesMin, noMax },
          user_caused_damage: { yesMin, noMax },
        },
        choice: {
          recommended_decision: { minTop },
          next_step: { minTop },
        },
      };
      candidates.push({ yesMin, noMax, minTop, cfg, ...score(cfg) });
    }
  }
}

const dist = (c) =>
  Math.abs(c.yesMin - current.noul.known_issue_match.yesMin) +
  Math.abs(c.noMax - current.noul.known_issue_match.noMax) +
  Math.abs(c.minTop - current.choice.recommended_decision.minTop);
// Ties are broken by staying close to the current thresholds.
candidates.sort(
  (a, b) => a.wrongAuto - b.wrongAuto || a.human - b.human || a.routeMismatch - b.routeMismatch || dist(a) - dist(b),
);

const baseline = score(current);
console.log(`Report: ${reportFile}`);
console.log(`Cases used: ${usable.length} of ${report.results.length} (pipeline failures are skipped)`);
console.log(
  `Current thresholds (yesMin ${current.noul.known_issue_match.yesMin}, noMax ${current.noul.known_issue_match.noMax}, minTop ${current.choice.recommended_decision.minTop}): ` +
    `wrong auto ${baseline.wrongAuto}, human ${baseline.human}, route mismatches ${baseline.routeMismatch}`,
);
console.log("\nTop 5 candidates (wrong auto decisions, then human-route volume, then route mismatches):");
for (const [i, c] of candidates.slice(0, 5).entries()) {
  console.log(
    `${i + 1}. yesMin ${c.yesMin} noMax ${c.noMax} minTop ${c.minTop} -> wrong auto ${c.wrongAuto}, human ${c.human}, route mismatches ${c.routeMismatch}`,
  );
}

if (flag("write")) {
  const best = candidates[0];
  const next = {
    ...JSON.parse(readFileSync(thresholdsFile, "utf8")),
    tunedOn: {
      runId: path.basename(reportFile, ".json"),
      date: new Date().toISOString().slice(0, 10),
      caseCount: usable.length,
    },
    noul: best.cfg.noul,
    choice: best.cfg.choice,
  };
  loadThresholds(next); // throws when the schema rejects it
  writeFileSync(thresholdsFile, JSON.stringify(next, null, 2) + "\n");
  console.log(`\nWrote ${thresholdsFile} (tunedOn ${JSON.stringify(next.tunedOn)})`);
} else {
  console.log("\nDry run: pass --write to store the best candidate in config/decision-thresholds.json.");
}
