import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAll, getReferenceReader } from "@/server/db/connections";
import { makeTempDir, removeDir, seedOrThrow } from "./helpers";

// Q1, Q2, Q3, Q5 as in ADR 003 §3.4 (Q1, Q2, Q5 are also what ReferenceQueries runs).
const QUERIES: Record<string, { sql: string; params: (string | number)[] }> = {
  Q1: {
    sql: `SELECT oi.product_id, p.name, p.category, oi.quantity, oi.unit_price
          FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`,
    params: [4],
  },
  Q2: {
    sql: `SELECT c.created_at, c.product_id, c.type, c.reason_category, c.decision, c.decision_source
          FROM complaints c JOIN orders o ON o.id = c.order_id
          WHERE o.customer_id = ? ORDER BY c.created_at DESC`,
    params: [513],
  },
  Q3: {
    sql: `SELECT COUNT(*) AS returns, SUM(decision = 'accepted') AS accepted FROM complaints
          WHERE product_id = ? AND type = 'return' AND created_at > ? AND created_at < ?`,
    params: [7, "2024-10-01", "2025-01-01"],
  },
  Q5: {
    sql: "SELECT id, order_date, status FROM orders WHERE customer_id = ? ORDER BY order_date DESC",
    params: [513],
  },
};

describe("lab.db query plans (TAC-003-05)", () => {
  const dataDir = makeTempDir();
  beforeAll(() => {
    seedOrThrow(dataDir);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it.each(Object.keys(QUERIES))("%s has no SCAN of order_items, complaints or orders", (name) => {
    const { sql, params } = QUERIES[name]!;
    const plan = (
      getReferenceReader(dataDir).prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]
    ).map((r) => r.detail);
    console.log(`${name}: ${plan.join(" | ")}`);
    for (const line of plan) {
      expect(line).not.toMatch(/\bSCAN (oi|c|o|orders|complaints|order_items)\b/);
    }
    expect(plan.join(" ")).toMatch(/USING (COVERING )?INDEX/);
  });
});
