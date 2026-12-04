import { z } from "zod";
import { equipmentCategorySchema, orderStatusSchema, type EquipmentCategory } from "./enums";
import { isoDateSchema, type IsoDate } from "./iso-date";

export const orderLookupViewSchema = z.object({
  orderId: z.number().int().positive(),
  status: orderStatusSchema,
  orderDate: isoDateSchema,
  customerId: z.number().int().positive(),
  items: z.array(
    z.object({
      productId: z.number().int().positive(),
      name: z.string(),
      category: equipmentCategorySchema,
      quantity: z.number().int().positive(),
    }),
  ),
  earlierCases: z.object({ returns: z.number().int().min(0), complaints: z.number().int().min(0) }),
});
export type OrderLookupView = z.infer<typeof orderLookupViewSchema>;

export const MISMATCH_FIELDS = ["purchaseDate", "equipmentCategory", "modelText"] as const;
export const mismatchSchema = z.object({
  field: z.enum(MISMATCH_FIELDS),
  formValue: z.string(),
  orderValue: z.string(),
});
export type Mismatch = z.infer<typeof mismatchSchema>;

export interface MismatchFormInput {
  purchaseDate: IsoDate;
  equipmentCategory: EquipmentCategory;
  modelText: string;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Compares form values with the order (PRD AC-09). Pure; used live on the client and again on the server.
 * The order item is the one with `selectedProductId`; with no selection it is the only item of a
 * single-item order. When the item cannot be determined only the purchase date is compared.
 */
export function computeMismatches(
  form: MismatchFormInput,
  order: OrderLookupView,
  selectedProductId: number | null,
): Mismatch[] {
  const out: Mismatch[] = [];
  if (form.purchaseDate !== order.orderDate) {
    out.push({ field: "purchaseDate", formValue: form.purchaseDate, orderValue: order.orderDate });
  }
  const item =
    selectedProductId !== null
      ? order.items.find((i) => i.productId === selectedProductId)
      : order.items.length === 1
        ? order.items[0]
        : undefined;
  if (item) {
    if (form.equipmentCategory !== item.category) {
      out.push({ field: "equipmentCategory", formValue: form.equipmentCategory, orderValue: item.category });
    }
    if (norm(form.modelText) !== norm(item.name)) {
      out.push({ field: "modelText", formValue: form.modelText, orderValue: item.name });
    }
  }
  return out;
}
