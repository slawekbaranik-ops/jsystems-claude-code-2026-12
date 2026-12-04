// No-fakes guard (ADR 005 §3.1 stage 1; ADR 006 B-01): real endpoints only.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT = /\.(ts|tsx|mts|js|mjs)$/;
const FORBIDDEN_TARGET = /server\/ai|server\/jev|@openrouter\//;

/** @type {{ rule: string, test: (line: string) => boolean }[]} */
const RULES = [
  {
    rule: "vi.mock/doMock of server/ai, server/jev or @openrouter/*",
    test: (l) => {
      const m = /vi\s*\.\s*(?:mock|doMock)\s*\(\s*(['"`])([^'"`]*)\1/.exec(l);
      return !!m && FORBIDDEN_TARGET.test(m[2] ?? "");
    },
  },
  { rule: "msw import", test: (l) => /(?:from\s+|import\s*\(?\s*|require\s*\(\s*)['"]msw(?:\/[^'"]*)?['"]/.test(l) },
  { rule: "nock import", test: (l) => /(?:from\s+|import\s*\(?\s*|require\s*\(\s*)['"]nock['"]/.test(l) },
  { rule: "MockLanguageModel", test: (l) => /MockLanguageModel/.test(l) },
  { rule: "simulateReadableStream", test: (l) => /simulateReadableStream/.test(l) },
  { rule: "fetch override", test: (l) => /\b(?:globalThis|global)\s*\.\s*fetch\s*=(?!=)/.test(l) },
  { rule: "fetch override", test: (l) => /vi\s*\.\s*stubGlobal\s*\(\s*['"]fetch['"]/.test(l) },
  { rule: "fetch override", test: (l) => /vi\s*\.\s*spyOn\s*\(\s*(?:globalThis|global)\s*,\s*['"]fetch['"]/.test(l) },
];

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (EXT.test(name)) yield full;
  }
}

/**
 * @param {string[]} rootDirs
 * @returns {{ file: string, line: number, rule: string, text: string }[]}
 */
export function scan(rootDirs) {
  const hits = [];
  for (const root of rootDirs) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((text, i) => {
        for (const { rule, test } of RULES) {
          if (test(text)) hits.push({ file, line: i + 1, rule, text: text.trim() });
        }
      });
    }
  }
  return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hits = scan(["tests", "eval"]);
  if (hits.length > 0) {
    console.error("No-fakes guard failed (real endpoints only, ADR 005 / ADR 006 B-01):");
    for (const h of hits) console.error(`  ${h.file}:${h.line}  ${h.rule}  -> ${h.text}`);
    process.exit(1);
  }
  console.log("No-fakes guard: no forbidden mocks found in tests/ and eval/.");
}
