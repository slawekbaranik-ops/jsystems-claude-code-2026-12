/** Startup checks run only in the Node.js runtime (see `instrumentation-node.ts`). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { runStartupChecks } = await import("./instrumentation-node");
    runStartupChecks();
  }
}
