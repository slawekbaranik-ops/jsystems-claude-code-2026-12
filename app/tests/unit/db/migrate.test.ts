import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/server/db/migrate";
import { APP_ROOT, makeTempDir, removeDir } from "./helpers";

const realMigrations = path.join(APP_ROOT, "db", "migrations");

describe("migrations runner", () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = makeTempDir("hsdc-mig-");
    dirs.push(d);
    return d;
  };
  afterAll(() => dirs.forEach(removeDir));

  it("applies 0001_init and 0002_analytics (T22 spec change: two migrations) once and is idempotent", () => {
    const db = new DatabaseSync(path.join(tmp(), "app.db"));
    runMigrations(db, realMigrations);
    runMigrations(db, realMigrations);
    const rows = db.prepare("SELECT version, name, checksum FROM schema_migrations").all() as {
      version: number;
      name: string;
      checksum: string;
    }[];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.version).toBe(1);
    expect(rows[0]!.name).toBe("0001_init");
    expect(rows[0]!.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[1]!.version).toBe(2);
    expect(rows[1]!.name).toBe("0002_analytics");
    expect(rows[1]!.checksum).toMatch(/^[0-9a-f]{64}$/);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    expect(tables).toEqual(
      expect.arrayContaining([
        "cases",
        "image_analyses",
        "rule_results",
        "jev_requests",
        "jev_judgments",
        "proposals",
        "chat_messages",
        "final_decisions",
      ]),
    );
    expect(tables).toEqual(expect.arrayContaining(["analytics_messages", "analytics_audit_log"]));
    const views = (db.prepare("SELECT name FROM sqlite_master WHERE type='view'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    expect(views).toContain("v_case_outcomes");
    db.close();
  });

  it("throws when an applied migration file changed", () => {
    const dir = tmp();
    const migDir = path.join(dir, "migrations");
    mkdirSync(migDir);
    writeFileSync(path.join(migDir, "0001_a.sql"), "CREATE TABLE a (x INTEGER);");
    const db = new DatabaseSync(path.join(dir, "app.db"));
    runMigrations(db, migDir);
    writeFileSync(path.join(migDir, "0001_a.sql"), "CREATE TABLE a (x INTEGER, y INTEGER);");
    expect(() => runMigrations(db, migDir)).toThrow(/0001_a/);
    db.close();
  });

  it("rolls a failing migration back and records nothing", () => {
    const dir = tmp();
    const migDir = path.join(dir, "migrations");
    mkdirSync(migDir);
    writeFileSync(path.join(migDir, "0001_bad.sql"), "CREATE TABLE ok_t (x INTEGER); CREATE TABLE ok_t (y INTEGER);");
    const db = new DatabaseSync(path.join(dir, "app.db"));
    expect(() => runMigrations(db, migDir)).toThrow();
    expect(db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ok_t'").all()).toHaveLength(0);
    db.close();
  });
});
