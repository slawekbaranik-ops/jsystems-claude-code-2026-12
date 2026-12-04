"use client";

import { AlertCircleIcon, Loader2Icon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { MetaResponse } from "@/shared/api";
import {
  CASE_TYPES,
  CASE_TYPE_LABELS,
  EQUIPMENT_CATEGORY_LABELS,
  type CaseType,
  type EquipmentCategory,
} from "@/shared/enums";
import {
  CASE_LIMITS,
  ORDER_NOT_FOUND_MESSAGE,
  PICK_ORDER_ITEM_MESSAGE,
  makeCaseFormSchema,
  validatePhoto,
} from "@/shared/form";
import { computeMismatches, type Mismatch, type OrderLookupView } from "@/shared/order";
import { formPl } from "@/shared/strings-pl";
import { FieldWarning } from "./FieldWarning";
import { OrderItemPicker } from "./OrderItemPicker";
import { OrderSummary } from "./OrderLookup";
import { PhotoDropzone } from "./PhotoDropzone";
import { ProcessingSteps } from "./ProcessingSteps";
import { formExtra } from "./form-strings";
import {
  lookupOrder as defaultLookupOrder,
  submitCase as defaultSubmitCase,
  type OnStep,
  type StepKey,
  type SubmitResult,
} from "./submit-case";

export interface CaseFormProps {
  meta: MetaResponse;
  /** Called with the new case id once the stream delivers `data-case`. */
  onSuccess: (caseId: string) => void;
  /** Injectable for tests; defaults to `GET /api/orders/{id}` (null = 404). */
  lookupOrder?: (orderNumber: string) => Promise<OrderLookupView | null>;
  /** Injectable for tests; defaults to `POST /api/cases` multipart + stream. */
  submitCase?: (fd: FormData, onStep: OnStep) => Promise<SubmitResult>;
  lookupDebounceMs?: number;
}

interface Values {
  caseType: CaseType | "";
  orderNumber: string;
  equipmentCategory: EquipmentCategory | "";
  modelText: string;
  purchaseDate: string;
  reasonCategory: string;
  description: string;
}

const EMPTY: Values = {
  caseType: "",
  orderNumber: "",
  equipmentCategory: "",
  modelText: "",
  purchaseDate: "",
  reasonCategory: "",
  description: "",
};

type Lookup =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "notfound" }
  | { status: "error" }
  | { status: "found"; order: OrderLookupView };

/** Field names in PRD §9.2 order; also the focus order for the first invalid field. */
const FIELD_ORDER = [
  "caseType",
  "orderNumber",
  "orderItem",
  "equipmentCategory",
  "modelText",
  "purchaseDate",
  "reasonCategory",
  "description",
  "photo",
] as const;
type FieldName = (typeof FIELD_ORDER)[number];

const CONTROL = "h-10! md:text-base!";
const SELECT_CLASS =
  "h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20";

function Field({
  name,
  label,
  note,
  error,
  children,
}: {
  name: string;
  label: ReactNode;
  note?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5" data-field={name}>
      <label htmlFor={`field-${name}`} className="text-sm font-bold">
        {label}
        {note}
      </label>
      {children}
      {error ? (
        <p id={`error-${name}`} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CaseForm({
  meta,
  onSuccess,
  lookupOrder = defaultLookupOrder,
  submitCase = defaultSubmitCase,
  lookupDebounceMs = 400,
}: CaseFormProps) {
  const [values, setValues] = useState<Values>(EMPTY);
  const [itemId, setItemId] = useState<number | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<StepKey | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupSeq = useRef(0);
  const schema = useMemo(() => makeCaseFormSchema(meta.businessDate), [meta.businessDate]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const order = lookup.status === "found" ? lookup.order : null;

  const clearError = (name: FieldName) =>
    setErrors((prev) => {
      if (!(name in prev)) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });

  const setField = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    clearError(key as FieldName);
  };

  const prefillFrom = (o: OrderLookupView, item: OrderLookupView["items"][number]) => {
    setValues((v) => ({
      ...v,
      equipmentCategory: item.category,
      modelText: item.name,
      purchaseDate: o.orderDate,
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.equipmentCategory;
      delete next.modelText;
      delete next.purchaseDate;
      delete next.orderItem;
      return next;
    });
  };

  const onOrderNumber = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    setField("orderNumber", digits);
    setItemId(null);
    if (timer.current) clearTimeout(timer.current);
    const seq = ++lookupSeq.current;
    if (!digits) {
      setLookup({ status: "idle" });
      return;
    }
    setLookup({ status: "loading" });
    timer.current = setTimeout(async () => {
      try {
        const found = await lookupOrder(digits);
        if (seq !== lookupSeq.current) return;
        if (!found) {
          setLookup({ status: "notfound" });
          return;
        }
        setLookup({ status: "found", order: found });
        const [only] = found.items;
        if (found.items.length === 1 && only) prefillFrom(found, only);
      } catch {
        if (seq === lookupSeq.current) setLookup({ status: "error" });
      }
    }, lookupDebounceMs);
  };

  const onPickItem = (productId: number) => {
    if (!order) return;
    const item = order.items.find((i) => i.productId === productId);
    if (!item) return;
    setItemId(productId);
    prefillFrom(order, item);
  };

  const mismatches: Mismatch[] = useMemo(() => {
    if (!order) return [];
    return computeMismatches(
      {
        purchaseDate: values.purchaseDate,
        equipmentCategory: (values.equipmentCategory || "") as EquipmentCategory,
        modelText: values.modelText,
      },
      order,
      itemId,
    ).filter((m) => m.formValue.trim() !== "");
  }, [order, itemId, values.purchaseDate, values.equipmentCategory, values.modelText]);

  const mismatchText = (m: Mismatch) =>
    `${formExtra.mismatchLead} ${formExtra.mismatch(
      m.field === "equipmentCategory" ? EQUIPMENT_CATEGORY_LABELS[m.orderValue as EquipmentCategory] : m.orderValue,
    )}`;
  const mismatchFor = (field: Mismatch["field"]) => mismatches.find((m) => m.field === field);

  const focusFirst = (errs: Partial<Record<FieldName, string>>) => {
    const first = FIELD_ORDER.find((n) => errs[n]);
    if (!first) return;
    const target =
      first === "caseType"
        ? document.querySelector<HTMLElement>("input[name='caseType']")
        : document.getElementById(`field-${first}`);
    target?.focus();
  };

  const runSubmit = async () => {
    const errs: Partial<Record<FieldName, string>> = {};
    const parsed = schema.safeParse({
      ...values,
      orderNumber: values.orderNumber,
      orderItemProductId: itemId ?? undefined,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0]) as FieldName;
        if (FIELD_ORDER.includes(key) && !errs[key]) errs[key] = issue.message;
      }
    }
    if (values.orderNumber) {
      if (lookup.status === "notfound") errs.orderNumber = ORDER_NOT_FOUND_MESSAGE;
      else if (lookup.status === "loading") errs.orderNumber = formExtra.orderChecking;
      else if (order && order.items.length > 1 && itemId === null) errs.orderItem = PICK_ORDER_ITEM_MESSAGE;
    }
    const photoCheck = validatePhoto(photo);
    if (!photoCheck.ok) errs.photo = photoCheck.message;

    setErrors(errs);
    if (!parsed.success || Object.keys(errs).length > 0 || !photo) {
      setBanner(null);
      focusFirst(errs);
      return;
    }

    const fd = new FormData();
    fd.set("form", JSON.stringify(parsed.data));
    fd.set("photo", photo);
    setBanner(null);
    setSubmitting(true);
    setStep("image");
    const result = await submitCase(fd, setStep);
    if (result.ok) {
      onSuccess(result.caseId);
      return; // stay in the processing state until the navigation completes
    }
    setSubmitting(false);
    setStep(null);
    setBanner(result.message);
    if (result.fields) {
      const fieldErrs: Partial<Record<FieldName, string>> = {};
      for (const [k, msg] of Object.entries(result.fields)) {
        const key = (k === "orderItemProductId" ? "orderItem" : k) as FieldName;
        if (FIELD_ORDER.includes(key)) fieldErrs[key] = msg;
      }
      setErrors(fieldErrs);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!submitting) void runSubmit();
  };

  const describe = (name: FieldName, ...extra: (string | false | undefined)[]) =>
    [errors[name] ? `error-${name}` : undefined, ...extra].filter(Boolean).join(" ") || undefined;

  const isComplaint = values.caseType === "complaint";
  const photoHint = values.caseType ? formPl.photoHint[values.caseType] : "";

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      aria-label={formPl.title}
      className="rounded-2xl border border-border bg-card p-6 shadow-[0_4px_14px_rgba(0,0,0,0.06)]"
    >
      <fieldset disabled={submitting} className="grid min-w-0 gap-5">
        <div className="grid gap-1.5" data-field="caseType">
          <span id="label-caseType" className="text-sm font-bold">
            {formPl.labels.caseType}
          </span>
          <div
            role="radiogroup"
            aria-labelledby="label-caseType"
            aria-describedby={describe("caseType")}
            className="inline-flex w-fit overflow-hidden rounded-full border border-input"
          >
            {CASE_TYPES.map((t) => (
              <label
                key={t}
                className={cn(
                  "cursor-pointer px-6 py-2 text-base font-medium transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring",
                  values.caseType === t ? "bg-primary font-bold text-primary-foreground" : "hover:bg-accent",
                )}
              >
                <input
                  type="radio"
                  name="caseType"
                  value={t}
                  className="sr-only"
                  checked={values.caseType === t}
                  onChange={() => setField("caseType", t)}
                />
                {CASE_TYPE_LABELS[t]}
              </label>
            ))}
          </div>
          {errors.caseType ? (
            <p id="error-caseType" role="alert" className="text-sm font-medium text-destructive">
              {errors.caseType}
            </p>
          ) : null}
        </div>

        <Field name="orderNumber" label={formPl.labels.orderNumber} error={errors.orderNumber}>
          <Input
            id="field-orderNumber"
            inputMode="numeric"
            autoComplete="off"
            className={CONTROL}
            value={values.orderNumber}
            aria-invalid={errors.orderNumber ? true : undefined}
            aria-describedby={describe("orderNumber", !values.orderNumber && "hint-orderNumber")}
            onChange={(e) => onOrderNumber(e.target.value)}
          />
          {!values.orderNumber ? <FieldWarning id="hint-orderNumber">{formPl.warningNoOrder}</FieldWarning> : null}
          {lookup.status === "loading" ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon aria-hidden className="size-4 animate-spin" />
              {formExtra.orderChecking}
            </p>
          ) : null}
          {lookup.status === "notfound" && !errors.orderNumber ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {ORDER_NOT_FOUND_MESSAGE}
            </p>
          ) : null}
          {lookup.status === "error" ? <FieldWarning>{formExtra.orderLookupFailed}</FieldWarning> : null}
          {order ? <OrderSummary order={order} /> : null}
        </Field>

        {order && order.items.length > 1 ? (
          <Field name="orderItem" label={formPl.labels.orderItem} error={errors.orderItem}>
            <OrderItemPicker
              items={order.items}
              value={itemId}
              onChange={onPickItem}
              invalid={!!errors.orderItem}
              describedBy={describe("orderItem")}
            />
          </Field>
        ) : null}

        <Field name="equipmentCategory" label={formPl.labels.equipmentCategory} error={errors.equipmentCategory}>
          <select
            id="field-equipmentCategory"
            className={SELECT_CLASS}
            value={values.equipmentCategory}
            aria-invalid={errors.equipmentCategory ? true : undefined}
            aria-describedby={describe("equipmentCategory", mismatchFor("equipmentCategory") && "warn-equipmentCategory")}
            onChange={(e) => setField("equipmentCategory", e.target.value as EquipmentCategory | "")}
          >
            <option value="">{formExtra.select}</option>
            {meta.equipmentCategories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          {mismatchFor("equipmentCategory") ? (
            <FieldWarning id="warn-equipmentCategory">{mismatchText(mismatchFor("equipmentCategory")!)}</FieldWarning>
          ) : null}
        </Field>

        <Field name="modelText" label={formPl.labels.modelText} error={errors.modelText}>
          <Input
            id="field-modelText"
            autoComplete="off"
            className={CONTROL}
            value={values.modelText}
            aria-invalid={errors.modelText ? true : undefined}
            aria-describedby={describe("modelText", mismatchFor("modelText") && "warn-modelText")}
            onChange={(e) => setField("modelText", e.target.value)}
          />
          {mismatchFor("modelText") ? (
            <FieldWarning id="warn-modelText">{mismatchText(mismatchFor("modelText")!)}</FieldWarning>
          ) : null}
        </Field>

        <Field name="purchaseDate" label={formPl.labels.purchaseDate} error={errors.purchaseDate}>
          <Input
            id="field-purchaseDate"
            type="date"
            max={meta.businessDate}
            className={cn(CONTROL, "w-full sm:w-56")}
            value={values.purchaseDate}
            aria-invalid={errors.purchaseDate ? true : undefined}
            aria-describedby={describe("purchaseDate", mismatchFor("purchaseDate") && "warn-purchaseDate")}
            onChange={(e) => setField("purchaseDate", e.target.value)}
          />
          {mismatchFor("purchaseDate") ? (
            <FieldWarning id="warn-purchaseDate">{mismatchText(mismatchFor("purchaseDate")!)}</FieldWarning>
          ) : null}
        </Field>

        <Field name="reasonCategory" label={formPl.labels.reasonCategory} error={errors.reasonCategory}>
          <select
            id="field-reasonCategory"
            className={SELECT_CLASS}
            value={values.reasonCategory}
            aria-invalid={errors.reasonCategory ? true : undefined}
            aria-describedby={describe("reasonCategory")}
            onChange={(e) => setField("reasonCategory", e.target.value)}
          >
            <option value="">{formExtra.select}</option>
            {meta.reasonCategories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>

        <Field
          name="description"
          label={formPl.labels.description}
          note={
            isComplaint ? (
              <span className="ml-2 text-xs font-medium text-primary">{formPl.labels.descriptionRequired}</span>
            ) : null
          }
          error={errors.description}
        >
          <Textarea
            id="field-description"
            rows={4}
            className="md:text-base!"
            value={values.description}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={describe("description", "counter-description")}
            onChange={(e) => setField("description", e.target.value)}
          />
          <p
            id="counter-description"
            className={cn(
              "text-right text-xs",
              values.description.length > CASE_LIMITS.descriptionMax ? "font-bold text-destructive" : "text-muted-foreground",
            )}
          >
            {`${values.description.length}/${CASE_LIMITS.descriptionMax}`}
          </p>
        </Field>

        <Field name="photo" label={formPl.labels.photo} error={errors.photo}>
          <PhotoDropzone
            file={photo}
            hint={photoHint ? `Wskazówka: ${photoHint}` : ""}
            invalid={!!errors.photo}
            describedBy={describe("photo")}
            onChange={(f) => {
              setPhoto(f);
              clearError("photo");
            }}
          />
        </Field>

        {banner ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
          >
            <AlertCircleIcon aria-hidden className="size-5 shrink-0" />
            <span className="flex-1">{banner}</span>
            <Button
              type="button"
              variant="outline"
              className="h-9! px-5!"
              disabled={submitting}
              onClick={() => void runSubmit()}
            >
              {formPl.retry}
            </Button>
          </div>
        ) : null}

        {submitting ? <ProcessingSteps current={step} /> : null}

        <div>
          <Button type="submit" disabled={submitting} className="h-11! px-9! text-base">
            {formPl.submit}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
