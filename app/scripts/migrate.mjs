// `npm run db:migrate` — applies db/migrations/*.sql to DATA_DIR/app.db (ADR 003 §3.3).
// Imports the TypeScript runner directly (Node 24 type stripping; the module uses erasable syntax only).
import path from "node:path";

// package.json has no "type": the typeless-module notice for the .ts import is noise here.
process.removeAllListeners("warning");
const { migrateDataDir } = await import("../src/server/db/migrate.ts");

const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || "./data");
try {
  const applied = migrateDataDir(dataDir);
  console.log(applied.length ? `Zastosowano migracje: ${applied.join(", ")}` : "Baza app.db jest aktualna");
  console.log(`OK -> ${path.join(dataDir, "app.db")}`);
} catch (err) {
  console.error(`Migracja nie powiodła się: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
