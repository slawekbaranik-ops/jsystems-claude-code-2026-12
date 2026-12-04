import "server-only";
import type { RawJudgment } from "@/shared/jev";
import { getConfig } from "@/server/config";
import { recordRealCall } from "@/server/telemetry/real-call-log";
import { parseJevResponse } from "./parse";
import { JEV_QUESTIONS } from "./questions";
import type { JevState } from "./state";

export type RawJevResult =
  | {
      status: "ok";
      judgments: RawJudgment[];
      snapshot: string;
      requestId: string | null;
      costUsd: number | null;
      latencyMs: number;
    }
  | { status: "unavailable"; reason: string };

export interface AskJevOptions {
  caseId?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  /** Backoff before retry n (ms). Default 1 s, 3 s. */
  backoffMs?: number[];
}

const RETRY_STATUSES = new Set([429, 500, 502, 503, 524, 529]);
const DEFAULT_BACKOFF = [1000, 3000];
const MAX_RETRY_AFTER_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Connection refused, or a URL fetch itself refuses ("bad port" for blocked ports such as 9): never worth retrying. */
function isConnectionRefused(err: unknown): boolean {
  const cause = (err as { cause?: { code?: string; message?: string; errors?: { code?: string }[] } } | null)?.cause;
  if (cause?.message === "bad port") return true;
  if (cause?.code === "ECONNREFUSED") return true;
  return Array.isArray(cause?.errors) && cause.errors.some((e) => e?.code === "ECONNREFUSED");
}

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const s = Number(h);
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, MAX_RETRY_AFTER_MS) : null;
}

/**
 * Asks Jev the four questions about the compact state (ADR 002 §3.4/§5). Never throws.
 * Retries 429/500/502/503/524/529 and network errors up to 2 times; 4xx and connection refused fail fast.
 * `reason` always ends with `attempts=N`.
 */
export async function askJev(state: JevState, opts: AskJevOptions = {}): Promise<RawJevResult> {
  let apiKey: string;
  let model: string;
  let baseUrl: string;
  let timeoutMs: number;
  try {
    const cfg = opts.apiKey && opts.model && opts.baseUrl && opts.timeoutMs ? null : getConfig();
    apiKey = opts.apiKey ?? cfg!.openrouterApiKey;
    model = opts.model ?? cfg!.jevModel;
    baseUrl = opts.baseUrl ?? cfg!.jevBaseUrl;
    timeoutMs = opts.timeoutMs ?? cfg!.jevTimeoutMs;
  } catch (err) {
    return { status: "unavailable", reason: `config_error attempts=0 (${err instanceof Error ? err.name : "error"})` };
  }
  const backoff = opts.backoffMs ?? DEFAULT_BACKOFF;
  const body = JSON.stringify({ model, state, questions: JEV_QUESTIONS, session_id: opts.caseId ?? "case" });
  const maxAttempts = backoff.length + 1;

  let lastReason = "unknown";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const started = Date.now();
    let wait: number | null = null;
    try {
      const res = await fetch(baseUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - started;
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      const obj = (json ?? {}) as { model?: unknown; error?: { code?: unknown } };
      const snapshot = typeof obj.model === "string" ? obj.model : null;
      if (res.ok) {
        const parsed = parseJevResponse(json);
        recordRealCall({
          kind: "jev",
          model,
          snapshot: parsed.ok ? parsed.snapshot : snapshot,
          costUsd: parsed.ok ? parsed.costUsd : null,
        });
        if (!parsed.ok) {
          console.warn(`jev: unusable response (${parsed.reason})`);
          return { status: "unavailable", reason: `${parsed.reason} attempts=${attempt}` };
        }
        return {
          status: "ok",
          judgments: parsed.judgments,
          snapshot: parsed.snapshot,
          requestId: parsed.requestId,
          costUsd: parsed.costUsd,
          latencyMs,
        };
      }
      recordRealCall({ kind: "jev", model, snapshot, costUsd: null });
      const code = obj.error?.code !== undefined ? String(obj.error.code) : String(res.status);
      lastReason = `http_${res.status} code=${code} attempts=${attempt}`;
      console.warn(`jev: HTTP ${res.status} (code ${code}), attempt ${attempt}`);
      if (!RETRY_STATUSES.has(res.status)) return { status: "unavailable", reason: lastReason };
      wait = res.status === 429 ? retryAfterMs(res) : null;
    } catch (err) {
      const name = err instanceof Error ? err.name : "error";
      if (isConnectionRefused(err)) {
        console.warn("jev: connection refused");
        return { status: "unavailable", reason: `connection_refused attempts=${attempt}` };
      }
      lastReason = `network_error ${name} attempts=${attempt}`;
      console.warn(`jev: ${name}, attempt ${attempt}`);
    }
    if (attempt < maxAttempts) await sleep(wait ?? backoff[attempt - 1]!);
  }
  return { status: "unavailable", reason: lastReason };
}
