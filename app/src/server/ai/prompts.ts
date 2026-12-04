import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

export type PromptName = "image-complaint" | "image-return" | "decision-return" | "decision-complaint" | "chat" | "analytics";
export type LoadedPrompt = { text: string; version: string };

const VERSION_RE = /^<!--\s*version:\s*([^\s>]+)\s*-->\s*\n?/;
const cache = new Map<PromptName, LoadedPrompt>();

/** Loads `src/prompts/<name>.md` (relative to `process.cwd()`); version comes from the first-line comment. */
export function loadPrompt(name: PromptName): LoadedPrompt {
  const hit = cache.get(name);
  if (hit) return hit;
  const raw = readFileSync(path.join(process.cwd(), "src", "prompts", `${name}.md`), "utf8").replace(/\r\n?/g, "\n");
  const m = VERSION_RE.exec(raw);
  if (!m) throw new Error(`Prompt ${name}: brak nagłówka <!-- version: ... -->`);
  const loaded: LoadedPrompt = { version: m[1] as string, text: raw.slice(m[0].length).trim() };
  cache.set(name, loaded);
  return loaded;
}
