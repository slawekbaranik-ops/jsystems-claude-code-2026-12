import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface CardSection {
  /** Heading text without the `## ` marker. */
  title: string;
  text: string;
}

export interface Card {
  /** File name inside KB_DIR, e.g. `nexon-x15.md`. */
  file: string;
  /** Product name from the card title, e.g. `Nexon X15`. */
  productName: string;
  /** Resolved through the lookup passed to `loadCards`; null when no product matches. */
  productId: number | null;
  sections: CardSection[];
  fullText: string;
}

/** Maps a product name (as written in the card) to `products.id`, or null. */
export type ProductIdLookup = (productName: string) => number | null;

const KNOWN_ISSUES_TITLE = "Znane problemy";

/** Cards are written with CRLF on Windows; parse with LF only. */
const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, "\n");

/** Title line: `# Nexon X15 - karta produktu`. Falls back to the whole H1 when the suffix is missing. */
function productNameFrom(markdown: string, file: string): string {
  const title = /^#\s+(.+)$/m.exec(markdown)?.[1];
  if (!title) throw new Error(`Karta ${file} nie ma nagłówka produktu (# ...)`);
  return title.replace(/\s*-\s*karta produktu\s*$/i, "").trim();
}

export function parseCard(file: string, raw: string, lookup: ProductIdLookup = () => null): Card {
  const markdown = normalizeNewlines(raw);
  const productName = productNameFrom(markdown, file);
  const sections: CardSection[] = [];
  const headings = [...markdown.matchAll(/^##\s+(.+)$/gm)];
  headings.forEach((heading, i) => {
    const start = (heading.index ?? 0) + heading[0].length;
    const end = headings[i + 1]?.index ?? markdown.length;
    sections.push({ title: (heading[1] ?? "").trim(), text: markdown.slice(start, end).trim() });
  });
  return { file, productName, productId: lookup(productName), sections, fullText: markdown };
}

/** Loads every `*.md` card in `kbDir`, sorted by file name. */
export function loadCards(kbDir: string, lookup: ProductIdLookup = () => null): Card[] {
  return readdirSync(kbDir)
    .filter((f) => f.toLowerCase().endsWith(".md"))
    .sort()
    .map((file) => parseCard(file, readFileSync(path.join(kbDir, file), "utf8"), lookup));
}

/** Text of the "Znane problemy" section, or null when the card has none. */
export function getKnownIssuesSection(card: Card): string | null {
  const section = card.sections.find((s) => s.title.startsWith(KNOWN_ISSUES_TITLE));
  return section ? section.text : null;
}
