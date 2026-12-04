// `npm run db:seed` — builds DATA_DIR/lab.db from the exercise data (ADR 003 §3.2).
// Never touches app.db. Env: DATA_DIR (default ./data), EXERCISE_DATA_DIR (default ../course-materials/exercise-data).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || "./data");
const exerciseDir = path.resolve(process.cwd(), process.env.EXERCISE_DATA_DIR || "../course-materials/exercise-data");
const indexesSql = path.join(appRoot, "db", "lab-indexes.sql");
const loader = path.join(exerciseDir, "load-sqlite.mjs");
const tmpDir = path.join(dataDir, "seed-tmp");

const EXPECTED = { products: 60, customers: 800, orders: 5042, order_items: 6880, complaints: 435 };

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function cleanup() {
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // leftovers of seed-tmp are harmless; the next run removes them
  }
}

function main() {
  if (!existsSync(loader)) return fail(`Nie znaleziono loadera danych: ${loader}`);
  mkdirSync(dataDir, { recursive: true });
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  // 1. The unchanged course loader writes lab.db into its working directory.
  const run = spawnSync(process.execPath, [loader], { cwd: tmpDir, encoding: "utf8" });
  if (run.status !== 0) return fail(`Loader zakończył się błędem (kod ${run.status}):\n${run.stderr || run.stdout}`);
  const freshDb = path.join(tmpDir, "lab.db");

  // 2. Indexes + ANALYZE, 3. counts.
  const db = new DatabaseSync(freshDb);
  const counts = {};
  try {
    db.exec(readFileSync(indexesSql, "utf8"));
    db.exec("ANALYZE");
    for (const table of Object.keys(EXPECTED)) {
      counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    }
  } finally {
    db.close();
  }
  for (const [table, n] of Object.entries(counts)) console.log(`${table}: ${n}`);
  const wrong = Object.entries(EXPECTED).filter(([table, n]) => counts[table] !== n);
  if (wrong.length > 0) {
    return fail(
      `Nieoczekiwana liczba wierszy: ${wrong.map(([t, n]) => `${t} ${counts[t]} (oczekiwano ${n})`).join(", ")}`,
    );
  }

  // 4. Replace lab.db. On Windows the rename fails while another process holds the file open.
  const target = path.join(dataDir, "lab.db");
  try {
    renameSync(freshDb, target);
  } catch (err) {
    if (err && ["EBUSY", "EPERM", "EACCES"].includes(err.code)) {
      return fail("Zatrzymaj aplikację przed ponownym zasileniem bazy");
    }
    return fail(`Nie udało się podmienić lab.db: ${err instanceof Error ? err.message : err}`);
  }
  console.log(`OK -> ${target}`);
}

try {
  main();
} finally {
  cleanup();
}
