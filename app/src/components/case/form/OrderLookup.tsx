import { ORDER_STATUS_LABELS } from "@/shared/enums";
import type { OrderLookupView } from "@/shared/order";
import { formExtra } from "./form-strings";

/** Order summary shown under the order number (PRD §9.2). */
export function OrderSummary({ order }: { order: OrderLookupView }) {
  const rows: [string, string][] = [
    [formExtra.orderStatus, ORDER_STATUS_LABELS[order.status]],
    [formExtra.orderDate, order.orderDate],
    [formExtra.orderProducts, String(order.items.length)],
    [formExtra.orderEarlierReturns, String(order.earlierCases.returns)],
    [formExtra.orderEarlierComplaints, String(order.earlierCases.complaints)],
  ];
  return (
    <dl
      data-slot="order-summary"
      className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-muted px-4 py-3 text-sm sm:grid-cols-3"
    >
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-bold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
