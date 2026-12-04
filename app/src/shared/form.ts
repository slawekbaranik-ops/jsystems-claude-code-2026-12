import { z } from "zod";
import {
  CASE_TYPES,
  EQUIPMENT_CATEGORIES,
  REASON_CATEGORIES,
  decisionSchema,
} from "./enums";
import { isIsoDate, makeIsoDateSchema } from "./iso-date";

export const CASE_LIMITS = {
  descriptionMax: 2000,
  photoMaxBytes: 10 * 1024 * 1024,
  photoMimeTypes: ["image/jpeg", "image/png", "image/webp"],
  photoExtensions: [".jpg", ".jpeg", ".png", ".webp"],
  overrideReasonMin: 10,
} as const;

export const ORDER_NOT_FOUND_MESSAGE = "Nie znaleziono zamówienia o tym numerze";
export const PICK_ORDER_ITEM_MESSAGE = "Wybierz produkt z zamówienia";

export const FORM_MESSAGES = {
  caseType: "Wybierz typ sprawy",
  orderNumberDigits: "Numer zamówienia może zawierać tylko cyfry",
  equipmentCategory: "Wybierz kategorię sprzętu",
  modelText: "Podaj nazwę lub model",
  purchaseDate: "Podaj datę zakupu",
  purchaseDateFuture: "Data zakupu nie może być późniejsza niż data bieżąca",
  reasonCategory: "Wybierz kategorię przyczyny",
  descriptionMax: "Opis może mieć maksymalnie 2000 znaków",
  descriptionRequired: "Opis jest wymagany dla reklamacji",
  photoMissing: "Dodaj zdjęcie urządzenia",
  photoFormat: "Dozwolone formaty: JPG, PNG, WebP",
  photoSize: "Plik przekracza limit 10 MB",
  overrideReason: "Podaj powód zmiany decyzji",
} as const;

/** `orderNumber`: an empty string becomes undefined; digits only. */
const orderNumberSchema = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.string().regex(/^\d+$/, { error: FORM_MESSAGES.orderNumberDigits }).optional(),
);

const baseShape = {
  caseType: z.enum(CASE_TYPES, { error: FORM_MESSAGES.caseType }),
  orderNumber: orderNumberSchema,
  orderItemProductId: z.number().int().positive().optional(),
  equipmentCategory: z.enum(EQUIPMENT_CATEGORIES, { error: FORM_MESSAGES.equipmentCategory }),
  modelText: z
    .string({ error: FORM_MESSAGES.modelText })
    .trim()
    .min(1, { error: FORM_MESSAGES.modelText })
    .max(200),
  purchaseDate: makeIsoDateSchema(FORM_MESSAGES.purchaseDate),
  reasonCategory: z.enum(REASON_CATEGORIES, { error: FORM_MESSAGES.reasonCategory }),
  description: z.string().max(CASE_LIMITS.descriptionMax, { error: FORM_MESSAGES.descriptionMax }).default(""),
};

const caseFormObject = z.object(baseShape);

export type CaseFormValues = z.infer<typeof caseFormObject>;

function isBlank(v: unknown): boolean {
  return typeof v !== "string" || v.trim().length === 0;
}

/** Same as `makeCaseFormSchema` but without the business-date check; use it to validate stored JSON. */
export const caseFormValuesSchema = caseFormObject.superRefine(complaintDescriptionRule);

function complaintDescriptionRule(
  v: { caseType?: string; description?: string },
  ctx: z.RefinementCtx,
) {
  if (v.caseType === "complaint" && isBlank(v.description)) {
    ctx.addIssue({ code: "custom", message: FORM_MESSAGES.descriptionRequired, path: ["description"] });
  }
}

/**
 * Case form schema (PRD AC-04, AC-05). `businessDate` is the "today" of the application;
 * a purchase date later than it is rejected.
 */
export function makeCaseFormSchema(businessDate: string) {
  return caseFormObject.superRefine((v, ctx) => {
    complaintDescriptionRule(v, ctx);
    if (isIsoDate(v.purchaseDate) && v.purchaseDate > businessDate) {
      ctx.addIssue({ code: "custom", message: FORM_MESSAGES.purchaseDateFuture, path: ["purchaseDate"] });
    }
  });
}

export type PhotoValidation = { ok: true } | { ok: false; message: string };

/** Client-side photo check (AC-06, AC-07). The server additionally sniffs the content. */
export function validatePhoto(file: { name: string; size: number; type: string } | null): PhotoValidation {
  if (!file) return { ok: false, message: FORM_MESSAGES.photoMissing };
  const name = file.name.toLowerCase();
  const mimeOk = (CASE_LIMITS.photoMimeTypes as readonly string[]).includes(file.type.toLowerCase());
  const extOk = CASE_LIMITS.photoExtensions.some((e) => name.endsWith(e));
  if (!mimeOk && !extOk) return { ok: false, message: FORM_MESSAGES.photoFormat };
  if (file.size > CASE_LIMITS.photoMaxBytes) return { ok: false, message: FORM_MESSAGES.photoSize };
  return { ok: true };
}

export const overrideSchema = z.object({
  action: z.literal("override"),
  decision: decisionSchema,
  reason: z.string().trim().min(CASE_LIMITS.overrideReasonMin, { error: FORM_MESSAGES.overrideReason }),
});
export const confirmSchema = z.object({ action: z.literal("confirm"), proposalId: z.string().min(1) });
export const decisionRequestSchema = z.discriminatedUnion("action", [confirmSchema, overrideSchema]);
export type DecisionRequest = z.infer<typeof decisionRequestSchema>;
