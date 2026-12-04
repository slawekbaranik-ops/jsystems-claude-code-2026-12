import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { knownIssuesConfigSchema, type KnownIssueEntry, type KnownIssuesConfig } from "@/shared/known-issues";
import { getConfig } from "@/server/config";
import { getReferenceReader } from "@/server/db/connections";
import { createReferenceQueries } from "@/server/db/reference-queries";
import { loadCards, type Card } from "./cards";
import { createKbIndex, type KbIndex } from "./search";

export class KnownIssuesConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnownIssuesConfigError";
  }
}

/** Reads and zod-validates `config/known-issues.json` (ADR 002 §3.3). */
export function loadKnownIssues(file: string): KnownIssuesConfig {
  const parsed = knownIssuesConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new KnownIssuesConfigError(`Nieprawidłowy plik ${file}: ${details}`);
  }
  return parsed.data;
}

/** The known-issue entry of a product, or null when the product has none. */
export function knownIssueForProduct(cfg: KnownIssuesConfig, productId: number): KnownIssueEntry | null {
  return cfg.entries.find((e) => e.productId === productId) ?? null;
}

export interface KnownIssuesCheckInput {
  cfg: KnownIssuesConfig;
  kbDir: string;
  productExists: (productId: number) => boolean;
}

/**
 * Startup check: every `productId` must exist in lab.db and every `cardFile` in KB_DIR.
 * Throws one error that lists all problems, not just the first.
 */
export function checkKnownIssues({ cfg, kbDir, productExists }: KnownIssuesCheckInput): void {
  const problems: string[] = [];
  for (const entry of cfg.entries) {
    if (!productExists(entry.productId)) {
      problems.push(`productId ${entry.productId} (${entry.issueId}) nie istnieje w lab.db`);
    }
    if (!existsSync(path.join(kbDir, entry.cardFile))) {
      problems.push(`cardFile ${entry.cardFile} (${entry.issueId}) nie istnieje w ${kbDir}`);
    }
  }
  if (problems.length > 0) {
    throw new KnownIssuesConfigError(`Błędna konfiguracja known-issues:\n- ${problems.join("\n- ")}`);
  }
}

export interface Kb {
  cards: Card[];
  index: KbIndex;
  config: KnownIssuesConfig;
}

const KB_KEY = "__hsdcKb";

/**
 * Process-wide KB (cards, search index, known-issues config), built on first use and cached on
 * `globalThis` so Next.js dev hot reload does not rebuild it. Runs the startup check; throws
 * `KnownIssuesConfigError` when the config does not match lab.db or KB_DIR.
 */
export function getKb(): Kb {
  const g = globalThis as Record<string, unknown>;
  const cached = g[KB_KEY] as Kb | undefined;
  if (cached) return cached;

  const config = getConfig();
  const kbDir = path.resolve(config.kbDir);
  const products = new Map(
    (getReferenceReader().prepare("SELECT id, name FROM products").all() as { id: number; name: string }[]).map(
      (r) => [r.name, r.id] as const,
    ),
  );
  const cards = loadCards(kbDir, (name) => products.get(name) ?? null);
  const cfg = loadKnownIssues(path.resolve(process.cwd(), "config/known-issues.json"));
  const refs = createReferenceQueries();
  checkKnownIssues({ cfg, kbDir, productExists: (id) => refs.product(id) !== null });

  const kb: Kb = { cards, index: createKbIndex(cards), config: cfg };
  g[KB_KEY] = kb;
  return kb;
}
