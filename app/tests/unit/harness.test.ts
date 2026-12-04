import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scan } from "../../scripts/no-fakes-guard.mjs";

// Fixtures are assembled from fragments so this file itself never contains a forbidden
// pattern on a single line (the guard scans tests/ too).
const VI = ["v", "i"].join("");
const MOCK_LM = ["Mock", "LanguageModel"].join("");
const SIM_STREAM = ["simulate", "ReadableStream"].join("");
const MSW = ["m", "sw"].join("");
const NOCK = ["n", "ock"].join("");
const FETCH_EQ = ["fe", "tch ="].join("");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "guard-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function plant(name: string, content: string) {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("no-fakes guard scan()", () => {
  it("flags a mock of the Jev client", () => {
    plant("a.test.ts", `import { ${VI} } from 'vitest';\n${VI}.mock('@/server/jev/client');\n`);
    const hits = scan([dir]);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.line).toBe(2);
  });

  it("flags mocks of server/ai and @openrouter/", () => {
    plant("b.test.ts", `${VI}.mock('@/server/ai/provider');\n${VI}.doMock("@openrouter/ai-sdk-provider");\n`);
    expect(scan([dir])).toHaveLength(2);
  });

  it("returns no hits for a clean file", () => {
    plant("clean.test.ts", `${VI}.mock('@/server/domain/x');\nit('x', () => {});\n`);
    expect(scan([dir])).toHaveLength(0);
  });

  it("flags http-mocking library imports", () => {
    plant("c.test.ts", `import { http } from '${MSW}';\nconst n = require('${NOCK}');\n`);
    plant("d.mts", `import n from '${NOCK}';\n`);
    expect(scan([dir])).toHaveLength(3);
  });

  it("flags fake model helpers", () => {
    plant("e.test.ts", `new ${MOCK_LM}V3();\n${SIM_STREAM}({});\n`);
    expect(scan([dir])).toHaveLength(2);
  });

  it("flags fetch overrides", () => {
    plant(
      "f.test.ts",
      [
        `globalThis.${FETCH_EQ} async () => new Response();`,
        `global.${FETCH_EQ} x;`,
        `${VI}.stubGlobal('fetch', f);`,
        `${VI}.spyOn(globalThis, 'fetch');`,
      ].join("\n"),
    );
    expect(scan([dir])).toHaveLength(4);
  });

  it("ignores non-source extensions and missing dirs", () => {
    plant("note.md", `${VI}.mock('@/server/jev/client')`);
    expect(scan([dir, path.join(dir, "nope")])).toHaveLength(0);
  });
});
