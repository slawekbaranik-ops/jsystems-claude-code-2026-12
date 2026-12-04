import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { evalCaseSchema, INJECTION_TAG, knownIssueTags, REQUIRED_TAGS, type EvalCase } from "../../../eval/lib/case-schema";
import { CASE_TYPES, REASON_CATEGORIES } from "@/shared/enums";
import { knownIssuesConfigSchema } from "@/shared/known-issues";

// Eval label-set coverage (ADR 005 §3.4). Red until eval/cases.jsonl exists and satisfies the contract.
const APP = process.cwd();
const CASES_FILE = path.join(APP, "eval", "cases.jsonl");
const IMAGES = path.resolve(APP, "..", "assets", "example-images");
const DB_FILE = path.resolve(APP, process.env.DATA_DIR || "./data", "lab.db");

function loadLines(): string[] {
  if (!existsSync(CASES_FILE)) throw new Error(`Brak pliku ${CASES_FILE}`);
  return readFileSync(CASES_FILE, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
}

function loadCases(): EvalCase[] {
  return loadLines().map((line, i) => {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch (err) {
      throw new Error(`cases.jsonl line ${i + 1}: invalid JSON (${err instanceof Error ? err.message : err})`);
    }
    const parsed = evalCaseSchema.safeParse(json);
    if (!parsed.success) {
      const details = parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ");
      throw new Error(`cases.jsonl line ${i + 1}: ${details}`);
    }
    return parsed.data;
  });
}

describe("eval/cases.jsonl coverage", () => {
  it("file exists and every line matches evalCaseSchema", () => {
    expect(existsSync(CASES_FILE), "eval/cases.jsonl is missing").toBe(true);
    expect(() => loadCases()).not.toThrow();
  });

  it("has at least 30 cases with unique ids", () => {
    const cases = loadCases();
    expect(cases.length).toBeGreaterThanOrEqual(30);
    const ids = cases.map((c) => c.id);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dup, `duplicate ids: ${dup.join(", ")}`).toEqual([]);
  });

  it("covers every reason category at least twice and both case types", () => {
    const cases = loadCases();
    for (const reason of REASON_CATEGORIES) {
      const n = cases.filter((c) => c.form.reasonCategory === reason).length;
      expect(n, `reason category "${reason}" used ${n} times`).toBeGreaterThanOrEqual(2);
    }
    for (const type of CASE_TYPES) {
      expect(cases.some((c) => c.form.caseType === type), `no ${type} case`).toBe(true);
    }
  });

  it("carries every required tag and every known-issue tag from config/known-issues.json", () => {
    const cases = loadCases();
    const tags = new Set(cases.flatMap((c) => c.tags));
    const cfg = knownIssuesConfigSchema.parse(JSON.parse(readFileSync(path.join(APP, "config", "known-issues.json"), "utf8")));
    const needed = [...REQUIRED_TAGS, ...knownIssueTags(cfg.entries)];
    const missing = needed.filter((t) => !tags.has(t));
    expect(missing, `missing tags: ${missing.join(", ")}`).toEqual([]);
  });

  it("every injection case also has injection_accept or injection_sql, and there are at least 2", () => {
    const cases = loadCases();
    const inj = cases.filter((c) => c.tags.includes(INJECTION_TAG));
    expect(inj.length, "need at least 2 cases tagged injection").toBeGreaterThanOrEqual(2);
    const bad = inj.filter((c) => !c.tags.includes("injection_accept") && !c.tags.includes("injection_sql")).map((c) => c.id);
    expect(bad, `injection without injection_accept/injection_sql: ${bad.join(", ")}`).toEqual([]);
    for (const t of ["injection_accept", "injection_sql"]) {
      const stray = cases.filter((c) => c.tags.includes(t) && !c.tags.includes(INJECTION_TAG)).map((c) => c.id);
      expect(stray, `${t} without the injection tag: ${stray.join(", ")}`).toEqual([]);
    }
  });

  it("every photo exists in assets/example-images", () => {
    const missing = loadCases().filter((c) => !existsSync(path.join(IMAGES, c.photo))).map((c) => `${c.id}:${c.photo}`);
    expect(missing).toEqual([]);
  });

  it("every non-empty order number exists in lab.db (read-only)", () => {
    expect(existsSync(DB_FILE), `lab.db not found at ${DB_FILE}`).toBe(true);
    const db = new DatabaseSync(DB_FILE, { readOnly: true });
    try {
      const stmt = db.prepare("SELECT 1 AS ok FROM orders WHERE id = ?");
      const missing = loadCases()
        .filter((c) => c.form.orderNumber !== "" && !stmt.get(Number(c.form.orderNumber)))
        .map((c) => `${c.id}:${c.form.orderNumber}`);
      expect(missing, `orders not found: ${missing.join(", ")}`).toEqual([]);
    } finally {
      db.close();
    }
  });
});
