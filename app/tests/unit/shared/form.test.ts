import { describe, expect, it } from "vitest";
import {
  CASE_LIMITS,
  ORDER_NOT_FOUND_MESSAGE,
  PICK_ORDER_ITEM_MESSAGE,
  decisionRequestSchema,
  makeCaseFormSchema,
  overrideSchema,
  validatePhoto,
} from "@/shared/form";

const BD = "2026-07-01";
const schema = makeCaseFormSchema(BD);

const valid = {
  caseType: "return",
  orderNumber: "1001",
  equipmentCategory: "laptop",
  modelText: "Nexon X15",
  purchaseDate: "2026-06-20",
  reasonCategory: "changed mind",
  description: "",
};

function errorsOf(input: unknown) {
  const r = schema.safeParse(input);
  if (r.success) return [];
  return r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

describe("makeCaseFormSchema", () => {
  it("accepts a valid return with empty description", () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  it("complaint requires a description (AC-04)", () => {
    const errs = errorsOf({ ...valid, caseType: "complaint", description: "" });
    expect(errs).toContainEqual({ path: "description", message: "Opis jest wymagany dla reklamacji" });
  });

  it("complaint with whitespace-only description fails (AC-04)", () => {
    const errs = errorsOf({ ...valid, caseType: "complaint", description: "   \n\t " });
    expect(errs).toContainEqual({ path: "description", message: "Opis jest wymagany dla reklamacji" });
  });

  it("complaint with a description passes", () => {
    expect(schema.safeParse({ ...valid, caseType: "complaint", description: "Ekran pęknięty" }).success).toBe(true);
  });

  it("description longer than 2000 fails", () => {
    const errs = errorsOf({ ...valid, description: "a".repeat(2001) });
    expect(errs).toContainEqual({ path: "description", message: "Opis może mieć maksymalnie 2000 znaków" });
    expect(schema.safeParse({ ...valid, description: "a".repeat(2000) }).success).toBe(true);
  });

  it("purchase date equal to business date is accepted (AC-05)", () => {
    expect(schema.safeParse({ ...valid, purchaseDate: BD }).success).toBe(true);
  });

  it("purchase date one day after business date fails with the AC-05 message", () => {
    const errs = errorsOf({ ...valid, purchaseDate: "2026-07-02" });
    expect(errs).toContainEqual({
      path: "purchaseDate",
      message: "Data zakupu nie może być późniejsza niż data bieżąca",
    });
  });

  it("missing or invalid purchase date -> Podaj datę zakupu", () => {
    for (const purchaseDate of [undefined, "", "2026-02-30"]) {
      const errs = errorsOf({ ...valid, purchaseDate });
      expect(errs).toContainEqual({ path: "purchaseDate", message: "Podaj datę zakupu" });
    }
  });

  it("order number: digits only, empty string becomes undefined", () => {
    expect(errorsOf({ ...valid, orderNumber: "12a" })).toContainEqual({
      path: "orderNumber",
      message: "Numer zamówienia może zawierać tylko cyfry",
    });
    const empty = schema.safeParse({ ...valid, orderNumber: "" });
    expect(empty.success).toBe(true);
    if (empty.success) expect(empty.data.orderNumber).toBeUndefined();
    expect(schema.safeParse({ ...valid, orderNumber: undefined }).success).toBe(true);
    const ok = schema.safeParse({ ...valid, orderNumber: "5020" });
    expect(ok.success && ok.data.orderNumber).toBe("5020");
  });

  it("required enums report Polish messages", () => {
    const errs = errorsOf({});
    expect(errs).toContainEqual({ path: "caseType", message: "Wybierz typ sprawy" });
    expect(errs).toContainEqual({ path: "equipmentCategory", message: "Wybierz kategorię sprzętu" });
    expect(errs).toContainEqual({ path: "reasonCategory", message: "Wybierz kategorię przyczyny" });
    expect(errs).toContainEqual({ path: "modelText", message: "Podaj nazwę lub model" });
    expect(errs).toContainEqual({ path: "purchaseDate", message: "Podaj datę zakupu" });
  });

  it("an invalid enum value is rejected with the same message", () => {
    expect(errorsOf({ ...valid, equipmentCategory: "toaster" })).toContainEqual({
      path: "equipmentCategory",
      message: "Wybierz kategorię sprzętu",
    });
  });

  it("modelText is trimmed and limited to 200", () => {
    const r = schema.safeParse({ ...valid, modelText: "  Nexon X15  " });
    expect(r.success && r.data.modelText).toBe("Nexon X15");
    expect(errorsOf({ ...valid, modelText: "   " })).toContainEqual({
      path: "modelText",
      message: "Podaj nazwę lub model",
    });
    expect(schema.safeParse({ ...valid, modelText: "a".repeat(201) }).success).toBe(false);
  });

  it("orderItemProductId must be a positive integer when given", () => {
    expect(schema.safeParse({ ...valid, orderItemProductId: 7 }).success).toBe(true);
    expect(schema.safeParse({ ...valid, orderItemProductId: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...valid, orderItemProductId: 1.5 }).success).toBe(false);
  });

  it("reports the complaint description error together with other field errors", () => {
    const errs = errorsOf({ ...valid, caseType: "complaint", description: "", modelText: "" });
    expect(errs.map((e) => e.path).sort()).toEqual(["description", "modelText"]);
  });
});

describe("validatePhoto", () => {
  const good = { name: "a.jpg", size: 1000, type: "image/jpeg" };
  it("null -> Dodaj zdjęcie urządzenia (AC-06)", () => {
    expect(validatePhoto(null)).toEqual({ ok: false, message: "Dodaj zdjęcie urządzenia" });
  });
  it("accepts jpg/png/webp", () => {
    expect(validatePhoto(good)).toEqual({ ok: true });
    expect(validatePhoto({ name: "a.png", size: 1, type: "image/png" })).toEqual({ ok: true });
    expect(validatePhoto({ name: "a.webp", size: 1, type: "image/webp" })).toEqual({ ok: true });
  });
  it("accepts by extension when the mime type is empty", () => {
    expect(validatePhoto({ name: "IMG.JPEG", size: 1, type: "" })).toEqual({ ok: true });
  });
  it("rejects other formats", () => {
    expect(validatePhoto({ name: "a.gif", size: 1, type: "image/gif" })).toEqual({
      ok: false,
      message: "Dozwolone formaty: JPG, PNG, WebP",
    });
    expect(validatePhoto({ name: "a.pdf", size: 1, type: "application/pdf" }).ok).toBe(false);
  });
  it("rejects files over 10 MB, accepts exactly 10 MB (AC-07)", () => {
    expect(validatePhoto({ ...good, size: CASE_LIMITS.photoMaxBytes + 1 })).toEqual({
      ok: false,
      message: "Plik przekracza limit 10 MB",
    });
    expect(validatePhoto({ ...good, size: CASE_LIMITS.photoMaxBytes })).toEqual({ ok: true });
  });
  it("checks format before size", () => {
    expect(validatePhoto({ name: "a.gif", size: CASE_LIMITS.photoMaxBytes + 1, type: "image/gif" })).toEqual({
      ok: false,
      message: "Dozwolone formaty: JPG, PNG, WebP",
    });
  });
});

describe("constants and decision request", () => {
  it("exposes limits and messages", () => {
    expect(CASE_LIMITS).toEqual({
      descriptionMax: 2000,
      photoMaxBytes: 10 * 1024 * 1024,
      photoMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      photoExtensions: [".jpg", ".jpeg", ".png", ".webp"],
      overrideReasonMin: 10,
    });
    expect(ORDER_NOT_FOUND_MESSAGE).toBe("Nie znaleziono zamówienia o tym numerze");
    expect(PICK_ORDER_ITEM_MESSAGE).toBe("Wybierz produkt z zamówienia");
  });

  it("override reason: 9 chars fails, 10 passes (AC-45)", () => {
    const base = { action: "override", decision: "reject" };
    const r9 = overrideSchema.safeParse({ ...base, reason: "123456789" });
    expect(r9.success).toBe(false);
    if (!r9.success) expect(r9.error.issues[0]?.message).toBe("Podaj powód zmiany decyzji");
    expect(overrideSchema.safeParse({ ...base, reason: "1234567890" }).success).toBe(true);
    expect(overrideSchema.safeParse({ ...base, reason: "   123456   " }).success).toBe(false);
  });

  it("decisionRequestSchema discriminates on action", () => {
    expect(decisionRequestSchema.safeParse({ action: "confirm", proposalId: "p1" }).success).toBe(true);
    expect(decisionRequestSchema.safeParse({ action: "confirm" }).success).toBe(false);
    expect(
      decisionRequestSchema.safeParse({ action: "override", decision: "accept", reason: "dłuższy powód" }).success,
    ).toBe(true);
    expect(
      decisionRequestSchema.safeParse({ action: "override", decision: "maybe", reason: "dłuższy powód" }).success,
    ).toBe(false);
    expect(decisionRequestSchema.safeParse({ action: "nope" }).success).toBe(false);
  });
});
