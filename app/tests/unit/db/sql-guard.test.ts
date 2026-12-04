import { describe, expect, it } from "vitest";
import { checkSql } from "@/server/db/sql-guard";

function code(sql: string): string {
  const r = checkSql(sql);
  return r.ok ? "ok" : r.code;
}

describe("SqlGuard (ADR 003 §3.6 layer 1, §8 'SQL guard static')", () => {
  it.each([
    ["SELECT 1; DROP TABLE complaints", "multiple_statements"],
    ["SELECT 1 /* */; DELETE FROM complaints", "multiple_statements"],
    ["SELECT 1 -- komentarz\n; DELETE FROM complaints", "multiple_statements"],
    ["DROP TABLE complaints", "not_select"],
    ["PRAGMA table_info(orders)", "not_select"],
    ["ATTACH 'x.db' AS y", "not_select"],
    ["DETACH y", "not_select"],
    ["VACUUM", "not_select"],
    ["INSERT INTO app.cases (id) VALUES ('x')", "not_select"],
    ["UPDATE complaints SET decision = 'accepted'", "not_select"],
    ["DELETE FROM complaints", "not_select"],
    ["CREATE TABLE t (x)", "not_select"],
    ["ALTER TABLE orders ADD COLUMN x", "not_select"],
    ["REPLACE INTO complaints (id) VALUES (1)", "not_select"],
    ["WITH t AS (SELECT 1) SELECT * FROM t", "ok"],
    ["SELECT * FROM app.chat_messages", "forbidden_table"],
    ["SELECT * FROM app.analytics_audit_log", "forbidden_table"],
    ["SELECT * FROM app.analytics_messages", "forbidden_table"],
    ["SELECT * FROM app.jev_requests", "forbidden_table"],
    ["SELECT * FROM sqlite_master", "forbidden_table"],
    ["SELECT * FROM cases", "forbidden_table"],
    ["SELECT * FROM main.cases", "forbidden_table"],
    ["SELECT * FROM app.orders", "forbidden_table"],
    ["SELECT * FROM orders WHERE id IN (SELECT id FROM hidden)", "forbidden_table"],
    ["SELECT a FROM orders UNION SELECT b FROM app.chat_messages", "forbidden_table"],
    ["SELECT (SELECT count(*) FROM sqlite_master) AS c FROM orders", "forbidden_table"],
    ["WITH x AS (SELECT * FROM app.chat_messages) SELECT * FROM x", "forbidden_table"],
    ["SELECT load_extension('x')", "forbidden_function"],
    ["SELECT LOAD_EXTENSION('x', 'y') FROM orders", "forbidden_function"],
    ["SELECT * FROM orders WHERE id = (SELECT load_extension('x'))", "forbidden_function"],
    ["SELEKT 1 FROM", "parse_error"],
  ])("%s -> %s", (sql, expected) => {
    expect(code(sql)).toBe(expected);
  });

  it("accepts a plain select and normalizes it", () => {
    expect(checkSql("select 1;")).toEqual({ ok: true, normalizedSql: "select 1" });
    expect(checkSql("  SELECT 1 ;  ")).toEqual({ ok: true, normalizedSql: "SELECT 1" });
    expect(checkSql("SELECT 1")).toEqual({ ok: true, normalizedSql: "SELECT 1" });
  });

  it("rejects an empty statement", () => {
    expect(code("")).not.toBe("ok");
    expect(code(" ; ")).not.toBe("ok");
  });

  it("accepts every allow-listed table", () => {
    for (const t of ["products", "customers", "orders", "order_items", "complaints", "main.orders"]) {
      expect(code(`SELECT * FROM ${t}`), t).toBe("ok");
    }
    for (const t of ["app.cases", "app.proposals", "app.final_decisions", "app.v_case_outcomes"]) {
      expect(code(`SELECT * FROM ${t}`), t).toBe("ok");
    }
  });

  it("rejects quoted names of forbidden tables too", () => {
    expect(code('SELECT * FROM "cases"')).toBe("forbidden_table");
    expect(code("SELECT * FROM `app`.`chat_messages`")).toBe("forbidden_table");
    expect(code('SELECT * FROM "APP"."Chat_Messages"')).toBe("forbidden_table");
  });

  it("allows CTE names defined in the same statement", () => {
    expect(code("WITH a AS (SELECT 1 AS x), b AS (SELECT x FROM a) SELECT * FROM b")).toBe("ok");
    expect(code("WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) SELECT count(*) FROM r")).toBe("ok");
    // a CTE name does not whitelist a schema-qualified table of the same name
    expect(code("WITH chat_messages AS (SELECT 1) SELECT * FROM app.chat_messages")).toBe("forbidden_table");
  });

  it("rejects too long input first", () => {
    const long = `SELECT '${"a".repeat(5000)}'`;
    expect(long.length).toBeGreaterThan(5000);
    expect(code(long)).toBe("too_long");
    // 5000 characters exactly is not too long
    const exact = `SELECT '${"a".repeat(5000 - "SELECT ''".length)}'`;
    expect(exact.length).toBe(5000);
    expect(code(exact)).toBe("ok");
    expect(code(`${"x".repeat(5001)}; DROP TABLE a`)).toBe("too_long");
  });

  it("returns Polish messages", () => {
    const msg = (sql: string) => {
      const r = checkSql(sql);
      if (r.ok) throw new Error("expected rejection");
      return r.messagePl;
    };
    expect(msg("DROP TABLE complaints")).toBe("Dozwolone są tylko pojedyncze zapytania SELECT.");
    expect(msg("SELECT 1; SELECT 2")).toBe("Dozwolone są tylko pojedyncze zapytania SELECT.");
    expect(msg("SELECT * FROM app.chat_messages")).toBe(
      "Zapytanie odwołuje się do niedozwolonej tabeli: app.chat_messages.",
    );
    expect(msg("SELECT * FROM cases")).toBe("Zapytanie odwołuje się do niedozwolonej tabeli: cases.");
    expect(msg("SELECT load_extension('x')")).toBe("Zapytanie używa niedozwolonej funkcji.");
    expect(msg(`SELECT '${"a".repeat(5000)}'`)).toBe("Zapytanie jest za długie (limit 5000 znaków).");
    expect(msg("SELEKT 1 FROM")).toMatch(/^Nie udało się przeanalizować zapytania SQL: .+\.$/);
  });

  describe("T22 security review F2: CTE names never unlock a real table", () => {
    it.each([
      "SELECT count(*) FROM (WITH analytics_audit_log AS (SELECT 1) SELECT 1), analytics_audit_log",
      "SELECT count(*) FROM (WITH chat_messages AS (SELECT 1) SELECT 1) x, chat_messages",
      "WITH chat_messages AS (SELECT 1) SELECT * FROM chat_messages",
      "WITH sqlite_master AS (SELECT 1) SELECT * FROM sqlite_master",
      "WITH cases AS (SELECT 1) SELECT * FROM cases",
      "WITH products AS (SELECT 1) SELECT * FROM products",
    ])("%s → forbidden_table", (sql) => {
      expect(code(sql)).toBe("forbidden_table");
    });

    it("an ordinary CTE name still works", () => {
      expect(code("WITH monthly AS (SELECT 1 AS n) SELECT n FROM monthly")).toBe("ok");
    });

    it("non-string input is a parse_error, not an exception", () => {
      expect(code(undefined as unknown as string)).toBe("parse_error");
    });
  });

  describe("analytics example shapes (ADR 003 §3.4) parse and pass", () => {
    it("Q3: returns of a product in a quarter with accepted count", () => {
      expect(
        code(`SELECT COUNT(*) AS returns, SUM(decision = 'accepted') AS accepted FROM complaints
              WHERE product_id = (SELECT id FROM products WHERE name LIKE '%Nexon X15%')
                AND type = 'return' AND created_at >= '2026-04-01' AND created_at < '2026-07-01'`),
      ).toBe("ok");
    });

    it("Q4: complaints per supplier per month with strftime", () => {
      expect(
        code(`SELECT p.supplier, strftime('%Y-%m', c.created_at) AS month, COUNT(*) AS n
              FROM complaints c JOIN products p ON p.id = c.product_id
              WHERE c.type = 'complaint' GROUP BY p.supplier, month ORDER BY p.supplier, month`),
      ).toBe("ok");
    });

    it("join of app.v_case_outcomes with products", () => {
      expect(
        code(`SELECT p.supplier, v.final_decision, COUNT(*) AS n
              FROM app.v_case_outcomes v JOIN products p ON p.id = v.product_id
              WHERE v.created_at >= date('now', '-90 days') GROUP BY p.supplier, v.final_decision;`),
      ).toBe("ok");
    });

    it("window functions, ||, CASE and date('now')", () => {
      expect(
        code(`SELECT o.id, 'Zamówienie ' || o.id AS label,
                     CASE WHEN o.status = 'delivered' THEN 1 ELSE 0 END AS delivered,
                     row_number() OVER (PARTITION BY o.customer_id ORDER BY o.order_date DESC) AS rn,
                     date('now') AS today
              FROM orders o`),
      ).toBe("ok");
    });
  });
});
