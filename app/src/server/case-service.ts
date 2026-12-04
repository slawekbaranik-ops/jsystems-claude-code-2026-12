import "server-only";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getConfig } from "@/server/config";
import { createCaseRepository, type CreateCaseBundle, type JevBundle } from "@/server/db/case-repository";
import { createReferenceQueries, type OrderWithItems } from "@/server/db/reference-queries";
import { evaluateRules } from "@/server/domain/rules";
import { route } from "@/server/domain/routing";
import { evaluateThresholds, loadThresholds } from "@/server/domain/thresholds";
import { analyzeImage } from "@/server/ai/analyze-image";
import { checkSize, processUpload } from "@/server/images/process";
import { deleteUpload, saveUpload } from "@/server/images/storage";
import { buildJevState } from "@/server/jev/state";
import { askJev } from "@/server/jev/client";
import { loadPolicySummary } from "@/server/jev/policy-summary";
import { getKb, knownIssueForProduct } from "@/server/kb/known-issues";
import type { ApiError } from "@/shared/api";
import { EQUIPMENT_CATEGORY_LABELS, type CaseType, type EquipmentCategory } from "@/shared/enums";
import {
  makeCaseFormSchema,
  ORDER_NOT_FOUND_MESSAGE,
  PICK_ORDER_ITEM_MESSAGE,
  FORM_MESSAGES,
  type CaseFormValues,
} from "@/shared/form";
import type { RoutingResult } from "@/shared/proposal";
import type { Mismatch } from "@/shared/order";
import { computeMismatches } from "@/shared/order";
import type { AppDataTypes } from "@/shared/ui-messages";

export type CaseStatusEvent = AppDataTypes["status"];
export type CaseError = ApiError["error"];
export type CaseFailure = { ok: false; httpStatus: number; error: CaseError };
export type CaseSuccess = { ok: true; caseId: string; status: "open" };

export interface PrepareCaseArgs {
  /** Parsed JSON of the form field (unvalidated). */
  form: unknown;
  photo: Buffer | null;
  /** B-05: the application's "today", passed by the caller. */
  businessDate: string;
  dataDir?: string;
}

export interface RunCaseOptions {
  onStatus?: (s: CaseStatusEvent) => void;
  overrides?: { llmModel?: string };
}

export interface PreparedCase {
  readonly businessDate: string;
  readonly dataDir: string;
  readonly form: CaseFormValues;
  readonly jpeg: Buffer;
  readonly width: number;
  readonly height: number;
  readonly order: OrderWithItems | null;
  readonly productId: number | null;
  readonly productName: string;
  readonly productCategory: EquipmentCategory;
  readonly purchaseDate: string;
  readonly mismatches: Mismatch[];
  readonly warnings: string[];
}

const fail = (httpStatus: number, code: string, message: string, fields?: Record<string, string>): CaseFailure => ({
  ok: false,
  httpStatus,
  error: fields ? { code, message, fields } : { code, message },
});

const MSG_VALIDATION = "Popraw zaznaczone pola formularza";
const MSG_ORDER_AFTER_BUSINESS_DATE = "Data zamówienia jest późniejsza niż data robocza";
const MSG_IMAGE_FAILED = "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.";
const MSG_SAVE_FAILED = "Nie udało się zapisać sprawy.";
const MSG_NO_ORDER_WARNING = "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień";

function mismatchWarning(m: Mismatch): string {
  switch (m.field) {
    case "purchaseDate":
      return `Data zakupu w formularzu (${m.formValue}) różni się od zamówienia (${m.orderValue})`;
    case "equipmentCategory": {
      const label = (v: string) => EQUIPMENT_CATEGORY_LABELS[v as EquipmentCategory] ?? v;
      return `Kategoria sprzętu w formularzu (${label(m.formValue)}) różni się od zamówienia (${label(m.orderValue)})`;
    }
    case "modelText":
      return `Nazwa produktu w formularzu (${m.formValue}) różni się od zamówienia (${m.orderValue})`;
  }
}

/** Steps 1-3 of ADR 000 §4: validation, upload checks and order lookup. No model call, nothing is saved. */
export async function prepareCase(args: PrepareCaseArgs): Promise<{ ok: true; prepared: PreparedCase } | CaseFailure> {
  const dataDir = args.dataDir ?? getConfig().dataDir;

  // 1. Form validation.
  const parsed = makeCaseFormSchema(args.businessDate).safeParse(args.form);
  const fields: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!(key in fields)) fields[key] = issue.message;
    }
  }
  if (!args.photo) fields.photo = FORM_MESSAGES.photoMissing;
  if (!parsed.success || !args.photo) return fail(400, "validation_error", MSG_VALIDATION, fields);
  const form = parsed.data;
  const photo = args.photo;

  // 2. Upload checks, before any model call (TAC-07).
  const size = checkSize(photo);
  if (!size.ok) return fail(413, size.code, size.messagePl);
  const processed = await processUpload(photo);
  if (!processed.ok) return fail(415, processed.code, processed.messagePl);

  // 3. Order.
  const refs = createReferenceQueries(dataDir);
  let order: OrderWithItems | null = null;
  let productId: number | null = null;
  let productName = form.modelText;
  let productCategory: EquipmentCategory = form.equipmentCategory;
  let purchaseDate = form.purchaseDate;
  let mismatches: Mismatch[] = [];
  const warnings: string[] = [];

  if (form.orderNumber !== undefined) {
    const orderId = Number(form.orderNumber);
    order = Number.isSafeInteger(orderId) ? refs.orderWithItems(orderId) : null;
    if (!order) return fail(400, "validation_error", MSG_VALIDATION, { orderNumber: ORDER_NOT_FOUND_MESSAGE });
    if (order.orderDate > args.businessDate) {
      return fail(400, "validation_error", MSG_VALIDATION, { orderNumber: MSG_ORDER_AFTER_BUSINESS_DATE });
    }
    const item =
      order.items.length === 1
        ? order.items[0]
        : order.items.find((i) => i.productId === form.orderItemProductId);
    if (!item) return fail(422, "order_mismatch_blocking", PICK_ORDER_ITEM_MESSAGE);
    productId = item.productId;
    productName = item.name;
    productCategory = item.category;
    purchaseDate = order.orderDate;
    const view = refs.orderLookupView(order.id);
    if (view) {
      mismatches = computeMismatches(
        { purchaseDate: form.purchaseDate, equipmentCategory: form.equipmentCategory, modelText: form.modelText },
        view,
        item.productId,
      );
    }
    warnings.push(...mismatches.map(mismatchWarning));
  } else {
    warnings.push(MSG_NO_ORDER_WARNING);
  }

  return {
    ok: true,
    prepared: {
      businessDate: args.businessDate,
      dataDir,
      form,
      jpeg: processed.jpeg,
      width: processed.width,
      height: processed.height,
      order,
      productId,
      productName,
      productCategory,
      purchaseDate,
      mismatches,
      warnings,
    },
  };
}

/** Steps 4-7: image analysis, rules, Jev, routing and one transaction that saves the case. */
export async function runCase(prepared: PreparedCase, opts: RunCaseOptions = {}): Promise<CaseSuccess | CaseFailure> {
  const status = (step: CaseStatusEvent["step"], state: CaseStatusEvent["state"]) => opts.onStatus?.({ step, state });
  const config = getConfig();
  const { form } = prepared;
  const caseType: CaseType = form.caseType;

  // 4. Image analysis. A failure saves nothing.
  status("image", "running");
  const analysis = await analyzeImage({
    jpeg: prepared.jpeg,
    caseType,
    reasonCategory: form.reasonCategory,
    modelId: opts.overrides?.llmModel,
  });
  if (!analysis.ok) {
    status("image", "error");
    return fail(502, "image_analysis_failed", analysis.messagePl || MSG_IMAGE_FAILED);
  }
  status("image", "done");

  // 5. Rules.
  status("rules", "running");
  const kb = getKb();
  const hasCard = prepared.productId !== null && kb.cards.some((c) => c.productId === prepared.productId);
  const knownIssue = prepared.productId !== null ? knownIssueForProduct(kb.config, prepared.productId) : null;
  const rules = evaluateRules({
    businessDate: prepared.businessDate,
    caseType,
    order: prepared.order
      ? { id: prepared.order.id, status: prepared.order.status, orderDate: prepared.order.orderDate }
      : null,
    purchaseDate: prepared.purchaseDate,
    productId: prepared.productId,
    hasCard,
    knownIssue,
  });
  status("rules", "done");

  // 6. Jev and routing. Unavailable Jev is not an error: the case goes to a person.
  status("jev", "running");
  const caseId = randomUUID();
  const refs = createReferenceQueries(prepared.dataDir);
  const history =
    prepared.order !== null
      ? refs.customerHistoryCounts(prepared.order.customerId, prepared.productId)
      : { prior_returns: 0, prior_complaints: 0, prior_same_product: 0, prior_reason_categories: [] };
  const jevState = buildJevState({
    caseType,
    reasonCategory: form.reasonCategory,
    description: form.description,
    findings: analysis.findings,
    product: { category: prepared.productCategory, name: prepared.productName, hasCard },
    knownIssue,
    ruleResults: rules,
    policySummary: loadPolicySummary(config.policiesDir, caseType),
    history,
  });
  const raw = await askJev(jevState, { caseId });
  let jev: JevBundle;
  let routing: RoutingResult;
  if (raw.status === "ok") {
    const thresholds = loadThresholds(JSON.parse(readFileSync(config.thresholdsFile, "utf8")));
    const r6 = rules.find((r) => r.code === "R6");
    const judgments = evaluateThresholds(raw.judgments, thresholds, {
      caseType,
      r6Applicable: r6?.status === "pass",
    });
    jev = {
      status: "ok",
      request: {
        modelRequested: config.jevModel,
        modelSnapshot: raw.snapshot,
        requestId: raw.requestId,
        cost: raw.costUsd,
        latencyMs: raw.latencyMs,
        state: jevState,
      },
      judgments,
    };
    routing = route({ caseType, rules, findings: analysis.findings, jev: { status: "ok", judgments } });
  } else {
    jev = { status: "unavailable", modelRequested: config.jevModel, errorCode: raw.reason };
    routing = route({ caseType, rules, findings: analysis.findings, jev: { status: "unavailable" } });
  }
  status("jev", "done");

  // 7. Save in one transaction; on failure leave no file behind.
  status("saving", "running");
  try {
    const imagePath = await saveUpload(prepared.dataDir, caseId, prepared.jpeg);
    const bundle: CreateCaseBundle = {
      id: caseId,
      businessDate: prepared.businessDate,
      caseType,
      orderId: prepared.order?.id ?? null,
      productId: prepared.productId,
      customerId: prepared.order?.customerId ?? null,
      reasonCategory: form.reasonCategory,
      equipmentCategory: form.equipmentCategory,
      modelText: form.modelText,
      purchaseDate: prepared.purchaseDate,
      description: form.description,
      form,
      mismatches: prepared.mismatches,
      imagePath: path.relative(prepared.dataDir, imagePath).split(path.sep).join("/"),
      imageWidth: prepared.width,
      imageHeight: prepared.height,
      warnings: prepared.warnings,
      imageAnalysis: {
        modelId: analysis.modelId,
        promptVersion: analysis.promptVersion,
        findings: analysis.findings,
        cost: analysis.costUsd,
        latencyMs: analysis.latencyMs,
      },
      rules,
      jev,
      proposal: routing,
    };
    createCaseRepository(prepared.dataDir).createCase(bundle);
  } catch (err) {
    console.error("case-service: save failed:", err instanceof Error ? err.message : err);
    await deleteUpload(prepared.dataDir, caseId).catch(() => undefined);
    status("saving", "error");
    return fail(500, "internal_error", MSG_SAVE_FAILED);
  }
  status("saving", "done");
  return { ok: true, caseId, status: "open" };
}

export interface CreateCaseArgs extends PrepareCaseArgs, RunCaseOptions {}

/** Prepare + run in one call (eval runner, tests). Route handlers call the two parts separately. */
export async function createCase(args: CreateCaseArgs): Promise<CaseSuccess | CaseFailure> {
  const prepared = await prepareCase(args);
  if (!prepared.ok) return prepared;
  return runCase(prepared.prepared, { onStatus: args.onStatus, overrides: args.overrides });
}
