/**
 * Startup checks (ADR 000 §6): the reference database must exist and `config/known-issues.json`
 * must match it and the KB. On failure the server refuses to start.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { getConfig } = await import("@/server/config");
    const { getReferenceReader, getWriter } = await import("@/server/db/connections");
    const { getKb } = await import("@/server/kb/known-issues");
    getConfig();
    getReferenceReader(); // throws "Brak bazy referencyjnej – uruchom npm run db:seed"
    getWriter(); // creates and migrates app.db
    getKb(); // loads cards and runs checkKnownIssues against lab.db and KB_DIR
  } catch (err) {
    console.error(`Uruchomienie przerwane: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
