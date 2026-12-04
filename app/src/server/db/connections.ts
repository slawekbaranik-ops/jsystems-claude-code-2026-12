import "server-only";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { constants, DatabaseSync } from "node:sqlite";
import { getConfig } from "../config";
import { runMigrations } from "./migrate";

export const REFERENCE_DB_MISSING = "Brak bazy referencyjnej – uruchom npm run db:seed";
const REFERENCE_TABLES = ["products", "customers", "orders", "order_items", "complaints"] as const;
const BUSY_TIMEOUT_MS = 5000;

interface Entry {
  writer?: DatabaseSync;
  referenceReader?: DatabaseSync;
  appReader?: DatabaseSync;
}

const REGISTRY_KEY = "__hsdcDbConnections";

/** Cached on `globalThis` so Next.js dev hot reload does not open duplicate connections. */
function registry(): Map<string, Entry> {
  const g = globalThis as Record<string, unknown>;
  let map = g[REGISTRY_KEY] as Map<string, Entry> | undefined;
  if (!map) {
    map = new Map();
    g[REGISTRY_KEY] = map;
  }
  return map;
}

function entryFor(dataDir: string): Entry {
  const key = path.resolve(dataDir);
  const map = registry();
  let entry = map.get(key);
  if (!entry) {
    entry = {};
    map.set(key, entry);
  }
  return entry;
}

const resolveDataDir = (dataDir?: string) => path.resolve(dataDir ?? getConfig().dataDir);

/**
 * Authorizer for read connections (ADR 003 §3.5): SELECT, READ, FUNCTION (except `load_extension`)
 * and RECURSIVE are allowed; everything else (writes, DDL, ATTACH, PRAGMA, ...) is denied.
 */
export function readOnlyAuthorizer(actionCode: number, _arg1: string | null, arg2: string | null): number {
  switch (actionCode) {
    case constants.SQLITE_SELECT:
    case constants.SQLITE_READ:
    case constants.SQLITE_RECURSIVE:
      return constants.SQLITE_OK;
    case constants.SQLITE_FUNCTION:
      return arg2 !== null && arg2.toLowerCase() === "load_extension" ? constants.SQLITE_DENY : constants.SQLITE_OK;
    default:
      return constants.SQLITE_DENY;
  }
}

function openReader(file: string): DatabaseSync {
  const db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_TIMEOUT_MS });
  db.setAuthorizer(readOnlyAuthorizer);
  return db;
}

/** Writer for `app.db`: WAL, synchronous=NORMAL, 5 s busy timeout, foreign keys on. Migrates on first open. */
export function getWriter(dataDir?: string): DatabaseSync {
  const dir = resolveDataDir(dataDir);
  const entry = entryFor(dir);
  if (entry.writer) return entry.writer;
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "app.db"), {
    timeout: BUSY_TIMEOUT_MS,
    enableForeignKeyConstraints: true,
  });
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
    runMigrations(db);
  } catch (err) {
    db.close();
    throw err;
  }
  entry.writer = db;
  return db;
}

/** Read-only connection to `lab.db`. Throws `REFERENCE_DB_MISSING` when the file or its 5 tables are absent. */
export function getReferenceReader(dataDir?: string): DatabaseSync {
  const dir = resolveDataDir(dataDir);
  const entry = entryFor(dir);
  if (entry.referenceReader) return entry.referenceReader;
  const file = path.join(dir, "lab.db");
  if (!existsSync(file)) throw new Error(REFERENCE_DB_MISSING);
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_TIMEOUT_MS });
    const names = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name),
    );
    if (!REFERENCE_TABLES.every((t) => names.has(t))) throw new Error("incomplete");
    db.setAuthorizer(readOnlyAuthorizer);
  } catch {
    db?.close();
    throw new Error(REFERENCE_DB_MISSING);
  }
  entry.referenceReader = db;
  return db;
}

/** Read-only connection to `app.db` (the writer is opened first so the file exists and is migrated). */
export function getAppReader(dataDir?: string): DatabaseSync {
  const dir = resolveDataDir(dataDir);
  const entry = entryFor(dir);
  if (entry.appReader) return entry.appReader;
  getWriter(dir);
  const db = openReader(path.join(dir, "app.db"));
  entry.appReader = db;
  return db;
}

/** Closes every cached connection (tests, graceful shutdown). */
export function closeAll(): void {
  const map = registry();
  for (const entry of map.values()) {
    for (const db of [entry.appReader, entry.referenceReader, entry.writer]) {
      try {
        db?.close();
      } catch {
        // already closed
      }
    }
  }
  map.clear();
}
