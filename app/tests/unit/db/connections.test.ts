import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAll, getAppReader, getReferenceReader, getWriter } from "@/server/db/connections";
import { makeTempDir, removeDir, seedOrThrow } from "./helpers";

describe("connections", () => {
  const dataDir = makeTempDir();
  beforeAll(() => {
    seedOrThrow(dataDir);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("returns singletons per dataDir", () => {
    expect(getReferenceReader(dataDir)).toBe(getReferenceReader(dataDir));
    expect(getAppReader(dataDir)).toBe(getAppReader(dataDir));
    expect(getWriter(dataDir)).toBe(getWriter(dataDir));
  });

  it("configures the writer with WAL, foreign keys and migrations (0001 + 0002 since T22)", () => {
    const w = getWriter(dataDir);
    expect((w.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
    expect((w.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
    expect((w.prepare("PRAGMA synchronous").get() as { synchronous: number }).synchronous).toBe(1);
    expect(w.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get()).toEqual({ n: 2 });
  });

  const refWrites = [
    "INSERT INTO products (id, name, category, price, supplier) VALUES (9999, 'x', 'laptop', 1, 's')",
    "DROP TABLE products",
    "CREATE TABLE t (x)",
    "ATTACH DATABASE ':memory:' AS evil",
    "PRAGMA writable_schema = ON",
  ];
  it.each(refWrites)("reference reader rejects: %s", (sql) => {
    expect(() => getReferenceReader(dataDir).exec(sql)).toThrow();
  });

  const appWrites = [
    "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (99, 'x', 'y', 'z')",
    "DROP TABLE cases",
    "CREATE TABLE t (x)",
    "ATTACH DATABASE ':memory:' AS evil",
    "PRAGMA writable_schema = ON",
  ];
  it.each(appWrites)("app reader rejects: %s", (sql) => {
    expect(() => getAppReader(dataDir).exec(sql)).toThrow();
  });

  it("readers reject load_extension but allow ordinary SELECTs and recursive CTEs", () => {
    const r = getReferenceReader(dataDir);
    expect(() => r.prepare("SELECT load_extension('x')")).toThrow();
    expect(r.prepare("SELECT COUNT(*) AS n FROM complaints").get()).toEqual({ n: 435 });
    expect(
      r
        .prepare("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 5) SELECT SUM(x) AS s FROM c")
        .get(),
    ).toEqual({ s: 15 });
    expect(getAppReader(dataDir).prepare("SELECT COUNT(*) AS n FROM cases").get()).toEqual({ n: 0 });
  });

  it("fails clearly when lab.db is missing or incomplete", () => {
    const empty = makeTempDir();
    try {
      expect(() => getReferenceReader(empty)).toThrow("Brak bazy referencyjnej – uruchom npm run db:seed");
      new DatabaseSync(path.join(empty, "lab.db")).close();
      expect(() => getReferenceReader(empty)).toThrow("Brak bazy referencyjnej – uruchom npm run db:seed");
    } finally {
      closeAll();
      removeDir(empty);
    }
  });
});
