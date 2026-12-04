import { getConfig } from "@/server/config";
import { getReferenceReader, getWriter } from "@/server/db/connections";
import { getKb } from "@/server/kb/known-issues";

/**
 * Node-only startup checks (ADR 000 §6): the reference database must exist and
 * `config/known-issues.json` must match it and the KB. On failure the server refuses to start.
 * Kept out of `instrumentation.ts` so the Edge bundle never sees `process.exit`.
 */
export function runStartupChecks(): void {
  try {
    getConfig();
    getReferenceReader(); // throws "Brak bazy referencyjnej – uruchom npm run db:seed"
    getWriter(); // creates and migrates app.db
    getKb(); // loads cards and runs checkKnownIssues against lab.db and KB_DIR
  } catch (err) {
    console.error(`Uruchomienie przerwane: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
