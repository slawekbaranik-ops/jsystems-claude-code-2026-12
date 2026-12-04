import "server-only";
import { getConfig } from "@/server/config";
import type { MetaResponse } from "@/shared/api";
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  REASON_CATEGORIES,
  REASON_CATEGORY_LABELS,
} from "@/shared/enums";
import { CASE_LIMITS } from "@/shared/form";

/** Form metadata (AC-02, AC-03): 7 equipment categories, 9 reasons, business date and limits. */
export function getMeta(): MetaResponse {
  return {
    equipmentCategories: EQUIPMENT_CATEGORIES.map((value) => ({
      value,
      label: EQUIPMENT_CATEGORY_LABELS[value],
    })),
    reasonCategories: REASON_CATEGORIES.map((value) => ({
      value,
      label: REASON_CATEGORY_LABELS[value],
    })),
    businessDate: getConfig().businessDate,
    limits: CASE_LIMITS,
  };
}
