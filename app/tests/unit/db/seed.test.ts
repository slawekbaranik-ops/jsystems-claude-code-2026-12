import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTempDir, migrateScript, removeDir, seedOrThrow, seedScript } from "./helpers";

const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

describe("db:seed", () => {
  const dataDir = makeTempDir();
  let output = "";
  beforeAll(() => {
    output = seedOrThrow(dataDir);
  }, 120_000);
  afterAll(() => removeDir(dataDir));

  it("builds lab.db with the expected row counts and prints them", () => {
    const db = new DatabaseSync(path.join(dataDir, "lab.db"), { readOnly: true });
    const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect(count("products")).toBe(60);
    expect(count("customers")).toBe(800);
    expect(count("orders")).toBe(5042);
    expect(count("order_items")).toBe(6880);
    expect(count("complaints")).toBe(435);
    db.close();
    for (const line of ["products: 60", "customers: 800", "orders: 5042", "order_items: 6880", "complaints: 435"]) {
      expect(output).toContain(line);
    }
  });

  it("creates the four ADR 003 indexes", () => {
    const db = new DatabaseSync(path.join(dataDir, "lab.db"), { readOnly: true });
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    db.close();
    expect(names).toEqual(
      expect.arrayContaining([
        "idx_order_items_order",
        "idx_orders_customer",
        "idx_complaints_order",
        "idx_complaints_product_type_date",
      ]),
    );
  });

  it("leaves app.db byte-identical when re-seeding (TAC-003-01)", () => {
    const mig = migrateScript(dataDir);
    expect(mig.status).toBe(0);
    const appDb = path.join(dataDir, "app.db");
    const before = sha256(appDb);
    const again = seedScript(dataDir);
    expect(again.status).toBe(0);
    expect(sha256(appDb)).toBe(before);
    expect(existsSync(path.join(dataDir, "lab.db"))).toBe(true);
  }, 120_000);

  it("fails with the Polish message and keeps the old lab.db while it is held open", () => {
    const labDb = path.join(dataDir, "lab.db");
    const before = { hash: sha256(labDb), mtime: statSync(labDb).mtimeMs };
    const held = new DatabaseSync(labDb, { readOnly: true });
    held.prepare("SELECT COUNT(*) FROM products").get();
    let result;
    try {
      result = seedScript(dataDir);
    } finally {
      held.close();
    }
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toContain("Zatrzymaj aplikację przed ponownym zasileniem bazy");
    expect(sha256(labDb)).toBe(before.hash);
    expect(statSync(labDb).mtimeMs).toBe(before.mtime);
  }, 120_000);
});
