import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAll, getReferenceReader } from "@/server/db/connections";
import { createReferenceQueries, type ReferenceQueries } from "@/server/db/reference-queries";
import { getKnownIssuesSection, loadCards, type Card } from "@/server/kb/cards";
import type { KnownIssuesConfig } from "@/shared/known-issues";
import { checkKnownIssues, KnownIssuesConfigError, knownIssueForProduct, loadKnownIssues } from "@/server/kb/known-issues";
import { APP_ROOT, makeTempDir, removeDir, seedOrThrow } from "../db/helpers";

const KB_DIR = path.resolve(APP_ROOT, process.env.KB_DIR || "../course-materials/exercise-data/kb");
const CONFIG_FILE = path.resolve(APP_ROOT, "config/known-issues.json");

const dataDir = makeTempDir();
let refs: ReferenceQueries;
let cards: Card[];
let cfg: KnownIssuesConfig;

describe("known-issues config vs cards and lab.db", () => {
  beforeAll(() => {
    seedOrThrow(dataDir);
    refs = createReferenceQueries(dataDir);
    const names = new Map(
      (getReferenceReader(dataDir).prepare("SELECT id, name FROM products").all() as { id: number; name: string }[]).map(
        (r) => [r.name, r.id] as const,
      ),
    );
    cards = loadCards(KB_DIR, (name) => names.get(name) ?? null);
    cfg = loadKnownIssues(CONFIG_FILE);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("every textPl is a substring of its card's 'Znane problemy' section", () => {
    expect(cfg.entries.length).toBeGreaterThan(0);
    for (const entry of cfg.entries) {
      const card = cards.find((c) => c.file === entry.cardFile);
      expect(card, `karta ${entry.cardFile}`).toBeDefined();
      const section = getKnownIssuesSection(card!);
      expect(section, `sekcja Znane problemy w ${entry.cardFile}`).not.toBeNull();
      expect(section!).toContain(entry.textPl);
    }
  });

  it("every productId exists in lab.db and its name matches the card's product", () => {
    for (const entry of cfg.entries) {
      const product = refs.product(entry.productId);
      expect(product, `productId ${entry.productId}`).not.toBeNull();
      const card = cards.find((c) => c.file === entry.cardFile)!;
      expect(card.productId).toBe(entry.productId);
      expect(product!.name).toBe(card.productName);
    }
  });

  it("checkKnownIssues passes for the real config", () => {
    expect(() =>
      checkKnownIssues({ cfg, kbDir: KB_DIR, productExists: (id) => refs.product(id) !== null }),
    ).not.toThrow();
  });

  it("checkKnownIssues fails on an unknown productId and lists it", () => {
    const base = cfg.entries[0]!;
    const bad: KnownIssuesConfig = { ...cfg, entries: [...cfg.entries, { ...base, productId: 9999, issueId: "unknown-id" }] };
    expect(() => checkKnownIssues({ cfg: bad, kbDir: KB_DIR, productExists: (id) => refs.product(id) !== null })).toThrow(
      KnownIssuesConfigError,
    );
    try {
      checkKnownIssues({ cfg: bad, kbDir: KB_DIR, productExists: (id) => refs.product(id) !== null });
    } catch (err) {
      expect((err as Error).message).toContain("9999");
    }
  });

  it("checkKnownIssues fails on a missing cardFile and lists it", () => {
    const base = cfg.entries[0]!;
    const bad: KnownIssuesConfig = { ...cfg, entries: [{ ...base, cardFile: "nie-ma-takiej-karty.md" }] };
    expect(() => checkKnownIssues({ cfg: bad, kbDir: KB_DIR, productExists: () => true })).toThrow(KnownIssuesConfigError);
    try {
      checkKnownIssues({ cfg: bad, kbDir: KB_DIR, productExists: () => true });
    } catch (err) {
      expect((err as Error).message).toContain("nie-ma-takiej-karty.md");
    }
  });

  it("knownIssueForProduct returns the entry for product 1 and null for a product without one", () => {
    expect(knownIssueForProduct(cfg, 1)?.issueId).toBe("nexon-x15-battery");
    expect(knownIssueForProduct(cfg, 4)).toBeNull();
  });
});
