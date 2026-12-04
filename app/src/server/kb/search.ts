import "server-only";
import { DatabaseSync } from "node:sqlite";
import type { Card } from "./cards";

export const KB_QUERY_TOO_SHORT = "zapytanie zbyt krótkie";
const MIN_QUERY_CHARS = 3;
const MAX_HITS = 3;
const SNIPPET_CHARS = 160;

export class KbQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KbQueryError";
  }
}

/** One ranked card section (ADR 003 §4 `KbHit`). */
export interface KbHit {
  productId: number | null;
  productName: string;
  section: string;
  snippet: string;
  file: string;
}

export interface KbIndex {
  /** Up to 3 hits ranked by bm25. Throws `KbQueryError` when the trimmed query is shorter than 3 characters. */
  search(query: string, productId?: number): KbHit[];
}

/**
 * `remove_diacritics` in FTS5 does not fold `ł`/`Ł` (they have no decomposition), so the index and the
 * query are both folded per code point: combining marks are dropped and `ł` becomes `l`. One code point
 * maps to one code point, so string indexes stay aligned with the original text (used for snippets).
 */
function foldChar(ch: string): string {
  if (ch === "ł") return "l";
  if (ch === "Ł") return "L";
  const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
  return base.length === 1 ? base : ch;
}

export function foldText(text: string): string {
  return [...text].map(foldChar).join("");
}

/**
 * Query words: folded, split on anything that is not a letter or digit (so FTS syntax characters
 * never reach MATCH), lightly stemmed (inflection endings dropped from words of 6+ characters),
 * and words shorter than the trigram minimum are dropped.
 */
export function queryTerms(query: string): string[] {
  if ([...query.trim()].length < MIN_QUERY_CHARS) throw new KbQueryError(KB_QUERY_TOO_SHORT);
  return foldText(query.trim())
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.length >= 6 ? word.slice(0, word.length - 2) : word))
    .filter((word) => word.length >= MIN_QUERY_CHARS);
}

function snippetFor(raw: string, folded: string, terms: string[]): string {
  const lower = folded.toLowerCase();
  let position = -1;
  for (const term of terms) {
    const at = lower.indexOf(term);
    if (at >= 0 && (position < 0 || at < position)) position = at;
  }
  const start = Math.max(0, position < 0 ? 0 : position - 40);
  const end = Math.min(raw.length, start + SNIPPET_CHARS);
  const body = raw.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < raw.length ? "…" : ""}`;
}

/** Private in-memory FTS5 index over card sections; built once at startup (ADR 003 §3.7). */
export function createKbIndex(cards: Card[]): KbIndex {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE VIRTUAL TABLE kb USING fts5(
      product_id UNINDEXED, product_name UNINDEXED, section UNINDEXED, file UNINDEXED, raw UNINDEXED,
      text,
      tokenize = 'trigram remove_diacritics 1'
    )`);
  const insert = db.prepare("INSERT INTO kb (product_id, product_name, section, file, raw, text) VALUES (?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const card of cards) {
      for (const section of card.sections) {
        insert.run(card.productId, card.productName, section.title, card.file, section.text, foldText(section.text));
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  const ranked = db.prepare(
    `SELECT product_id AS productId, product_name AS productName, section, file, raw
       FROM kb WHERE kb MATCH ? AND (? IS NULL OR product_id = ?)
       ORDER BY bm25(kb) LIMIT ${MAX_HITS}`,
  );

  return {
    search(query, productId) {
      const terms = queryTerms(query);
      if (terms.length === 0) return [];
      const match = terms.map((term) => `"${term}"`).join(" ");
      const filter = productId ?? null;
      const rows = ranked.all(match, filter, filter) as {
        productId: number | null;
        productName: string;
        section: string;
        file: string;
        raw: string;
      }[];
      return rows.map((row) => ({
        productId: row.productId,
        productName: row.productName,
        section: row.section,
        snippet: snippetFor(row.raw, foldText(row.raw), terms),
        file: row.file,
      }));
    },
  };
}
