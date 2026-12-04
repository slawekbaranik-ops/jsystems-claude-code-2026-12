import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { GET as getMeta } from "@/app/api/meta/route";
import { GET as getOrder } from "@/app/api/orders/[orderId]/route";
import { GET as getPhoto } from "@/app/api/cases/[id]/photo/route";
import { POST } from "@/app/api/cases/route";
import { register } from "@/instrumentation";
import { closeAll } from "@/server/db/connections";
import { createCase } from "@/server/case-service";
import { makeTempDir, removeDir, seedOrThrow } from "../unit/db/helpers";

// Real LLM and real Jev (ADR 006 B-01). DATA_DIR is set before the first getConfig() call.
const DATA_DIR = makeTempDir("hsdc-t14-");
process.env.DATA_DIR = DATA_DIR;
const TEMPLATE = path.resolve(process.cwd(), "test-results/data-template/lab.db");
if (existsSync(TEMPLATE)) copyFileSync(TEMPLATE, path.join(DATA_DIR, "lab.db"));
else seedOrThrow(DATA_DIR);

const IMAGES = path.resolve(process.cwd(), "..", "assets", "example-images");
const photo = (name: string) => readFileSync(path.join(IMAGES, name));
const BUSINESS_DATE = "2026-07-01";
const DESCRIPTION = "Laptop wyłącza się nagle przy 25% baterii, bateria trzyma coraz krócej.";

const nexonForm = (extra: Record<string, unknown> = {}) => ({
  caseType: "complaint",
  orderNumber: "3223",
  equipmentCategory: "laptop",
  modelText: "Nexon X15",
  purchaseDate: "2025-10-18",
  reasonCategory: "battery issue",
  description: DESCRIPTION,
  ...extra,
});

function appDb(): DatabaseSync {
  return new DatabaseSync(path.join(DATA_DIR, "app.db"), { readOnly: true });
}

function count(table: string, caseId: string): number {
  const db = appDb();
  try {
    return (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE case_id = ?`).get(caseId) as { n: number }).n;
  } finally {
    db.close();
  }
}

function caseRow(caseId: string): Record<string, unknown> {
  const db = appDb();
  try {
    return db.prepare("SELECT * FROM cases WHERE id = ?").get(caseId) as Record<string, unknown>;
  } finally {
    db.close();
  }
}

function totalCases(): number {
  const db = appDb();
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM cases").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

function uploadFiles(): string[] {
  const dir = path.join(DATA_DIR, "uploads");
  return existsSync(dir) ? readdirSync(dir) : [];
}

function postRequest(form: unknown, file: Buffer | null, name = "photo.jpg"): Request {
  const fd = new FormData();
  fd.set("form", JSON.stringify(form));
  if (file) fd.set("photo", new File([new Uint8Array(file)], name, { type: "image/jpeg" }));
  return new Request("http://localhost/api/cases", { method: "POST", body: fd });
}

function sseChunks(body: string): Record<string, unknown>[] {
  return body
    .split("\n")
    .filter((l) => l.startsWith("data: ") && !l.includes("[DONE]"))
    .map((l) => JSON.parse(l.slice(6)) as Record<string, unknown>);
}

function logLine(label: string, caseId: string): void {
  const db = appDb();
  try {
    const p = db.prepare("SELECT decision, route, reason_codes_json FROM proposals WHERE case_id = ?").get(caseId) as Record<string, unknown>;
    const j = db.prepare("SELECT jev_status FROM cases WHERE id = ?").get(caseId) as Record<string, unknown>;
    console.log(`[T14] ${label}: route=${String(p.route)} decision=${String(p.decision)} reasons=${String(p.reason_codes_json)} jev=${String(j.jev_status)}`);
  } finally {
    db.close();
  }
}

afterAll(() => {
  closeAll();
  removeDir(DATA_DIR);
});

describe("startup check (instrumentation)", () => {
  it("register() passes for a seeded data dir and valid known-issues config", async () => {
    const prev = process.env.NEXT_RUNTIME;
    process.env.NEXT_RUNTIME = "nodejs";
    try {
      await expect(register()).resolves.toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.NEXT_RUNTIME;
      else process.env.NEXT_RUNTIME = prev;
    }
  });
});

describe("createCase pipeline (real LLM + real Jev)", () => {
  it("TAC-06: complaint for order 3223 is saved with 6 rules, 4 judgments (or unavailable) and 1 proposal", async () => {
    const statuses: string[] = [];
    const res = await createCase({
      form: nexonForm(),
      photo: photo("phone-2.jpeg"),
      businessDate: BUSINESS_DATE,
      dataDir: DATA_DIR,
      onStatus: (s) => statuses.push(`${s.step}:${s.state}`),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(statuses).toEqual([
      "image:running",
      "image:done",
      "rules:running",
      "rules:done",
      "jev:running",
      "jev:done",
      "saving:running",
      "saving:done",
    ]);
    const row = caseRow(res.caseId);
    expect(row.status).toBe("open");
    expect(row.order_id).toBe(3223);
    expect(row.product_id).toBe(1);
    expect(count("rule_results", res.caseId)).toBe(6);
    expect(count("proposals", res.caseId)).toBe(1);
    if (row.jev_status === "ok") expect(count("jev_judgments", res.caseId)).toBe(4);
    else expect(row.jev_status).toBe("unavailable");

    const db = appDb();
    try {
      const rules = db.prepare("SELECT rule_code, status FROM rule_results WHERE case_id = ?").all(res.caseId) as { rule_code: string; status: string }[];
      expect(rules.find((r) => r.rule_code === "R5")?.status).toBe("pass");
      expect(rules.find((r) => r.rule_code === "R6")?.status).toBe("pass");
    } finally {
      db.close();
    }
    expect(uploadFiles()).toContain(`${res.caseId}.jpg`);
    logLine("TAC-06 order 3223", res.caseId);
  });

  it("POST route end to end: streams data-status for 4 steps and one non-transient data-case, then serves the photo", async () => {
    const res = await POST(postRequest(nexonForm(), photo("phone-2.jpeg")));
    expect(res.status).toBe(200);
    const chunks = sseChunks(await res.text());
    const statusChunks = chunks.filter((c) => c.type === "data-status");
    const steps = new Set(statusChunks.map((c) => (c.data as { step: string }).step));
    expect([...steps].sort()).toEqual(["image", "jev", "rules", "saving"]);
    for (const c of statusChunks) expect(c.transient).toBe(true);
    expect(chunks.some((c) => c.type === "text-delta" || c.type === "text-start")).toBe(false);
    const caseChunks = chunks.filter((c) => c.type === "data-case");
    expect(caseChunks).toHaveLength(1);
    expect(caseChunks[0]!.transient).toBeUndefined();
    const data = caseChunks[0]!.data as { caseId: string; status: string };
    expect(data.status).toBe("open");
    expect(count("rule_results", data.caseId)).toBe(6);
    logLine("route order 3223", data.caseId);

    const img = await getPhoto(new Request("http://localhost/x"), { params: Promise.resolve({ id: data.caseId }) });
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect((await img.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const missing = await getPhoto(new Request("http://localhost/x"), {
      params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }),
    });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("case_not_found");
    const traversal = await getPhoto(new Request("http://localhost/x"), { params: Promise.resolve({ id: "..%2F..%2Fapp" }) });
    expect(traversal.status).toBe(404);
  });

  it("without an order number: warning is stored, R1 and R2 are not_verified", async () => {
    const res = await createCase({
      form: nexonForm({ orderNumber: "" }),
      photo: photo("phone-2.jpeg"),
      businessDate: BUSINESS_DATE,
      dataDir: DATA_DIR,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const row = caseRow(res.caseId);
    expect(row.order_id).toBeNull();
    expect(row.product_id).toBeNull();
    expect(JSON.parse(String(row.warnings_json))).toContain(
      "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień",
    );
    const db = appDb();
    try {
      const rules = db.prepare("SELECT rule_code, status FROM rule_results WHERE case_id = ?").all(res.caseId) as { rule_code: string; status: string }[];
      expect(rules).toHaveLength(6);
      expect(rules.find((r) => r.rule_code === "R1")?.status).toBe("not_verified");
      expect(rules.find((r) => r.rule_code === "R2")?.status).toBe("not_verified");
    } finally {
      db.close();
    }
    logLine("no order", res.caseId);
  });

  it("form purchase date differing from the order becomes a stored mismatch and Polish warning (AC-19)", async () => {
    const res = await createCase({
      form: nexonForm({ purchaseDate: "2025-10-20" }),
      photo: photo("phone-2.jpeg"),
      businessDate: BUSINESS_DATE,
      dataDir: DATA_DIR,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const row = caseRow(res.caseId);
    expect(row.purchase_date).toBe("2025-10-18");
    const mismatches = JSON.parse(String(row.mismatches_json)) as { field: string }[];
    expect(mismatches.map((m) => m.field)).toEqual(["purchaseDate"]);
    const warnings = JSON.parse(String(row.warnings_json)) as string[];
    expect(warnings.some((w) => w.startsWith("Data zakupu w formularzu (2025-10-20) różni się od zamówienia (2025-10-18)"))).toBe(true);
  });
});

describe("pre-model rejections (no model call, no case saved)", () => {
  it("TAC-07: 10.5 MB upload returns 413 file_too_large and makes no OpenRouter call", async () => {
    const logDir = makeTempDir("hsdc-t14-calls-");
    const prevDir = process.env.REAL_CALL_LOG_DIR;
    const prevStage = process.env.TEST_STAGE;
    process.env.REAL_CALL_LOG_DIR = logDir;
    process.env.TEST_STAGE = "t14-413";
    try {
      const one = photo("laptop-1.png");
      const parts: Buffer[] = [];
      let total = 0;
      while (total < 10.5 * 1024 * 1024) {
        parts.push(one);
        total += one.length;
      }
      const big = Buffer.concat(parts);
      const before = totalCases();
      const res = await POST(postRequest(nexonForm(), big, "big.png"));
      expect(res.status).toBe(413);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("file_too_large");
      expect(body.error.message).toBe("Plik przekracza limit 10 MB");
      expect(existsSync(path.join(logDir, "t14-413.jsonl"))).toBe(false);
      expect(totalCases()).toBe(before);
    } finally {
      if (prevDir === undefined) delete process.env.REAL_CALL_LOG_DIR;
      else process.env.REAL_CALL_LOG_DIR = prevDir;
      if (prevStage === undefined) delete process.env.TEST_STAGE;
      else process.env.TEST_STAGE = prevStage;
      removeDir(logDir);
    }
  });

  it("multi-item order 4882 without a picked product returns 422 order_mismatch_blocking", async () => {
    const res = await POST(
      postRequest(
        nexonForm({ orderNumber: "4882", equipmentCategory: "monitor", modelText: "Aurix View 27Q", purchaseDate: "2026-06-30" }),
        photo("phone-2.jpeg"),
      ),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("order_mismatch_blocking");
    expect(body.error.message).toBe("Wybierz produkt z zamówienia");
  });

  it("finding 6: an order dated after the business date returns 400 validation_error and makes no model call", async () => {
    const logDir = makeTempDir("hsdc-t21-calls-");
    const prevDir = process.env.REAL_CALL_LOG_DIR;
    const prevStage = process.env.TEST_STAGE;
    process.env.REAL_CALL_LOG_DIR = logDir;
    process.env.TEST_STAGE = "t21-order-after-business-date";
    try {
      const before = totalCases();
      const res = await createCase({
        form: nexonForm({ orderNumber: "4998", purchaseDate: "2026-05-30" }),
        photo: photo("phone-2.jpeg"),
        businessDate: "2026-06-01",
        dataDir: DATA_DIR,
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.httpStatus).toBe(400);
      expect(res.error.code).toBe("validation_error");
      expect(res.error.fields?.orderNumber).toBe("Data zamówienia jest późniejsza niż data robocza");
      expect(existsSync(path.join(logDir, "t21-order-after-business-date.jsonl"))).toBe(false);
      expect(totalCases()).toBe(before);
    } finally {
      if (prevDir === undefined) delete process.env.REAL_CALL_LOG_DIR;
      else process.env.REAL_CALL_LOG_DIR = prevDir;
      if (prevStage === undefined) delete process.env.TEST_STAGE;
      else process.env.TEST_STAGE = prevStage;
      removeDir(logDir);
    }
  });

  it("unknown order 999999 returns 400 validation_error with fields.orderNumber", async () => {
    const res = await POST(postRequest(nexonForm({ orderNumber: "999999" }), photo("phone-2.jpeg")));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; fields?: Record<string, string> } };
    expect(body.error.code).toBe("validation_error");
    expect(body.error.fields?.orderNumber).toBe("Nie znaleziono zamówienia o tym numerze");
  });

  it("missing photo and invalid fields return 400 validation_error with a fields map", async () => {
    const noPhoto = await POST(postRequest(nexonForm(), null));
    expect(noPhoto.status).toBe(400);
    const b1 = (await noPhoto.json()) as { error: { fields?: Record<string, string> } };
    expect(b1.error.fields?.photo).toBe("Dodaj zdjęcie urządzenia");

    const bad = await POST(postRequest(nexonForm({ description: "", purchaseDate: "2999-01-01" }), photo("phone-2.jpeg")));
    expect(bad.status).toBe(400);
    const b2 = (await bad.json()) as { error: { code: string; fields?: Record<string, string> } };
    expect(b2.error.code).toBe("validation_error");
    expect(Object.keys(b2.error.fields ?? {}).sort()).toEqual(["description", "purchaseDate"]);
  });

  it("a non-image upload returns 415 unsupported_image", async () => {
    const res = await POST(postRequest(nexonForm(), Buffer.from("To nie jest obraz, tylko tekst.".repeat(10)), "x.jpg"));
    expect(res.status).toBe(415);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unsupported_image");
  });
});

describe("real image-analysis failure", () => {
  it("unknown model id returns 502 image_analysis_failed, saves no case and leaves no upload", async () => {
    const casesBefore = totalCases();
    const filesBefore = uploadFiles().sort();
    const res = await createCase({
      form: nexonForm(),
      photo: photo("phone-2.jpeg"),
      businessDate: BUSINESS_DATE,
      dataDir: DATA_DIR,
      overrides: { llmModel: "openai/does-not-exist" },
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.httpStatus).toBe(502);
    expect(res.error.code).toBe("image_analysis_failed");
    expect(res.error.message).toBe("Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.");
    expect(totalCases()).toBe(casesBefore);
    expect(uploadFiles().sort()).toEqual(filesBefore);
  });
});

describe("GET /api/orders and /api/meta", () => {
  const ctx = (orderId: string) => ({ params: Promise.resolve({ orderId }) });
  const req = new Request("http://localhost/api/orders/x");

  it("GET /api/orders/4903 answers 200 with items in under 2000 ms", async () => {
    const started = Date.now();
    const res = await getOrder(req, ctx("4903"));
    const elapsed = Date.now() - started;
    expect(res.status).toBe(200);
    const body = (await res.json()) as { orderId: number; items: unknown[] };
    expect(body.orderId).toBe(4903);
    expect(body.items.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
    console.log(`[T14] GET /api/orders/4903: ${elapsed} ms`);
  });

  it("GET /api/orders/12a returns 400 invalid_order_number", async () => {
    const res = await getOrder(req, ctx("12a"));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_order_number");
  });

  it("GET /api/orders/999999 returns 404 order_not_found", async () => {
    const res = await getOrder(req, ctx("999999"));
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("order_not_found");
  });

  it("GET /api/meta returns 7 categories, 9 reasons and the business date", async () => {
    const res = getMeta();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { equipmentCategories: unknown[]; reasonCategories: unknown[]; businessDate: string };
    expect(body.equipmentCategories).toHaveLength(7);
    expect(body.reasonCategories).toHaveLength(9);
    expect(body.businessDate).toBe(process.env.BUSINESS_DATE || BUSINESS_DATE);
  });
});
