// Forward-only migrations runner (ADR 003 §3.3).
// Deliberately plain, erasable TypeScript with node: imports only and no `server-only`, so that
// `scripts/migrate.mjs` can run it with Node's type stripping, without a build step.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

export interface MigrationFile {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export function defaultMigrationsDir(): string {
  return path.resolve(process.cwd(), "db", "migrations");
}

/** Checksum ignores line endings, so a CRLF checkout of the same file does not look "changed". */
function checksumOf(sql: string): string {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

export function readMigrationFiles(dir: string): MigrationFile[] {
  const files = readdirSync(dir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();
  const seen = new Set<number>();
  return files.map((file) => {
    const version = Number.parseInt(file.slice(0, 4), 10);
    if (seen.has(version)) throw new MigrationError(`Zduplikowany numer migracji: ${file}`);
    seen.add(version);
    const sql = readFileSync(path.join(dir, file), "utf8");
    return { version, name: file.replace(/\.sql$/, ""), sql, checksum: checksumOf(sql) };
  });
}

/**
 * Applies pending migrations, each in one transaction. Throws `MigrationError` when the
 * checksum of an already applied migration differs from the file on disk.
 * Returns the names of the migrations applied by this call.
 */
export function runMigrations(db: DatabaseSync, migrationsDir: string = defaultMigrationsDir()): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    checksum   TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Map<number, { name: string; checksum: string }>();
  for (const row of db.prepare("SELECT version, name, checksum FROM schema_migrations").all() as {
    version: number;
    name: string;
    checksum: string;
  }[]) {
    applied.set(row.version, row);
  }

  const done: string[] = [];
  for (const mig of readMigrationFiles(migrationsDir)) {
    const prev = applied.get(mig.version);
    if (prev) {
      if (prev.checksum !== mig.checksum) {
        throw new MigrationError(
          `Zmieniono zastosowaną migrację ${mig.name}: suma kontrolna nie zgadza się z zapisaną w schema_migrations`,
        );
      }
      continue;
    }
    db.exec("BEGIN");
    try {
      db.exec(mig.sql);
      db.prepare("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)").run(
        mig.version,
        mig.name,
        mig.checksum,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    done.push(mig.name);
  }
  return done;
}

/** Opens `<dataDir>/app.db` on its own connection (used by the CLI), migrates it and closes it. */
export function migrateDataDir(dataDir: string, migrationsDir: string = defaultMigrationsDir()): string[] {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "app.db"), { timeout: 5000 });
  try {
    db.exec("PRAGMA journal_mode = WAL");
    return runMigrations(db, migrationsDir);
  } finally {
    db.close();
  }
}
