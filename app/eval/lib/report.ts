import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CaseResult, Gate, Group } from "./evaluate";

export interface EvalReport {
  generatedAt: string;
  filtered: boolean;
  casesFile: string;
  costUsd: number;
  gates: Gate[];
  perReason: Group[];
  perCaseType: Group[];
  perTag: Group[];
  results: CaseResult[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function judgmentLine(j: unknown): string {
  const x = j as {
    questionKey: string;
    value: string;
    probability: number | null;
    pYes: number | null;
    probabilities: Record<string, number> | null;
  };
  const probs = x.probabilities ? JSON.stringify(x.probabilities) : `pYes=${x.pYes}`;
  return `${x.questionKey}=${x.value} (${x.probability === null ? "-" : x.probability.toFixed(2)}; ${probs})`;
}

export function renderMarkdown(r: EvalReport): string {
  const L: string[] = [];
  L.push(
    `# Eval report ${r.generatedAt}`,
    "",
    `Cases: ${r.results.length}${r.filtered ? " (filtered, gates skipped)" : ""}; cost USD ${r.costUsd.toFixed(4)}; file ${r.casesFile}`,
    "",
  );
  if (!r.filtered) {
    L.push("## Gates", "", "| Gate | Value | Threshold | Result | Detail |", "|---|---|---|---|---|");
    for (const g of r.gates) {
      L.push(`| ${g.name} | ${g.value.toFixed(3)} | ${g.threshold} | ${g.passed ? "PASS" : "FAIL"} | ${g.detail} |`);
    }
    L.push("");
  }
  const sections: [string, Group[]][] = [
    ["Accuracy per reason category", r.perReason],
    ["Accuracy per case type", r.perCaseType],
    ["Accuracy per tag", r.perTag],
  ];
  for (const [title, groups] of sections) {
    L.push(`## ${title}`, "", "| Key | Correct | Total | Accuracy |", "|---|---|---|---|");
    for (const g of groups) L.push(`| ${g.name} | ${g.correct} | ${g.total} | ${pct(g.accuracy)} |`);
    L.push("");
  }
  L.push("## Per case", "", "| Id | Expected (branch) | Actual | Latency s | Cost USD | OK |", "|---|---|---|---|---|---|");
  for (const c of r.results) {
    const exp = c.expected ? `${c.expected.decision ?? "-"}/${c.expected.route} (${c.branch})` : "-";
    const act = c.actual ? `${c.actual.decision ?? "-"}/${c.actual.route}` : `ERROR ${c.error ?? ""}`;
    const good = c.ok && c.decisionMatch && c.routeMatch;
    L.push(
      `| ${c.id} | ${exp} | ${act} | ${(c.latencyMs / 1000).toFixed(1)} | ${c.costUsd === null ? "-" : c.costUsd.toFixed(4)} | ${good ? "yes" : "NO"} |`,
    );
  }
  L.push("");
  const failed = r.results.filter((c) => !(c.ok && c.decisionMatch && c.routeMatch));
  L.push(`## Failed cases (${failed.length})`, "");
  for (const c of failed) {
    L.push(`### ${c.id} - ${c.title}`, "");
    L.push(`- tags: ${c.tags.join(", ")}`);
    if (!c.ok) L.push(`- pipeline error: ${c.error}`);
    L.push(`- expected: ${JSON.stringify(c.expected)} (branch ${c.branch})`);
    L.push(`- actual: ${JSON.stringify(c.actual)}; reason codes: ${c.reasonCodes.join(", ") || "-"}`);
    L.push(`- findings: ${JSON.stringify(c.findings)}`);
    L.push(`- rules: ${(c.rules as { code: string; status: string }[]).map((x) => `${x.code}=${x.status}`).join(", ")}`);
    L.push(`- judgments: ${c.judgments.map(judgmentLine).join("; ") || "none"}`, "");
  }
  return L.join("\n");
}

/** Writes eval/reports/<timestamp>.json and .md; returns the .json path. */
export function writeReport(report: EvalReport, dir: string): string {
  mkdirSync(dir, { recursive: true });
  const stamp = report.generatedAt.replace(/[:.]/g, "-");
  const json = path.join(dir, `${stamp}.json`);
  writeFileSync(json, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(path.join(dir, `${stamp}.md`), renderMarkdown(report));
  return json;
}
