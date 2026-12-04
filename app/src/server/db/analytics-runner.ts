import "server-only";
import { fork, type ChildProcess } from "node:child_process";
import path from "node:path";
import { getConfig } from "../config";
import { createAuditLog } from "./audit-log";
import { checkSql, type SqlGuardCode } from "./sql-guard";

/** Runs model-written SQL: guard, then a forked read-only child with a hard timeout (ADR 003 §3.6). */

export interface AnalyticsResult {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  durationMs: number;
  /** The normalized SQL that was executed (before the row-limit wrapper). */
  sql: string;
}

export type AnalyticsRunResult =
  | { ok: true; result: AnalyticsResult }
  | { ok: false; code: "rejected" | "error" | "timeout"; reason?: SqlGuardCode; messagePl: string };

export interface AnalyticsRunInput {
  sessionId: string;
  sql: string;
  attempt: number;
}

export interface AnalyticsRunnerOptions {
  dataDir?: string;
  rowLimit?: number;
  timeoutMs?: number;
  runnerPath?: string;
  /** Called with the child PID right after the fork (tests use it to check the process is gone after a timeout). */
  onSpawn?: (pid: number) => void;
}

export interface AnalyticsRunner {
  run(input: AnalyticsRunInput): Promise<AnalyticsRunResult>;
}

type ChildReply =
  | { ok: true; columns: string[]; rows: unknown[][]; rowCount: number; truncated: boolean; durationMs: number }
  | { ok: false; code: "error" | "rejected"; reason?: SqlGuardCode; message: string };

type ChildOutcome = { kind: "reply"; reply: ChildReply } | { kind: "timeout" } | { kind: "crash"; message: string };

const KILL_GRACE_MS = 300;
/** At most this many analytics children at once per server process (T22 review F4). */
const MAX_CONCURRENT = 2;
let active = 0;
const MAX_AUDIT_SQL = 5000;

export function createAnalyticsRunner(options: AnalyticsRunnerOptions = {}): AnalyticsRunner {
  const dataDir = options.dataDir ?? getConfig().dataDir;
  const rowLimit = options.rowLimit ?? getConfig().analyticsRowLimit;
  const timeoutMs = options.timeoutMs ?? getConfig().analyticsTimeoutMs;
  const runnerPath =
    options.runnerPath ?? path.resolve(/*turbopackIgnore: true*/ process.cwd(), "scripts/sql-runner.mjs");
  const audit = createAuditLog(dataDir);

  function runChild(sql: string): Promise<ChildOutcome> {
    return new Promise((resolve) => {
      let settled = false;
      let timedOut = false;
      let child: ChildProcess;
      try {
        // Minimal environment (no API keys) and a small V8 heap for the child (T22 review F4/F6).
        const env: Record<string, string> = {};
        if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
        child = fork(runnerPath, [], {
          execArgv: ["--max-old-space-size=256"],
          env: env as NodeJS.ProcessEnv,
          stdio: ["ignore", "ignore", "ignore", "ipc"],
        });
      } catch (err) {
        resolve({ kind: "crash", message: err instanceof Error ? err.message : String(err) });
        return;
      }
      if (child.pid !== undefined) options.onSpawn?.(child.pid);

      const killTimer = setTimeout(() => {
        timedOut = true;
        child.kill();
        // Resolve once the process is gone ('exit'); the grace timer only guards against a missing event.
        setTimeout(() => settle({ kind: "timeout" }), KILL_GRACE_MS).unref();
      }, timeoutMs);
      function settle(outcome: ChildOutcome) {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        if (child.exitCode === null && child.signalCode === null) child.kill();
        resolve(outcome);
      }

      child.once("message", (reply) => {
        settle({ kind: "reply", reply: reply as ChildReply });
        child.kill();
      });
      child.on("error", (err) => settle({ kind: "crash", message: err.message }));
      child.once("exit", (code) => {
        if (timedOut) settle({ kind: "timeout" });
        else settle({ kind: "crash", message: `proces zapytania zakończył się kodem ${code}` });
      });
      child.send({
        labPath: path.join(dataDir, "lab.db"),
        appPath: path.join(dataDir, "app.db"),
        sql,
        rowLimit,
      });
    });
  }

  return {
    async run({ sessionId, sql, attempt }) {
      const started = performance.now();
      const finish = (
        outcome: AnalyticsRunResult,
        extra: { error?: string; rowCount?: number; truncated?: boolean } = {},
      ): AnalyticsRunResult => {
        audit.record({
          sessionId,
          attempt,
          sqlText:
            typeof sql === "string" && sql.length > MAX_AUDIT_SQL
              ? `${sql.slice(0, MAX_AUDIT_SQL)}… [obcięto]`
              : String(sql),
          status: outcome.ok ? "ok" : outcome.code,
          rejectReason: outcome.ok ? null : (outcome.reason ?? null),
          error: extra.error ?? null,
          rowCount: extra.rowCount ?? null,
          truncated: extra.truncated ?? false,
          durationMs: performance.now() - started,
        });
        return outcome;
      };

      const guard = checkSql(sql);
      if (!guard.ok) {
        return finish({ ok: false, code: "rejected", reason: guard.code, messagePl: guard.messagePl });
      }

      if (active >= MAX_CONCURRENT) {
        return finish(
          { ok: false, code: "error", messagePl: "Zbyt wiele równoczesnych zapytań analitycznych. Spróbuj ponownie za chwilę." },
          { error: "concurrency_limit" },
        );
      }
      active++;
      let outcome: ChildOutcome;
      try {
        outcome = await runChild(guard.normalizedSql);
      } finally {
        active--;
      }
      if (outcome.kind === "timeout") {
        return finish({
          ok: false,
          code: "timeout",
          messagePl: `Zapytanie przekroczyło limit czasu (${timeoutMs / 1000} s) i zostało przerwane.`,
        });
      }
      if (outcome.kind === "crash") {
        return finish(
          { ok: false, code: "error", messagePl: `Zapytanie nie powiodło się: ${outcome.message}.` },
          { error: outcome.message },
        );
      }
      const reply = outcome.reply;
      if (reply.ok) {
        return finish(
          {
            ok: true,
            result: {
              columns: reply.columns,
              rows: reply.rows,
              rowCount: reply.rowCount,
              truncated: reply.truncated,
              durationMs: reply.durationMs,
              sql: guard.normalizedSql,
            },
          },
          { rowCount: reply.rowCount, truncated: reply.truncated },
        );
      }
      if (reply.code === "rejected") {
        return finish({
          ok: false,
          code: "rejected",
          reason: reply.reason ?? "multiple_statements",
          messagePl: "Dozwolone są tylko pojedyncze zapytania SELECT.",
        });
      }
      return finish(
        { ok: false, code: "error", messagePl: `Zapytanie nie powiodło się: ${reply.message}.` },
        { error: reply.message },
      );
    },
  };
}
