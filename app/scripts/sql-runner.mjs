// Forked child for model-written analytics SQL (ADR 003 §3.5, §3.6). Plain Node ESM, no imports from `src/`.
// Receives one IPC message { labPath, appPath, sql, rowLimit }, replies once, then exits.
// The parent kills this process on timeout: worker threads cannot stop a running query.
import { pathToFileURL } from "node:url";
import { constants, DatabaseSync } from "node:sqlite";

const MAIN_TABLES = new Set(["products", "customers", "orders", "order_items", "complaints"]);
const APP_TABLES = new Set(["cases", "proposals", "final_decisions", "v_case_outcomes"]);

/** Real table/view names (any database) that are not allow-listed; filled in `run()` before the authorizer. */
const deniedNames = new Set();

/** Allow SELECT, RECURSIVE, FUNCTION (not load_extension) and READ of allow-listed tables only. */
function authorizer(actionCode, arg1, arg2, arg3) {
  switch (actionCode) {
    case constants.SQLITE_SELECT:
    case constants.SQLITE_RECURSIVE:
      return constants.SQLITE_OK;
    case constants.SQLITE_FUNCTION:
      return typeof arg2 === "string" && arg2.toLowerCase() === "load_extension"
        ? constants.SQLITE_DENY
        : constants.SQLITE_OK;
    case constants.SQLITE_READ: {
      // arg1 = table, arg2 = column, arg3 = database name. A null database comes from CTE reads and from an
      // unqualified table read without columns (count(*)): deny it when the name is a real table/view that is
      // not allow-listed (T22 review F1; `deniedNames` is read from the schemas before the authorizer is set).
      const table = String(arg1).toLowerCase();
      if (arg3 === null || arg3 === undefined) {
        return deniedNames.has(table) || table.startsWith("sqlite_") ? constants.SQLITE_DENY : constants.SQLITE_OK;
      }
      const db = String(arg3).toLowerCase();
      if (db === "main" && MAIN_TABLES.has(table)) return constants.SQLITE_OK;
      if (db === "app" && APP_TABLES.has(table)) return constants.SQLITE_OK;
      return constants.SQLITE_DENY;
    }
    default:
      return constants.SQLITE_DENY;
  }
}

/** BigInt (every integer when read as BigInt) becomes a number when safe, else a string. */
const MAX_CELL_CHARS = 2000;
const MAX_REPLY_CHARS = 2_000_000;
const MAX_SQL_VALUE_BYTES = 1_000_000;
const HEAP_LIMIT_BYTES = 268435456;

function toJson(value) {
  if (typeof value === "string" && value.length > MAX_CELL_CHARS) {
    return `${value.slice(0, MAX_CELL_CHARS)}… [obcięto ${value.length - MAX_CELL_CHARS} znaków]`;
  }
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  if (value instanceof Uint8Array) return `[BLOB ${value.byteLength} B]`;
  return value;
}

function run({ labPath, appPath, sql, rowLimit }) {
  const started = performance.now();
  const db = new DatabaseSync(labPath, { readOnly: true });
  // ATTACH before the authorizer is installed; the attached file inherits the read-only open mode.
  db.prepare("ATTACH DATABASE ? AS app").run(`${pathToFileURL(appPath).href}?mode=ro`);
  // Bound memory before any model SQL runs (T22 review F3/F4): this process serves one query only.
  db.exec(`PRAGMA hard_heap_limit=${HEAP_LIMIT_BYTES}`);
  for (const schema of ["main", "app"]) {
    const allowed = schema === "main" ? MAIN_TABLES : APP_TABLES;
    for (const { name } of db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type IN ('table', 'view')`).all()) {
      const n = String(name).toLowerCase();
      if (!allowed.has(n)) deniedNames.add(n);
    }
  }
  db.limits.length = MAX_SQL_VALUE_BYTES;
  db.setAuthorizer(authorizer);

  const probe = db.prepare(sql);
  if (probe.sourceSQL !== sql) {
    return { ok: false, code: "rejected", reason: "multiple_statements", message: "multiple_statements" };
  }
  // A newline before the closing parenthesis keeps a trailing `-- comment` from swallowing it.
  const stmt = db.prepare(`SELECT * FROM (\n${sql}\n) LIMIT ${rowLimit + 1}`);
  stmt.setReadBigInts(true);
  stmt.setReturnArrays(true);
  const columns = stmt.columns().map((c) => c.name);
  const all = stmt.all();
  const truncated = all.length > rowLimit;
  const rows = all.slice(0, rowLimit).map((row) => row.map(toJson));
  if (JSON.stringify(rows).length > MAX_REPLY_CHARS) {
    return { ok: false, code: "error", message: "Wynik zapytania jest za duży – zawęź zapytanie lub wybierz mniej kolumn." };
  }
  return {
    ok: true,
    columns,
    rows,
    rowCount: rows.length,
    truncated,
    durationMs: Math.round(performance.now() - started),
  };
}

process.once("message", (message) => {
  let reply;
  try {
    reply = run(message);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    // Authorizer denials name the table/column; the caller (and the model) gets a generic message (F6).
    const message = /not authorized|prohibited/i.test(raw)
      ? "Zapytanie odwołuje się do niedozwolonej tabeli, kolumny lub funkcji."
      : raw;
    reply = { ok: false, code: "error", message };
  }
  process.send(reply, () => process.exit(0));
});
