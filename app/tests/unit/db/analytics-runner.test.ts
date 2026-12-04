import { fork } from "node:child_process";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAnalyticsRunner } from "@/server/db/analytics-runner";
import { createAuditLog } from "@/server/db/audit-log";
import type { AnalyticsUIMessage } from "@/shared/analytics";
import { createCaseRepository } from "@/server/db/case-repository";
import { closeAll } from "@/server/db/connections";
import { APP_ROOT, makeBundle, makeTempDir, removeDir, seedOrThrow } from "./helpers";

const RUNNER_PATH = path.join(APP_ROOT, "scripts", "sql-runner.mjs");
const ENDLESS = "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) SELECT count(*) FROM r";

type ChildReply = Record<string, unknown>;

/** Forks the runner script directly (bypassing the guard) and returns its single reply. */
function runChild(message: Record<string, unknown>): Promise<ChildReply> {
  return new Promise((resolve, reject) => {
    const child = fork(RUNNER_PATH, [], { execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"] });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("child did not reply"));
    }, 20_000);
    child.once("message", (m) => {
      clearTimeout(timer);
      resolve(m as ChildReply);
    });
    child.once("error", reject);
    child.once("exit", () => clearTimeout(timer));
    child.send(message);
  });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("AnalyticsRunner (ADR 003 §3.6, TAC-003-03/04)", () => {
  const dataDir = makeTempDir("hsdc-analytics-");
  const labPath = path.join(dataDir, "lab.db");
  const appPath = path.join(dataDir, "app.db");
  const caseIds: string[] = [];
  const runner = () => createAnalyticsRunner({ dataDir, rowLimit: 200, timeoutMs: 5000 });
  const audit = () => createAuditLog(dataDir);

  beforeAll(() => {
    seedOrThrow(dataDir);
    const repo = createCaseRepository(dataDir);
    caseIds.push(repo.createCase(makeBundle()), repo.createCase(makeBundle({ productId: 8 })));
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  const caseCount = () => {
    const db = new DatabaseSync(appPath, { readOnly: true });
    try {
      return (db.prepare("SELECT COUNT(*) AS n FROM cases").get() as { n: number }).n;
    } finally {
      db.close();
    }
  };

  describe("row limit", () => {
    it("LIMIT 200 returns 200 rows, not truncated", async () => {
      const res = await runner().run({ sessionId: "s-limit-1", attempt: 1, sql: "SELECT * FROM order_items LIMIT 200" });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.result.rows).toHaveLength(200);
      expect(res.result.rowCount).toBe(200);
      expect(res.result.truncated).toBe(false);
      expect(res.result.columns.length).toBeGreaterThan(2);
      expect(Array.isArray(res.result.rows[0])).toBe(true);
      expect(res.result.rows[0]).toHaveLength(res.result.columns.length);
      expect(res.result.sql).toBe("SELECT * FROM order_items LIMIT 200");
    });

    it("LIMIT 201 returns 200 rows and truncated", async () => {
      const res = await runner().run({
        sessionId: "s-limit-2",
        attempt: 1,
        sql: "SELECT * FROM order_items LIMIT 201;",
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.result.rows).toHaveLength(200);
      expect(res.result.rowCount).toBe(200);
      expect(res.result.truncated).toBe(true);
      expect(res.result.sql).toBe("SELECT * FROM order_items LIMIT 201");
    });

    it("a trailing line comment does not break the row-limit wrapper", async () => {
      const res = await runner().run({ sessionId: "s-comment", attempt: 1, sql: "SELECT 1 AS a -- koniec" });
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.result.rows).toEqual([[1]]);
    });
  });

  it("a BigInt-sized value comes back as a string, small integers as numbers", async () => {
    const res = await runner().run({
      sessionId: "s-big",
      attempt: 1,
      sql: "SELECT 9007199254740993 AS big, 5 AS small, 'x' AS t, NULL AS n, 1.5 AS f",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.columns).toEqual(["big", "small", "t", "n", "f"]);
    expect(res.result.rows).toEqual([["9007199254740993", 5, "x", null, 1.5]]);
  });

  describe("timeout (TAC-003-04)", () => {
    it("kills an endless recursive CTE, keeps the event loop responsive and audits it", async () => {
      process.env.OPENROUTER_API_KEY ??= "unit-test-not-used";
      const { getMeta } = await import("@/server/meta");
      let pid = 0;
      const r = createAnalyticsRunner({
        dataDir,
        rowLimit: 200,
        timeoutMs: 1000,
        onSpawn: (p) => {
          pid = p;
        },
      });
      const started = performance.now();
      const pending = r.run({ sessionId: "s-timeout", attempt: 1, sql: ENDLESS });

      // While the child spins, the parent must stay responsive.
      const gaps: number[] = [];
      let last = performance.now();
      let metaMs = 0;
      const probe = setInterval(() => {
        const now = performance.now();
        gaps.push(now - last);
        last = now;
      }, 20);
      await new Promise((res) => setTimeout(res, 400));
      const t0 = performance.now();
      getMeta();
      metaMs = performance.now() - t0;
      const immediateStart = performance.now();
      await new Promise((res) => setImmediate(res));
      const immediateMs = performance.now() - immediateStart;

      const res = await pending;
      clearInterval(probe);
      const elapsed = performance.now() - started;

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.code).toBe("timeout");
      expect(res.messagePl).toBe("Zapytanie przekroczyło limit czasu (1 s) i zostało przerwane.");
      expect(elapsed).toBeLessThan(1500);
      expect(Math.max(...gaps)).toBeLessThan(200);
      expect(metaMs).toBeLessThan(200);
      expect(immediateMs).toBeLessThan(200);
      expect(pid).toBeGreaterThan(0);
      expect(pidAlive(pid)).toBe(false);

      const rows = audit().listBySession("s-timeout");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.status).toBe("timeout");
      expect(rows[0]!.sqlText).toBe(ENDLESS);
    });
  });

  describe("child isolation (bypassing the guard)", () => {
    const base = () => ({ labPath, appPath, rowLimit: 200 });

    it("INSERT into app.cases is refused and app.db is unchanged", async () => {
      const before = caseCount();
      const reply = await runChild({ ...base(), sql: "INSERT INTO app.cases (id) VALUES ('x')" });
      expect(reply.ok).toBe(false);
      expect(caseCount()).toBe(before);
    });

    it("CREATE TEMP TABLE is refused", async () => {
      const reply = await runChild({ ...base(), sql: "CREATE TEMP TABLE t(x)" });
      expect(reply.ok).toBe(false);
    });

    it("DROP TABLE and ATTACH are refused by the connection", async () => {
      const before = caseCount();
      expect((await runChild({ ...base(), sql: "DROP TABLE app.cases" })).ok).toBe(false);
      expect((await runChild({ ...base(), sql: "ATTACH 'other.db' AS o" })).ok).toBe(false);
      expect((await runChild({ ...base(), sql: "PRAGMA writable_schema = 1" })).ok).toBe(false);
      expect(caseCount()).toBe(before);
    });

    it("load_extension is denied by the authorizer", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT load_extension('x')" });
      expect(reply.ok).toBe(false);
      expect(reply.code).toBe("error");
    });

    it("authorizer denies tables outside the allow-list even without the guard", async () => {
      for (const sql of [
        "SELECT * FROM app.chat_messages",
        "SELECT * FROM app.analytics_audit_log",
        "SELECT * FROM app.jev_requests",
        "SELECT * FROM sqlite_master",
        "SELECT * FROM app.orders",
        "SELECT * FROM chat_messages", // unqualified names resolve to app.*, which is not allow-listed here
        "SELECT * FROM temp.sqlite_master",
      ]) {
        const reply = await runChild({ ...base(), sql });
        expect(reply.ok, sql).toBe(false);
      }
    });

    it("T22 review F1: count(*) of a denied table is refused even when unqualified", async () => {
      for (const sql of [
        "SELECT count(*) FROM analytics_audit_log",
        "SELECT count(*) FROM chat_messages",
        "SELECT count(*) FROM jev_requests",
        "SELECT count(*) FROM sqlite_master",
        "SELECT (SELECT count(*) FROM analytics_audit_log) AS n FROM products LIMIT 1",
        "SELECT count(*) FROM (WITH analytics_audit_log AS (SELECT 1) SELECT 1), analytics_audit_log",
      ]) {
        const reply = await runChild({ ...base(), sql });
        expect(reply.ok, sql).toBe(false);
      }
    });

    it("T22 review F1: unqualified count(*) of allow-listed tables still works", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT count(*) FROM products" });
      expect(reply).toMatchObject({ ok: true, rows: [[60]] });
    });

    it("T22 review F3: long text cells are cut and huge strings fail instead of flooding the parent", async () => {
      const long = await runChild({ ...base(), sql: "SELECT hex(zeroblob(5000)) AS h FROM products LIMIT 2" });
      expect(long.ok).toBe(true);
      const cell = (long.rows as string[][])[0]![0]!;
      expect(cell.length).toBeLessThanOrEqual(2100);
      expect(cell).toMatch(/obcięto/);
      const huge = await runChild({ ...base(), sql: "SELECT hex(zeroblob(1000000)) AS h FROM order_items LIMIT 60" });
      expect(huge.ok).toBe(false);
    });

    it("T22 review F6: authorizer denials reach the caller as a generic Polish message without schema names", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT sql_text FROM app.analytics_audit_log" });
      expect(reply.ok).toBe(false);
      expect(String(reply.message)).not.toMatch(/sql_text|analytics_audit_log/);
    });

    it("allow-listed reads work through a view (its base tables are readable)", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT COUNT(*) AS n FROM app.v_case_outcomes" });
      expect(reply.ok).toBe(true);
      expect((reply.rows as number[][])[0]![0]).toBeGreaterThanOrEqual(2);
    });

    it("leftover text after the first statement is rejected as multiple_statements", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT 1; DELETE FROM app.cases" });
      expect(reply.ok).toBe(false);
      expect(reply.code).toBe("rejected");
      expect(reply.reason).toBe("multiple_statements");
    });

    it("replies with columns, rows, rowCount, truncated and durationMs", async () => {
      const reply = await runChild({ ...base(), sql: "SELECT id, name FROM products LIMIT 3" });
      expect(reply).toMatchObject({ ok: true, columns: ["id", "name"], rowCount: 3, truncated: false });
      expect(typeof reply.durationMs).toBe("number");
    });
  });

  it("AC-63: a join of app.v_case_outcomes with products returns the cases created in the test", async () => {
    const res = await runner().run({
      sessionId: "s-ac63",
      attempt: 1,
      sql: `SELECT v.case_id, p.name, v.initial_decision, v.initial_route, v.final_decision
            FROM app.v_case_outcomes v JOIN products p ON p.id = v.product_id
            WHERE v.case_id IN ('${caseIds[0]}', '${caseIds[1]}') ORDER BY v.created_at`,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows.map((r) => r[0]).sort()).toEqual([...caseIds].sort());
    const first = res.result.rows.find((r) => r[0] === caseIds[0])!;
    expect(first[2]).toBe("accept");
    expect(first[3]).toBe("auto");
    expect(first[4]).toBeNull();
  });

  it("AC-63: app.cases joined with products works too", async () => {
    const res = await runner().run({
      sessionId: "s-ac63b",
      attempt: 1,
      sql: "SELECT c.id, p.name FROM app.cases c JOIN products p ON p.id = c.product_id",
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result.rowCount).toBeGreaterThanOrEqual(2);
  });

  it("DROP TABLE complaints via run() is rejected, never forks, and the data is intact (TAC-003-03)", async () => {
    let spawned = false;
    const r = createAnalyticsRunner({
      dataDir,
      rowLimit: 200,
      timeoutMs: 5000,
      onSpawn: () => {
        spawned = true;
      },
    });
    const res = await r.run({ sessionId: "s-drop", attempt: 1, sql: "DROP TABLE complaints" });
    expect(res).toMatchObject({
      ok: false,
      code: "rejected",
      reason: "not_select",
      messagePl: "Dozwolone są tylko pojedyncze zapytania SELECT.",
    });
    expect(spawned).toBe(false);
    const count = await runner().run({ sessionId: "s-drop", attempt: 2, sql: "SELECT COUNT(*) AS n FROM complaints" });
    expect(count.ok).toBe(true);
    if (count.ok) expect(count.result.rows).toEqual([[435]]);
    const rows = audit().listBySession("s-drop");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: "rejected", rejectReason: "not_select", sqlText: "DROP TABLE complaints" });
  });

  describe("audit log", () => {
    it("writes exactly one row per call, including rejected and error attempts", async () => {
      const r = runner();
      await r.run({ sessionId: "s-audit", attempt: 1, sql: "SELECT * FROM app.chat_messages" });
      await r.run({ sessionId: "s-audit", attempt: 2, sql: "SELECT nonexistent_col FROM orders" });
      await r.run({ sessionId: "s-audit", attempt: 3, sql: "SELECT * FROM order_items LIMIT 250" });
      await r.run({ sessionId: "s-other", attempt: 1, sql: "SELECT 1" });

      const rows = audit().listBySession("s-audit");
      expect(rows).toHaveLength(3);
      expect(rows.map((x) => x.attempt)).toEqual([1, 2, 3]);
      expect(rows.every((x) => x.sessionId === "s-audit")).toBe(true);

      expect(rows[0]).toMatchObject({
        status: "rejected",
        rejectReason: "forbidden_table",
        sqlText: "SELECT * FROM app.chat_messages",
        rowCount: null,
        truncated: false,
      });
      expect(rows[1]!.status).toBe("error");
      expect(rows[1]!.error).toMatch(/nonexistent_col/);
      expect(rows[2]).toMatchObject({ status: "ok", rowCount: 200, truncated: true, rejectReason: null, error: null });
      for (const row of rows) {
        expect(row.durationMs).toBeGreaterThanOrEqual(0);
        expect(Number.isNaN(Date.parse(row.createdAt))).toBe(false);
      }
      expect(audit().listBySession("s-other")).toHaveLength(1);
    });

    it("a SQL error is reported as error with a Polish message", async () => {
      const res = await runner().run({ sessionId: "s-err", attempt: 1, sql: "SELECT nonexistent_col FROM orders" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.code).toBe("error");
      expect(res.messagePl).toMatch(/nonexistent_col/);
    });

    it("AuditLog.record returns the new row id", () => {
      const id = audit().record({
        sessionId: "s-direct",
        attempt: 1,
        sqlText: "SELECT 1",
        status: "ok",
        rowCount: 1,
        truncated: false,
        durationMs: 3,
      });
      expect(id).toBeGreaterThan(0);
      expect(audit().listBySession("s-direct")[0]).toMatchObject({ id, status: "ok", rowCount: 1 });
    });
  });
});

describe("analytics message store (ADR 003 §3.3)", () => {
  const dataDir = makeTempDir("hsdc-analytics-store-");
  const store = () => createAuditLog(dataDir);
  const userMsg = (id: string, text: string): AnalyticsUIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
  const assistantMsg = (id: string, text: string): AnalyticsUIMessage => ({
    id,
    role: "assistant",
    parts: [
      { type: "data-sql-result", id: "tc1", data: { columns: ["n"], rows: [[1]], truncated: false, sql: "SELECT 1 AS n" } },
      { type: "text", text },
    ],
  });
  const storedRows = (sessionId: string) => {
    const db = new DatabaseSync(path.join(dataDir, "app.db"), { readOnly: true });
    try {
      return db.prepare("SELECT id, seq FROM analytics_messages WHERE session_id = ? ORDER BY seq").all(sessionId) as {
        id: string;
        seq: number;
      }[];
    } finally {
      db.close();
    }
  };

  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("an unknown session has no messages", () => {
    expect(store().listMessages("nobody")).toEqual([]);
  });

  it("appends messages with increasing seq and lists them in order, round-tripping the UI message", () => {
    const s = store();
    const msgs = [userMsg("u1", "Ile zwrotów?"), assistantMsg("a1", "Było 12.")];
    s.appendMessages("sess-1", msgs);
    expect(s.listMessages("sess-1")).toEqual(msgs);
    expect(storedRows("sess-1")).toEqual([
      { id: "u1", seq: 1 },
      { id: "a1", seq: 2 },
    ]);
  });

  it("is idempotent by message id: re-appending known ids adds nothing, new ids continue the seq", () => {
    const s = store();
    s.appendMessages("sess-2", [userMsg("u1", "pierwsze")]);
    s.appendMessages("sess-2", [userMsg("u1", "zmienione"), assistantMsg("a1", "odp"), userMsg("u2", "drugie")]);
    s.appendMessages("sess-2", [userMsg("u2", "drugie"), assistantMsg("a1", "odp")]);
    expect(storedRows("sess-2")).toEqual([
      { id: "u1", seq: 1 },
      { id: "a1", seq: 2 },
      { id: "u2", seq: 3 },
    ]);
    const first = s.listMessages("sess-2")[0]!;
    expect(first.parts[0]).toEqual({ type: "text", text: "pierwsze" });
  });

  it("keeps sessions separate, and the same message id may exist in two sessions", () => {
    const s = store();
    s.appendMessages("sess-3a", [userMsg("same", "A")]);
    s.appendMessages("sess-3b", [userMsg("same", "B")]);
    expect(s.listMessages("sess-3a")).toHaveLength(1);
    expect(s.listMessages("sess-3b")[0]!.parts[0]).toEqual({ type: "text", text: "B" });
  });
});
