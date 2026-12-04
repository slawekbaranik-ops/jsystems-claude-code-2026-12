import { z } from "zod";
import { CASE_LIMITS } from "./form";
import type { EquipmentCategory, ReasonCategory } from "./enums";

/** Error codes of the API (ADR 000 §6). */
export const API_ERROR_CODES = [
  "invalid_order_number",
  "order_not_found",
  "validation_error",
  "file_too_large",
  "unsupported_image",
  "order_mismatch_blocking",
  "image_analysis_failed",
  "case_not_found",
  "case_closed",
  "already_decided",
  "confirm_not_allowed",
  "reason_required",
  "kickoff_exists",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Error body: Polish `message`, English `code`, optional field map for validation errors. */
export interface ApiError {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});

export interface MetaResponse {
  equipmentCategories: { value: EquipmentCategory; label: string }[];
  reasonCategories: { value: ReasonCategory; label: string }[];
  businessDate: string;
  limits: typeof CASE_LIMITS;
}
