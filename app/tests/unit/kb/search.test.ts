import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAll, getReferenceReader } from "@/server/db/connections";
import { loadCards, type Card } from "@/server/kb/cards";
import { createKbIndex, type KbIndex } from "@/server/kb/search";
import { APP_ROOT, makeTempDir, removeDir, seedOrThrow } from "../db/helpers";

const KB_DIR = path.resolve(APP_ROOT, process.env.KB_DIR || "../course-materials/exercise-data/kb");

const dataDir = makeTempDir();
let index: KbIndex;
let cards: Card[];

describe("KB search over real product cards", () => {
  beforeAll(() => {
    seedOrThrow(dataDir);
    const names = new Map(
      (getReferenceReader(dataDir).prepare("SELECT id, name FROM products").all() as { id: number; name: string }[]).map(
        (r) => [r.name, r.id] as const,
      ),
    );
    cards = loadCards(KB_DIR, (name) => names.get(name) ?? null);
    index = createKbIndex(cards);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("'bateria' finds the Nexon X15 card among the top hits", () => {
    const hits = index.search("bateria");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits.map((h) => h.productName)).toContain("Nexon X15");
  });

  it("'baterią' (inflected, with diacritic) finds battery-related cards", () => {
    const hits = index.search("baterią");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits.map((h) => h.productName)).toContain("Nexon X15");
  });

  it("'wyłącza się' finds Nexon X15 (Polish diacritics folded on both sides)", () => {
    const hits = index.search("wyłącza się");
    expect(hits[0]?.productName).toBe("Nexon X15");
  });

  it("'migotanie' finds Aurix ProBook 14 (OLED flicker)", () => {
    const hits = index.search("migotanie");
    expect(hits[0]?.productName).toBe("Aurix ProBook 14");
  });

  it("a 2-character query is rejected with the Polish message", () => {
    expect(() => index.search("ab")).toThrow("zapytanie zbyt krótkie");
    expect(() => index.search("  a ")).toThrow("zapytanie zbyt krótkie");
  });

  it("productId filter restricts hits to that product", () => {
    const hits = index.search("bateria", 1);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.productId === 1)).toBe(true);
  });

  it("FTS syntax characters in the query do not throw", () => {
    expect(() => index.search('"bateria" OR *')).not.toThrow();
    expect(() => index.search('bateria" NEAR(x y) ^')).not.toThrow();
  });
});
