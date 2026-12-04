import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRunSqlTool } from "@/server/ai/analytics-agent";
import { createAnalyticsRunner } from "@/server/db/analytics-runner";
import { createAuditLog } from "@/server/db/audit-log";
import { closeAll } from "@/server/db/connections";
import { RUN_SQL_MAX_ATTEMPTS, runSqlInputSchema } from "@/shared/analytics";
import { makeTempDir, removeDir, seedOrThrow } from "./../db/helpers";

type SqlResultData = { columns: string[]; rows: unknown[][]; truncated: boolean; sql: string };

describe("run_sql tool (ADR 003 §3.6 retries, AC-62; real runner, real DB, no model)", () => {
  const dataDir = makeTempDir("hsdc-runsql-");
  beforeAll(() => {
    seedOrThrow(dataDir);
    createAuditLog(dataDir).listBySession("init"); // opens the writer, which creates and migrates app.db
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  function makeTool(sessionId: string) {
    const emitted: SqlResultData[] = [];
    const tool = createRunSqlTool({
      sessionId,
      runner: createAnalyticsRunner({ dataDir, rowLimit: 200, timeoutMs: 5000 }),
      rowLimit: 200,
      emit: (data) => emitted.push(data),
    });
    const call = async (sql: string): Promise<Record<string, unknown>> =>
      (await tool.execute!({ sql, purpose: "test" }, { toolCallId: "tc", messages: [], context: {} })) as Record<string, unknown>;
    return { call, emitted };
  }
  const audit = (sessionId: string) => createAuditLog(dataDir).listBySession(sessionId);

  it("AC-62: three failing queries are run, the fourth call is refused without a runner call or audit row", async () => {
    const { call, emitted } = makeTool("s-limit");
    const r1 = await call("SELECT no_such_column FROM orders");
    const r2 = await call("SELECT missing_col FROM products");
    const r3 = await call("DROP TABLE complaints");
    expect(r1).toMatchObject({ code: "error", attemptsLeft: 2 });
    expect(r2).toMatchObject({ code: "error", attemptsLeft: 1 });
    expect(r3).toMatchObject({ code: "rejected", attemptsLeft: 0, error: "Dozwolone są tylko pojedyncze zapytania SELECT." });
    expect(String(r1.error)).toMatch(/no_such_column/);
    expect(audit("s-limit")).toHaveLength(3);

    const r4 = await call("SELECT COUNT(*) FROM complaints");
    expect(r4).toEqual({ error: "attempt_limit_reached", lastError: "Dozwolone są tylko pojedyncze zapytania SELECT." });
    const r5 = await call("SELECT 1");
    expect(r5.error).toBe("attempt_limit_reached");
    expect(audit("s-limit")).toHaveLength(3);
    expect(audit("s-limit").map((a) => a.attempt)).toEqual([1, 2, 3]);
    expect(emitted).toHaveLength(0);
    expect(RUN_SQL_MAX_ATTEMPTS).toBe(3);
  });

  it("a success after failures still passes the attempt number and resets nothing (limit counts failures per request)", async () => {
    const { call, emitted } = makeTool("s-recover");
    expect(await call("SELECT nope FROM orders")).toMatchObject({ code: "error", attemptsLeft: 2 });
    const ok = await call("SELECT COUNT(*) AS n FROM complaints;");
    expect(ok).toMatchObject({ columns: ["n"], rows: [[435]], rowCount: 1, truncated: false, sql: "SELECT COUNT(*) AS n FROM complaints" });
    expect(emitted).toEqual([{ columns: ["n"], rows: [[435]], truncated: false, sql: "SELECT COUNT(*) AS n FROM complaints" }]);
    const rows = audit("s-recover");
    expect(rows.map((a) => [a.attempt, a.status])).toEqual([
      [1, "error"],
      [2, "ok"],
    ]);
  });

  it("emits all rows to the UI but returns only the first 50 rows to the model, with rowLimit", async () => {
    const { call, emitted } = makeTool("s-rows");
    const res = await call("SELECT id, order_id FROM order_items LIMIT 120");
    expect(res.rowCount).toBe(120);
    expect(res.rows as unknown[][]).toHaveLength(50);
    expect(res.truncated).toBe(false);
    expect(res.rowLimit).toBe(200);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.rows).toHaveLength(120);
  });

  it("attempt counters are per tool instance (one per request)", async () => {
    const a = makeTool("s-iso");
    const b = makeTool("s-iso");
    for (let i = 0; i < 3; i++) await a.call("SELECT x FROM orders");
    expect((await a.call("SELECT 1")).error).toBe("attempt_limit_reached");
    expect(await b.call("SELECT 1 AS one")).toMatchObject({ columns: ["one"], rows: [[1]] });
  });

  it("input schema accepts sql up to 5000 chars and purpose up to 300, rejects longer", () => {
    expect(runSqlInputSchema.safeParse({ sql: "S".repeat(5000), purpose: "p".repeat(300) }).success).toBe(true);
    expect(runSqlInputSchema.safeParse({ sql: "S".repeat(5001), purpose: "p" }).success).toBe(false);
    expect(runSqlInputSchema.safeParse({ sql: "SELECT 1", purpose: "p".repeat(301) }).success).toBe(false);
  });
});
