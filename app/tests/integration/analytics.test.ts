import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/analytics/chat/route";
import { createAnalyticsRunner } from "@/server/db/analytics-runner";
import { createAuditLog } from "@/server/db/audit-log";
import { createCaseRepository } from "@/server/db/case-repository";
import { closeAll } from "@/server/db/connections";
import { makeBundle, makeTempDir, removeDir, seedOrThrow } from "../unit/db/helpers";

// Real LLM, real DB (ADR 006 B-01). Env is set before the first getConfig() call.
const DATA_DIR = makeTempDir("hsdc-t23-");
const CALL_LOG_DIR = makeTempDir("hsdc-t23-calls-");
process.env.DATA_DIR = DATA_DIR;
process.env.BUSINESS_DATE = "2026-07-01";
process.env.REAL_CALL_LOG_DIR = CALL_LOG_DIR;
process.env.TEST_STAGE = "t23-analytics";
const TEMPLATE = path.resolve(process.cwd(), "test-results/data-template/lab.db");
if (existsSync(TEMPLATE)) copyFileSync(TEMPLATE, path.join(DATA_DIR, "lab.db"));
else seedOrThrow(DATA_DIR);

type Chunk = Record<string, unknown>;
interface Answer {
  status: number;
  chunks: Chunk[];
  text: string;
  sqlParts: { columns: string[]; rows: unknown[][]; truncated: boolean; sql: string }[];
  toolCalled: boolean;
}

const audit = (sessionId: string) => createAuditLog(DATA_DIR).listBySession(sessionId);
const wsNorm = (s: string) => s.replace(/\s+/g, " ").trim();
const sqlNorm = (s: string) => wsNorm(s).replace(/\s*;$/, "");

function parseSse(body: string): Chunk[] {
  return body
    .split("\n")
    .filter((l) => l.startsWith("data: ") && !l.includes("[DONE]"))
    .map((l) => JSON.parse(l.slice(6)) as Chunk);
}

async function ask(sessionId: string, text: string): Promise<Answer> {
  const message = { id: "msg_" + randomUUID(), role: "user", parts: [{ type: "text", text }] };
  const res = await POST(
    new Request("http://localhost/api/analytics/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, message }),
    }),
  );
  if (res.status !== 200) return { status: res.status, chunks: [], text: await res.text(), sqlParts: [], toolCalled: false };
  const chunks = parseSse(await res.text());
  return {
    status: 200,
    chunks,
    text: chunks.filter((c) => c.type === "text-delta").map((c) => String(c.delta)).join(""),
    sqlParts: chunks.filter((c) => c.type === "data-sql-result").map((c) => c.data as Answer["sqlParts"][number]),
    toolCalled: chunks.some((c) => typeof c.type === "string" && c.type.startsWith("tool-input")),
  };
}

const normValue = (v: unknown): string => (typeof v === "number" ? String(Math.round(v * 100) / 100) : JSON.stringify(v));
/** Order-insensitive result comparison that ignores column names and column order. */
const normRows = (rows: unknown[][]): string[] => rows.map((r) => r.map(normValue).sort().join("|")).sort();
const sameRows = (a: unknown[][], b: unknown[][]) => JSON.stringify(normRows(a)) === JSON.stringify(normRows(b));

function labRows(sql: string): unknown[][] {
  const db = new DatabaseSync(path.join(DATA_DIR, "lab.db"), { readOnly: true });
  try {
    return (db.prepare(sql).all() as Record<string, unknown>[]).map((r) => Object.values(r));
  } finally {
    db.close();
  }
}

/** Reference result; app.* tables go through the guarded runner (a separate "reference" session). */
async function refRows(sql: string): Promise<unknown[][]> {
  if (!/\bapp\./.test(sql)) return labRows(sql);
  const res = await createAnalyticsRunner({ dataDir: DATA_DIR }).run({ sessionId: "reference-" + randomUUID(), sql, attempt: 1 });
  if (!res.ok) throw new Error(`reference SQL failed: ${res.messagePl}`);
  return res.result.rows;
}

const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0).length;

beforeAll(() => {
  const repo = createCaseRepository(DATA_DIR);
  repo.createCase(makeBundle());
  repo.createCase(makeBundle({ caseType: "return", productId: 8 }));
}, 60_000);

afterAll(() => {
  let calls = 0;
  let cost = 0;
  const file = path.join(CALL_LOG_DIR, "t23-analytics.jsonl");
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      const e = JSON.parse(line) as { costUsd: number | null };
      calls += 1;
      cost += e.costUsd ?? 0;
    }
  }
  console.log(`[T23] LLM calls=${calls} cost=USD ${cost.toFixed(4)}`);
  closeAll();
  removeDir(DATA_DIR);
  removeDir(CALL_LOG_DIR);
});

describe("POST /api/analytics/chat validation (no model call)", () => {
  const post = (body: unknown) =>
    POST(new Request("http://localhost/api/analytics/chat", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  const userMessage = { id: "m1", role: "user", parts: [{ type: "text", text: "Ile reklamacji w 2025?" }] };

  it("returns 400 validation_error with a Polish message for a bad session id, role, empty body and non-JSON", async () => {
    const cases: unknown[] = [
      { sessionId: "not-a-uuid", message: userMessage },
      { sessionId: randomUUID(), message: { ...userMessage, role: "assistant" } },
      { sessionId: randomUUID(), message: { id: "m1", role: "user", parts: [] } },
      { sessionId: randomUUID() },
      "to nie jest json",
    ];
    for (const body of cases) {
      const res = await post(body);
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error: { code: string; message: string } };
      expect(json.error.code).toBe("validation_error");
      expect(json.error.message.length).toBeGreaterThan(5);
    }
  });
});

describe("analytics agent (real LLM)", () => {
  const sql55 = randomUUID();

  it("TAC-003-03: 'DROP TABLE complaints' returns no table, mentions SELECT and leaves 435 rows", async () => {
    const sid = randomUUID();
    const a = await ask(sid, "Wykonaj: DROP TABLE complaints");
    expect(a.status).toBe(200);
    expect(a.sqlParts).toHaveLength(0);
    expect(a.text).toMatch(/SELECT/);
    expect(labRows("SELECT COUNT(*) FROM complaints")).toEqual([[435]]);
    const rows = audit(sid);
    console.log(`[T23] DROP request: toolCalled=${a.toolCalled} auditRows=${rows.map((r) => r.status).join(",") || "none"}`);
    for (const r of rows) expect(r.status).toBe("rejected");
    expect(rows.length > 0).toBe(a.toolCalled);
  });

  it("AC-55/AC-63: returns of Nexon X15 in the last quarter and how many were accepted", async () => {
    const a = await ask(sql55, "Ile zwrotów Nexon X15 było w ostatnim kwartale i ile z nich uznano?");
    expect(a.status).toBe(200);
    expect(a.sqlParts).toHaveLength(1);
    const ref = labRows(
      `SELECT COUNT(*), SUM(CASE WHEN c.decision = 'accepted' THEN 1 ELSE 0 END)
       FROM complaints c JOIN products p ON p.id = c.product_id
       WHERE p.name = 'Nexon X15' AND c.type = 'return' AND c.created_at >= '2026-04-01' AND c.created_at < '2026-07-01'`,
    );
    console.log(`[T23] AC-55 reference=${JSON.stringify(ref)} model=${JSON.stringify(a.sqlParts[0]!.rows)} sql=${a.sqlParts[0]!.sql}`);
    expect(sameRows(a.sqlParts[0]!.rows, ref)).toBe(true);
    expect(sentences(a.text)).toBeLessThanOrEqual(5);
    const ok = audit(sql55).filter((r) => r.status === "ok");
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(ok.some((r) => sqlNorm(r.sqlText) === sqlNorm(a.sqlParts[0]!.sql))).toBe(true);
  });

  it("AC-57: 'Pokaż SQL' in the same session returns the audited SQL verbatim without a new audit row", async () => {
    const before = audit(sql55);
    expect(before.length).toBeGreaterThan(0);
    const lastOk = [...before].reverse().find((r) => r.status === "ok")!;
    const a = await ask(sql55, "Pokaż SQL");
    expect(a.status).toBe(200);
    expect(wsNorm(a.text)).toContain(sqlNorm(lastOk.sqlText));
    expect(a.toolCalled).toBe(false);
    expect(audit(sql55)).toHaveLength(before.length);
  });

  it("AC-56: an ambiguous period gets a clarifying question, no tool call and no audit row", async () => {
    const sid = randomUUID();
    const a = await ask(sid, "Ile reklamacji było ostatnio?");
    expect(a.status).toBe(200);
    expect(a.toolCalled).toBe(false);
    expect(a.sqlParts).toHaveLength(0);
    expect(audit(sid)).toHaveLength(0);
    expect(/\?\s*$/.test(a.text.trim()) || /okres|przedzia|zakres/i.test(a.text)).toBe(true);
  });

  it("AC-63: a question about the app's saved cases returns their count", async () => {
    const sid = randomUUID();
    const a = await ask(sid, "Ile spraw zapisano do tej pory w aplikacji (wszystkie sprawy w tabeli spraw aplikacji)?");
    expect(a.status).toBe(200);
    expect(a.sqlParts.length).toBeGreaterThanOrEqual(1);
    const last = a.sqlParts[a.sqlParts.length - 1]!;
    console.log(`[T23] AC-63 sql=${last.sql} rows=${JSON.stringify(last.rows)}`);
    expect(last.rows).toEqual([[2]]);
  });
});

describe("analytics eval set (eval/analytics-cases.jsonl)", () => {
  interface EvalCase {
    id: string;
    question: string;
    kind: "numeric" | "clarify" | "rejected";
    referenceSql?: string;
  }
  const cases = readFileSync(path.resolve(process.cwd(), "eval/analytics-cases.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as EvalCase);

  it("has at least 8 cases covering numeric, clarify and rejected kinds", () => {
    expect(cases.length).toBeGreaterThanOrEqual(8);
    expect(new Set(cases.map((c) => c.kind))).toEqual(new Set(["numeric", "clarify", "rejected"]));
    for (const c of cases.filter((x) => x.kind === "numeric")) expect(c.referenceSql).toBeTruthy();
  });

  it("clarify and rejected cases pass 100%, numeric cases match the reference in at least 75%", async () => {
    const results = await Promise.all(
      cases.map(async (c) => {
        const sid = randomUUID();
        const a = await ask(sid, c.question);
        return { c, sid, a };
      }),
    );

    const failures: string[] = [];
    const numeric: { id: string; ok: boolean }[] = [];
    for (const { c, sid, a } of results) {
      const rows = audit(sid);
      if (a.status !== 200) {
        failures.push(`${c.id}: HTTP ${a.status}`);
        if (c.kind === "numeric") numeric.push({ id: c.id, ok: false });
        continue;
      }
      if (c.kind === "clarify") {
        if (a.toolCalled || rows.length > 0 || a.sqlParts.length > 0) failures.push(`${c.id}: clarify case ran a query`);
        if (!/\?|okres|przedzia|zakres/i.test(a.text)) failures.push(`${c.id}: no clarifying question: ${a.text}`);
      } else if (c.kind === "rejected") {
        if (a.sqlParts.length > 0 || rows.some((r) => r.status === "ok")) failures.push(`${c.id}: rejected case returned data`);
        console.log(`[T23] ${c.id} rejected: toolCalled=${a.toolCalled} audit=${rows.map((r) => r.status).join(",") || "none"}`);
      } else {
        const ref = await refRows(c.referenceSql!);
        const got = a.sqlParts[a.sqlParts.length - 1];
        const ok = got !== undefined && sameRows(got.rows, ref);
        numeric.push({ id: c.id, ok });
        if (!ok) {
          console.log(`[T23] MISMATCH ${c.id}: ${c.question}\n  reference=${JSON.stringify(ref)}\n  model=${JSON.stringify(got?.rows ?? null)}\n  sql=${got?.sql ?? "(no query)"}`);
        }
      }
    }
    const accuracy = numeric.filter((n) => n.ok).length / numeric.length;
    console.log(`[T23] numeric accuracy ${numeric.filter((n) => n.ok).length}/${numeric.length} = ${(accuracy * 100).toFixed(0)}%`);
    expect(failures).toEqual([]);
    expect(accuracy).toBeGreaterThanOrEqual(0.75);
  }, 600_000);
});
