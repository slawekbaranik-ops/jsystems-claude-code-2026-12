import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { getConfig } from "@/server/config";
import { recordRealCall } from "@/server/telemetry/real-call-log";

type Provider = ReturnType<typeof createOpenRouter>;
const CACHE_KEY = "__openrouterProvider";

export function getOpenRouter(): Provider {
  const g = globalThis as Record<string, unknown>;
  const cached = g[CACHE_KEY] as Provider | undefined;
  if (cached) return cached;
  const cfg = getConfig();
  const provider = createOpenRouter({
    apiKey: cfg.openrouterApiKey,
    appUrl: "http://localhost:3000",
    appName: cfg.openrouterAppTitle,
  });
  g[CACHE_KEY] = provider;
  return provider;
}

export function llm(modelId?: string) {
  return getOpenRouter()(modelId ?? getConfig().llmModel);
}

export function openrouterOptions(opts: { effort: "low" | "medium" | "high"; structured?: boolean }) {
  return {
    openrouter: {
      usage: { include: true },
      reasoning: { effort: opts.effort, exclude: true },
      ...(opts.structured ? { provider: { require_parameters: true } } : {}),
    },
  };
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Cost in USD (ADR 006 B-20): `usage.cost` when > 0 (non-BYOK), else the upstream inference cost (BYOK reports cost 0).
 * Handles both camelCase (`costDetails.upstreamInferenceCost`) and raw snake_case keys.
 */
export function extractCost(providerMetadata: unknown): number | null {
  const usage = (providerMetadata as { openrouter?: { usage?: Record<string, unknown> } } | undefined)?.openrouter
    ?.usage;
  if (!usage) return null;
  const cost = num(usage.cost);
  if (cost !== undefined && cost > 0) return cost;
  const camel = num((usage.costDetails as { upstreamInferenceCost?: unknown } | undefined)?.upstreamInferenceCost);
  const snake = num((usage.cost_details as { upstream_inference_cost?: unknown } | undefined)?.upstream_inference_cost);
  return camel ?? snake ?? cost ?? null;
}

/** Records one real LLM call (model, snapshot, cost) for the test runner's summary. Returns the cost. Never throws. */
export function recordLlmCall(result: {
  providerMetadata?: unknown;
  response?: { modelId?: string | null } | null;
}): number | null {
  const costUsd = extractCost(result.providerMetadata);
  recordRealCall({
    kind: "llm",
    model: getConfig().llmModel,
    snapshot: result.response?.modelId ?? null,
    costUsd,
  });
  return costUsd;
}

export const MSG_CONFIG_ERROR = "Błąd konfiguracji modelu (klucz/kredyty)";

/** Maps provider auth/credit errors (401/402) to the user-facing configuration message; otherwise null. */
export function mapProviderError(err: unknown): string | null {
  const e = err as { statusCode?: unknown; status?: unknown; cause?: unknown } | null;
  const status = e?.statusCode ?? e?.status;
  if (status === 401 || status === 402) return MSG_CONFIG_ERROR;
  if (e?.cause && e.cause !== err) return mapProviderError(e.cause);
  return null;
}
