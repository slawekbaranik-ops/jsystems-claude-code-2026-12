import "server-only";
import { isStepCount, streamText, tool, type ModelMessage } from "ai";
import { getConfig } from "@/server/config";
import { createAnalyticsRunner, type AnalyticsRunner } from "@/server/db/analytics-runner";
import {
  RUN_SQL_MAX_ATTEMPTS,
  RUN_SQL_MODEL_ROWS,
  runSqlInputSchema,
  type RunSqlOutput,
  type SqlResultData,
} from "@/shared/analytics";
import { llm, openrouterOptions, recordLlmCall } from "./provider";
import { loadPrompt } from "./prompts";

const MAX_OUTPUT_TOKENS = 4000;
const MAX_STEPS = 5;

export interface RunSqlToolDeps {
  sessionId: string;
  /** Defaults to the real guarded runner (ADR 003 §3.6). */
  runner?: AnalyticsRunner;
  /** Row limit reported to the model; defaults to `ANALYTICS_ROW_LIMIT` (must match the runner). */
  rowLimit?: number;
  /** Called with every successful result; the route turns it into a `data-sql-result` part. */
  emit?: (data: SqlResultData, toolCallId: string) => void;
}

/**
 * The only analytics tool. One instance = one HTTP request = one user question: the attempt counter lives in the
 * closure, and the limit (1 + 2 corrections) is enforced here, not in the prompt.
 */
export function createRunSqlTool(deps: RunSqlToolDeps) {
  const runner = deps.runner ?? createAnalyticsRunner();
  let calls = 0;
  let failures = 0;
  let inFlight = 0;
  let lastError: string | null = null;

  return tool({
    description:
      "Wykonuje jedno zapytanie SELECT (SQLite) na dozwolonych tabelach i zwraca kolumny, pierwsze wiersze, liczbę wierszy i wykonane SQL. " +
      "Błąd zwraca w polu `error`. Maksymalnie 3 próby na pytanie.",
    inputSchema: runSqlInputSchema,
    execute: async ({ sql }, options): Promise<RunSqlOutput> => {
      if (failures + inFlight >= RUN_SQL_MAX_ATTEMPTS) {
        return { error: "attempt_limit_reached", lastError: lastError ?? "Przekroczono limit prób zapytania." };
      }
      calls += 1;
      inFlight += 1;
      let res;
      try {
        res = await runner.run({ sessionId: deps.sessionId, sql, attempt: calls });
      } finally {
        inFlight -= 1;
      }
      if (!res.ok) {
        failures += 1;
        lastError = res.messagePl;
        return { error: res.messagePl, code: res.code, attemptsLeft: Math.max(0, RUN_SQL_MAX_ATTEMPTS - failures) };
      }
      const { columns, rows, rowCount, truncated, sql: executed } = res.result;
      deps.emit?.({ columns, rows, truncated, sql: executed }, options.toolCallId);
      return {
        columns,
        rows: rows.slice(0, RUN_SQL_MODEL_ROWS),
        rowCount,
        truncated,
        rowLimit: deps.rowLimit ?? getConfig().analyticsRowLimit,
        sql: executed,
      };
    },
  });
}

export function createAnalyticsTools(deps: RunSqlToolDeps) {
  return { run_sql: createRunSqlTool(deps) };
}
export type AnalyticsToolSet = ReturnType<typeof createAnalyticsTools>;

const pad = (n: number) => String(n).padStart(2, "0");

/** Last full calendar quarter before `businessDate` (`[start, endExclusive)`) and the year start, all ISO dates. */
export function quarterBounds(businessDate: string): { start: string; endExclusive: string; yearStart: string } {
  const year = Number(businessDate.slice(0, 4));
  const month = Number(businessDate.slice(5, 7));
  const currentQuarter = Math.floor((month - 1) / 3); // 0..3
  const endYear = year;
  const endMonth = currentQuarter * 3 + 1;
  const startYear = currentQuarter === 0 ? year - 1 : year;
  const startMonth = currentQuarter === 0 ? 10 : (currentQuarter - 1) * 3 + 1;
  return {
    start: `${startYear}-${pad(startMonth)}-01`,
    endExclusive: `${endYear}-${pad(endMonth)}-01`,
    yearStart: `${year}-01-01`,
  };
}

/** Prompt text with the business date and the derived quarter bounds injected (computed by code, not by the model). */
export function buildAnalyticsInstructions(businessDate: string = getConfig().businessDate): string {
  const { text } = loadPrompt("analytics");
  const q = quarterBounds(businessDate);
  return text
    .replaceAll("{{BUSINESS_DATE}}", businessDate)
    .replaceAll("{{LAST_QUARTER_START}}", q.start)
    .replaceAll("{{LAST_QUARTER_END}}", q.endExclusive)
    .replaceAll("{{YEAR_START}}", q.yearStart);
}

export function streamAnalyticsAgent(args: { messages: ModelMessage[]; tools: AnalyticsToolSet }) {
  return streamText({
    model: llm(),
    instructions: buildAnalyticsInstructions(),
    messages: args.messages,
    tools: args.tools,
    stopWhen: isStepCount(MAX_STEPS),
    providerOptions: openrouterOptions({ effort: getConfig().llmReasoningEffortChat }),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onStepEnd: (step) => {
      recordLlmCall(step);
    },
  });
}
