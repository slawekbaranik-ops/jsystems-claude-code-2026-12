import "server-only";
import path from "node:path";
import { z } from "zod";
import { isIsoDate } from "@/shared/iso-date";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface AppConfig {
  readonly openrouterApiKey: string;
  readonly llmModel: string;
  readonly llmReasoningEffortChat: "low" | "medium" | "high";
  readonly llmReasoningEffortVision: "low" | "medium" | "high";
  readonly jevModel: string;
  readonly jevBaseUrl: string;
  readonly jevTimeoutMs: number;
  readonly businessDate: string;
  readonly dataDir: string;
  readonly kbDir: string;
  readonly exerciseDataDir: string;
  readonly policiesDir: string;
  readonly thresholdsFile: string;
  readonly analyticsRowLimit: number;
  readonly analyticsTimeoutMs: number;
  readonly openrouterAppTitle: string;
}

const PREFIX = "Nieprawidłowa konfiguracja";

/** Empty strings count as unset (an `.env` file lists variables with empty values). */
const unsetIfEmpty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const text = (def: string) => z.preprocess(unsetIfEmpty, z.string().default(def));
const effort = (def: "low" | "medium" | "high") =>
  z.preprocess(unsetIfEmpty, z.enum(["low", "medium", "high"]).default(def));
const posInt = (def: number) => z.preprocess(unsetIfEmpty, z.coerce.number().int().positive().default(def));

const envSchema = z.object({
  OPENROUTER_API_KEY: z.preprocess(unsetIfEmpty, z.string({ error: "brak" }).min(1)),
  LLM_MODEL: text("openai/gpt-6-luna"),
  LLM_REASONING_EFFORT_CHAT: effort("medium"),
  LLM_REASONING_EFFORT_VISION: effort("low"),
  JEV_MODEL: text("typesafe/jev-1.13"),
  JEV_BASE_URL: text("https://openrouter.ai/api/alpha/decisions"),
  JEV_TIMEOUT_MS: posInt(20000),
  BUSINESS_DATE: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .refine(isIsoDate, { error: "BUSINESS_DATE musi być datą w formacie RRRR-MM-DD" })
      .default("2026-07-01"),
  ),
  DATA_DIR: text("./data"),
  KB_DIR: text("../course-materials/exercise-data/kb"),
  EXERCISE_DATA_DIR: text("../course-materials/exercise-data"),
  POLICIES_DIR: text("../docs/policies"),
  THRESHOLDS_FILE: text("./config/decision-thresholds.json"),
  ANALYTICS_ROW_LIMIT: posInt(200),
  ANALYTICS_TIMEOUT_MS: posInt(5000),
  OPENROUTER_APP_TITLE: text("Hardware Service Decision Copilot (PoC)"),
});

type Env = Record<string, string | undefined>;

/** Validates the environment and returns a frozen config. Paths are resolved against `process.cwd()`. */
export function loadConfig(env: Env = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => {
      const key = String(issue.path[0] ?? "");
      if (key === "OPENROUTER_API_KEY") return "brak OPENROUTER_API_KEY";
      if (key === "BUSINESS_DATE") return "BUSINESS_DATE musi być datą w formacie RRRR-MM-DD";
      return key ? `${key}: ${issue.message}` : issue.message;
    });
    throw new ConfigError(`${PREFIX}: ${[...new Set(messages)].join("; ")}`);
  }
  const e = parsed.data;
  const resolve = (p: string) => path.resolve(/*turbopackIgnore: true*/ process.cwd(), p);
  return Object.freeze({
    openrouterApiKey: e.OPENROUTER_API_KEY,
    llmModel: e.LLM_MODEL,
    llmReasoningEffortChat: e.LLM_REASONING_EFFORT_CHAT,
    llmReasoningEffortVision: e.LLM_REASONING_EFFORT_VISION,
    jevModel: e.JEV_MODEL,
    jevBaseUrl: e.JEV_BASE_URL,
    jevTimeoutMs: e.JEV_TIMEOUT_MS,
    businessDate: e.BUSINESS_DATE,
    dataDir: resolve(e.DATA_DIR),
    kbDir: resolve(e.KB_DIR),
    exerciseDataDir: resolve(e.EXERCISE_DATA_DIR),
    policiesDir: resolve(e.POLICIES_DIR),
    thresholdsFile: resolve(e.THRESHOLDS_FILE),
    analyticsRowLimit: e.ANALYTICS_ROW_LIMIT,
    analyticsTimeoutMs: e.ANALYTICS_TIMEOUT_MS,
    openrouterAppTitle: e.OPENROUTER_APP_TITLE,
  });
}

const CACHE_KEY = "__appConfig";

/** Cached on `globalThis` so Next.js module re-evaluation does not reload it. */
export function getConfig(): AppConfig {
  const g = globalThis as Record<string, unknown>;
  const cached = g[CACHE_KEY] as AppConfig | undefined;
  if (cached) return cached;
  const cfg = loadConfig();
  g[CACHE_KEY] = cfg;
  return cfg;
}
