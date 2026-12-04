import { cn } from "@/lib/utils";
import { EQUIPMENT_CATEGORY_LABELS } from "@/shared/enums";
import type { OrderLookupView } from "@/shared/order";
import { formPl } from "@/shared/strings-pl";
import { formExtra } from "./form-strings";

/** Product list of a multi-item order; the agent must pick one (AC-09). */
export function OrderItemPicker({
  items,
  value,
  onChange,
  describedBy,
  invalid,
}: {
  items: OrderLookupView["items"];
  value: number | null;
  onChange: (productId: number) => void;
  describedBy?: string;
  invalid?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={formPl.labels.orderItem}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className="grid gap-2"
    >
      {items.map((item, i) => (
        <label
          key={item.productId}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring",
            invalid ? "border-destructive" : "border-input",
          )}
        >
          <input
            type="radio"
            name="orderItem"
            id={i === 0 ? "field-orderItem" : undefined}
            className="size-4 accent-[#800000]"
            checked={value === item.productId}
            onChange={() => onChange(item.productId)}
          />
          <span className="font-medium">{item.name}</span>
          <span className="text-muted-foreground">
            {EQUIPMENT_CATEGORY_LABELS[item.category]} · {item.quantity} {formExtra.quantity}
          </span>
        </label>
      ))}
    </div>
  );
}
