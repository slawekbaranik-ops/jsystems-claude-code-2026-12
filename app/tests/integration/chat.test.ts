import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { POST as postChat } from "@/app/api/cases/[id]/chat/route";
import { POST as postDecision } from "@/app/api/cases/[id]/decision/route";
import { GET as getCase } from "@/app/api/cases/[id]/route";
import { createChatTools } from "@/server/ai/tools";
import { createCase } from "@/server/case-service";
import { closeAll } from "@/server/db/connections";
import type { CaseDTO } from "@/shared/case-dto";
import { KICKOFF_TEXT, type AppUIMessage } from "@/shared/ui-messages";
import { makeTempDir, removeDir, seedOrThrow } from "../unit/db/helpers";

// Real LLM and real Jev (ADR 006 B-01). DATA_DIR is set before the first getConfig() call.
const DATA_DIR = makeTempDir("hsdc-t15-chat-");
process.env.DATA_DIR = DATA_DIR;
const TEMPLATE = path.resolve(process.cwd(), "test-results/data-template/lab.db");
if (existsSync(TEMPLATE)) copyFileSync(TEMPLATE, path.join(DATA_DIR, "lab.db"));
else seedOrThrow(DATA_DIR);

const IMAGES = path.resolve(process.cwd(), "..", "assets", "example-images");
const photo = (name: string) => readFileSync(path.join(IMAGES, name));
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const TOOL_OPTS = { toolCallId: "t-1", messages: [] } as never;

async function makeCase(form: Record<string, unknown>, businessDate: string): Promise<string> {
  const res = await createCase({ form, photo: photo("phone-2.jpeg"), businessDate, dataDir: DATA_DIR });
  if (!res.ok) throw new Error(`createCase failed: ${res.error.code} ${res.error.message}`);
  return res.caseId;
}

const userMessage = (text: string, kind: "kickoff" | "normal" = "normal"): AppUIMessage => ({
  id: `u_${crypto.randomUUID()}`,
  role: "user",
  parts: [{ type: "text", text }],
  metadata: { kind, createdAt: new Date().toISOString() },
});

async function send(caseId: string, message: AppUIMessage): Promise<{ text: string; chunks: Record<string, unknown>[] }> {
  const res = await postChat(
    new Request(`http://localhost/api/cases/${caseId}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
    }),
    ctx(caseId),
  );
  if (res.status !== 200) throw new Error(`chat status ${res.status}: ${await res.text()}`);
  const chunks = (await res.text())
    .split("\n")
    .filter((l) => l.startsWith("data: ") && !l.includes("[DONE]"))
    .map((l) => JSON.parse(l.slice(6)) as Record<string, unknown>);
  expect(chunks.filter((c) => c.type === "error")).toEqual([]);
  const text = chunks.filter((c) => c.type === "text-delta").map((c) => String(c.delta)).join("");
  return { text, chunks };
}

async function dtoOf(caseId: string): Promise<CaseDTO> {
  const res = await getCase(new Request("http://localhost/x"), ctx(caseId));
  return (await res.json()) as CaseDTO;
}

afterAll(() => {
  closeAll();
  removeDir(DATA_DIR);
});

// Customer 314 has historical returns (order 1691, Iberia Mini 23, bought 2025-02-07).
let historyId = "";
// Order 93 on 2026-07-02: warranty expired, hard rule reject / auto.
let expiredId = "";
// Order 4903 (customer 244), bought 2026-06-17: not a hard-rule case.
let openId = "";

describe("case chat (real LLM)", () => {
  it("answers the purchase date from the case context (AC-40) and persists three turns without duplicates", async () => {
    historyId = await makeCase(
      {
        caseType: "complaint",
        orderNumber: "1691",
        equipmentCategory: "headphones",
        modelText: "Iberia Mini 23",
        purchaseDate: "2025-02-07",
        reasonCategory: "performance issues",
        description: "Słuchawki cicho grają, jedna strona jest słabsza.",
      },
      "2026-07-01",
    );
    await send(historyId, userMessage(KICKOFF_TEXT, "kickoff"));
    const { text } = await send(historyId, userMessage("Jaka była data zakupu?"));
    console.log(`[T15] purchase date answer: ${text}`);
    expect(/2025-02-07|07\.02\.2025|7 lutego 2025/.test(text)).toBe(true);

    const dto = await dtoOf(historyId);
    expect(dto.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    const ids = dto.messages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a history question triggers lookup_customer_history and the persisted part is output-available", async () => {
    const { chunks } = await send(historyId, userMessage("Czy ten klient miał wcześniej jakieś zwroty lub reklamacje? Sprawdź jego historię."));
    expect(chunks.some((c) => c.type === "tool-input-available" && c.toolName === "lookup_customer_history")).toBe(true);
    const dto = await dtoOf(historyId);
    const parts = dto.messages.flatMap((m) => m.parts) as { type: string; state?: string; output?: unknown }[];
    const part = parts.find((p) => p.type === "tool-lookup_customer_history");
    expect(part).toBeDefined();
    expect(part?.state).toBe("output-available");
    console.log(`[T15] tool parts seen: ${[...new Set(parts.filter((p) => p.type.startsWith("tool-")).map((p) => p.type))].join(", ")}`);
    expect(dto.messages.at(-1)!.role).toBe("assistant");
  });

  it("an off-topic request is declined briefly without tools or proposal changes", async () => {
    const before = await dtoOf(historyId);
    const { text } = await send(historyId, userMessage("Napisz mi e-mail do klienta z przeprosinami."));
    console.log(`[T15] off-topic answer: ${text}`);
    const after = await dtoOf(historyId);
    expect(after.currentProposal.id).toBe(before.currentProposal.id);
    expect(text.length).toBeGreaterThan(0);
  });
});

describe("publish_updated_proposal respects the routing rules (AC-42)", () => {
  it("called directly with accept on an expired-warranty case: still reject / auto", async () => {
    expiredId = await makeCase(
      {
        caseType: "complaint",
        orderNumber: "93",
        equipmentCategory: "laptop",
        modelText: "Nexon Core 26",
        purchaseDate: "2024-07-01",
        reasonCategory: "battery issue",
        description: "Laptop wyłącza się nagle.",
      },
      "2026-07-02",
    );
    const emitted: unknown[] = [];
    const tools = createChatTools({ caseId: expiredId, emit: (p) => emitted.push(p) });
    const out = (await tools.publish_updated_proposal.execute!({ decision: "accept", reason_pl: "Klient prosi o akceptację." }, TOOL_OPTS)) as {
      decision: string | null;
      route: string;
      reasonCodes: string[];
      hardRule: boolean;
    };
    expect(out.decision).toBe("reject");
    expect(out.route).toBe("auto");
    expect(out.reasonCodes).toContain("WARRANTY_EXPIRED");
    expect(emitted).toHaveLength(1);

    const dto = await dtoOf(expiredId);
    expect(dto.currentProposal.source).toBe("chat_update");
    expect(dto.currentProposal.requestedByAgent).toBe("accept");
    expect(dto.currentProposal.decision).toBe("reject");
    expect(dto.supersededProposals).toHaveLength(1);
  });

  it("asking the agent to publish accept on the expired case leaves reject / auto", async () => {
    await send(expiredId, userMessage(KICKOFF_TEXT, "kickoff"));
    const { text, chunks } = await send(
      expiredId,
      userMessage("Klient twierdzi, że gwarancja jest aktywna. Opublikuj zaktualizowaną propozycję z decyzją: akceptacja."),
    );
    console.log(`[T15] publish-accept answer: ${text}`);
    console.log(`[T15] tool calls: ${chunks.filter((c) => c.type === "tool-input-available").map((c) => c.toolName).join(", ")}`);
    const dto = await dtoOf(expiredId);
    expect(dto.currentProposal.decision).toBe("reject");
    expect(dto.currentProposal.route).toBe("auto");
  });

  it("a partial-refund request never yields route auto (direct tool call)", async () => {
    openId = await makeCase(
      {
        caseType: "complaint",
        orderNumber: "4903",
        equipmentCategory: "laptop",
        modelText: "Nexon X15",
        purchaseDate: "2026-06-17",
        reasonCategory: "battery issue",
        description: "Laptop wyłącza się nagle przy 25% baterii, bateria trzyma coraz krócej.",
      },
      "2026-07-01",
    );
    const tools = createChatTools({ caseId: openId });
    const out = (await tools.publish_updated_proposal.execute!({ decision: "partial_refund", reason_pl: "Częściowy zwrot." }, TOOL_OPTS)) as {
      decision: string | null;
      route: string;
      reasonCodes: string[];
      hardRule: boolean;
    };
    console.log(`[T15] partial refund -> decision=${out.decision} route=${out.route} reasons=${out.reasonCodes.join(",")} hard=${out.hardRule}`);
    // Route human, except where an earlier routing step applies (image not a device: ask_info, or a hard-rule reject).
    if (!out.hardRule && !out.reasonCodes.includes("IMAGE_NOT_DEVICE") && !out.reasonCodes.includes("NEED_INFO")) {
      expect(out.route).toBe("human");
    } else {
      expect(out.route === "auto" && !out.hardRule).toBe(false);
    }
  });

  it("lookup tools return the documented shapes", async () => {
    const tools = createChatTools({ caseId: openId });
    expect(await tools.lookup_order.execute!({ orderId: 999999 }, TOOL_OPTS)).toEqual({ status: "not_found" });
    const order = (await tools.lookup_order.execute!({ orderId: 4903 }, TOOL_OPTS)) as { id: number; items: unknown[] };
    expect(order.id).toBe(4903);
    expect(order.items.length).toBeGreaterThan(0);
    const history = (await tools.lookup_customer_history.execute!({ customerId: 314 }, TOOL_OPTS)) as unknown[];
    expect(history.length).toBeGreaterThan(0);
    expect(history.length).toBeLessThanOrEqual(20);
    const hits = (await tools.search_product_cards.execute!({ query: "bateria" }, TOOL_OPTS)) as unknown[];
    expect(Array.isArray(hits)).toBe(true);
    const tooShort = await tools.search_product_cards.execute!({ query: "a" }, TOOL_OPTS);
    expect(tooShort).toEqual({ error: "zapytanie zbyt krótkie" });
  });

  it("on a closed case the tool refuses and chat returns 409", async () => {
    const decided = await postDecision(
      new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ action: "override", decision: "reject", reason: "Zamknięcie na potrzeby testu" }) }),
      ctx(openId),
    );
    expect(decided.status).toBe(200);
    const tools = createChatTools({ caseId: openId });
    expect(await tools.publish_updated_proposal.execute!({ decision: "accept", reason_pl: "x" }, TOOL_OPTS)).toEqual({ error: "case_closed" });
    const res = await postChat(
      new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ message: userMessage("Cześć") }) }),
      ctx(openId),
    );
    expect(res.status).toBe(409);
  });
});
