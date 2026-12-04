import "server-only";
import { Parser } from "node-sql-parser/build/sqlite";

/** SQL guard, layer 1 of ADR 003 §3.6: a static check of model-written SQL. Pure, touches no database. */

export const SQL_MAX_LENGTH = 5000;

export type SqlGuardCode =
  | "too_long"
  | "parse_error"
  | "multiple_statements"
  | "not_select"
  | "forbidden_function"
  | "forbidden_table";

export type SqlGuardResult =
  | { ok: true; normalizedSql: string }
  | { ok: false; code: SqlGuardCode; messagePl: string };

/** Tables the analytics agent may read, as `db.table` (`main` is `lab.db`, `app` is `app.db`). */
export const ALLOWED_MAIN_TABLES: readonly string[] = [
  "products",
  "customers",
  "orders",
  "order_items",
  "complaints",
];
export const ALLOWED_APP_TABLES: readonly string[] = [
  "cases",
  "proposals",
  "final_decisions",
  "v_case_outcomes",
];

const MSG_NOT_SELECT = "Dozwolone są tylko pojedyncze zapytania SELECT.";

const reject = (code: SqlGuardCode, messagePl: string): SqlGuardResult => ({
  ok: false,
  code,
  messagePl,
});

/** Statement keywords that are valid SQLite but not a SELECT (the parser has no grammar for some of them). */
const NON_SELECT_KEYWORDS = new Set([
  "pragma",
  "attach",
  "detach",
  "vacuum",
  "explain",
  "analyze",
  "reindex",
  "begin",
  "commit",
  "end",
  "rollback",
  "savepoint",
  "release",
  "create",
  "drop",
  "alter",
  "insert",
  "update",
  "delete",
  "replace",
  "values",
]);

const parser = new Parser();
const PARSE_OPTIONS = { database: "sqlite" };

/** First keyword of the statement, ignoring leading whitespace and comments (lower case), or "". */
function leadingKeyword(sql: string): string {
  const stripped = sql.replace(
    /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/,
    "",
  );
  return /^[A-Za-z]+/.exec(stripped)?.[0].toLowerCase() ?? "";
}

function shortParserMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const line = (raw.split("\n")[0] ?? "").trim().replace(/\.+$/, "");
  return line.length > 120
    ? `${line.slice(0, 117)}...`
    : line || "nieznany błąd";
}

/** Names introduced by any `WITH` clause in the AST (they are not real tables). */
function collectCteNames(node: unknown, into: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectCteNames(item, into);
    return;
  }
  if (node === null || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "with" && Array.isArray(value)) {
      for (const cte of value as { name?: { value?: unknown } }[]) {
        const name = cte?.name?.value;
        if (typeof name === "string") into.add(name.toLowerCase());
      }
    }
    collectCteNames(value, into);
  }
}

/**
 * Real table and view names of both databases that a CTE may never shadow (T22 review F2): CTE names are
 * collected for the whole statement, not per scope, so a shadowing CTE could unlock an out-of-scope table.
 */
const RESERVED_NAMES = new Set([
  ...ALLOWED_MAIN_TABLES,
  ...ALLOWED_APP_TABLES,
  "image_analyses",
  "rule_results",
  "jev_requests",
  "jev_judgments",
  "chat_messages",
  "analytics_messages",
  "analytics_audit_log",
  "schema_migrations",
]);
const isReservedName = (name: string) => RESERVED_NAMES.has(name) || name.startsWith("sqlite_");

function checkTables(sql: string, ast: unknown): string | null {
  const cteNames = new Set<string>();
  collectCteNames(ast, cteNames);
  for (const cte of cteNames) if (isReservedName(cte)) return cte;
  for (const entry of parser.tableList(sql, PARSE_OPTIONS)) {
    const [, db, table] = entry.split("::");
    if (table === undefined) return entry;
    const schema = db === undefined || db === "null" ? null : db.toLowerCase();
    const name = table.toLowerCase();
    const display = schema === null ? table : `${db}.${table}`;
    if (schema === null) {
      if (cteNames.has(name) || ALLOWED_MAIN_TABLES.includes(name)) continue;
      return display;
    }
    if (schema === "main" && ALLOWED_MAIN_TABLES.includes(name)) continue;
    if (schema === "app" && ALLOWED_APP_TABLES.includes(name)) continue;
    return display;
  }
  return null;
}

export function checkSql(sql: string): SqlGuardResult {
  if (typeof sql !== "string") {
    return reject("parse_error", "Nie udało się przeanalizować zapytania SQL: brak tekstu zapytania.");
  }
  if (sql.length > SQL_MAX_LENGTH) {
    return reject(
      "too_long",
      `Zapytanie jest za długie (limit ${SQL_MAX_LENGTH} znaków).`,
    );
  }
  const normalizedSql = sql.trim().replace(/;$/, "").trim();
  if (normalizedSql === "") {
    return reject(
      "parse_error",
      "Nie udało się przeanalizować zapytania SQL: puste zapytanie.",
    );
  }

  let ast: unknown;
  try {
    ast = parser.astify(normalizedSql, PARSE_OPTIONS);
  } catch (err) {
    // The parser has no grammar for PRAGMA, ATTACH, DETACH, VACUUM, EXPLAIN, ...: such a statement is
    // "not a select" (never "allowed because parsing failed"); any other failure is a syntax error.
    if (NON_SELECT_KEYWORDS.has(leadingKeyword(normalizedSql)))
      return reject("not_select", MSG_NOT_SELECT);
    return reject(
      "parse_error",
      `Nie udało się przeanalizować zapytania SQL: ${shortParserMessage(err)}.`,
    );
  }

  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1)
    return reject("multiple_statements", MSG_NOT_SELECT);
  if ((statements[0] as { type?: unknown }).type !== "select")
    return reject("not_select", MSG_NOT_SELECT);

  if (/load_extension/i.test(normalizedSql)) {
    return reject(
      "forbidden_function",
      "Zapytanie używa niedozwolonej funkcji.",
    );
  }

  let forbidden: string | null;
  try {
    forbidden = checkTables(normalizedSql, statements[0]);
  } catch (err) {
    return reject(
      "parse_error",
      `Nie udało się przeanalizować zapytania SQL: ${shortParserMessage(err)}.`,
    );
  }
  if (forbidden !== null) {
    return reject(
      "forbidden_table",
      `Zapytanie odwołuje się do niedozwolonej tabeli: ${forbidden}.`,
    );
  }
  return { ok: true, normalizedSql };
}
