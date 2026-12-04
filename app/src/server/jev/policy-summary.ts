import { readFileSync } from "node:fs";
import path from "node:path";
import type { CaseType } from "@/shared/enums";

const HEADING = "## Skrót dla modelu decyzyjnego";

/** Reads the bullet lines under "## Skrót dla modelu decyzyjnego" of the case type's policy (CRLF-safe). */
export function loadPolicySummary(policiesDir: string, caseType: CaseType): string[] {
  const file = caseType === "return" ? "returns-policy.md" : "complaints-policy.md";
  const text = readFileSync(path.join(policiesDir, file), "utf8").replace(/\r\n/g, "\n");
  const idx = text.indexOf(HEADING);
  if (idx < 0) return [];
  const rest = text.slice(idx + HEADING.length).split("\n");
  const lines: string[] = [];
  for (const raw of rest) {
    if (raw.startsWith("## ")) break;
    const line = raw.replace(/^-\s*/, "").trim();
    if (line) lines.push(line);
  }
  return lines;
}
