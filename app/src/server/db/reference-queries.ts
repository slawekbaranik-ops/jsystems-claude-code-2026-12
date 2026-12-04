import "server-only";
import type { DatabaseSync } from "node:sqlite";
import type { Decision, DecisionSource, EquipmentCategory, OrderStatus } from "@/shared/enums";
import type { OrderLookupView } from "@/shared/order";
import { getAppReader, getReferenceReader } from "./connections";

export interface OrderItemRow {
  productId: number;
  name: string;
  category: EquipmentCategory;
  quantity: number;
  unitPrice: number;
}

export interface OrderWithItems {
  id: number;
  status: OrderStatus;
  orderDate: string;
  customerId: number;
  items: OrderItemRow[];
}

export interface ProductRow {
  id: number;
  name: string;
  category: EquipmentCategory;
  price: number;
  supplier: string;
}

/** Historical decisions are history only for humans; they are never used as labels (PRD AC-68). */
export interface CustomerHistoryEntry {
  source: "historical" | "app";
  /** ISO date `YYYY-MM-DD`. */
  date: string;
  productId: number | null;
  productName: string;
  type: "return" | "complaint";
  reasonCategory: string;
  decision: Decision | null;
  decisionSource: DecisionSource | null;
}

export interface CustomerHistoryCounts {
  prior_returns: number;
  prior_complaints: number;
  prior_same_product: number;
  prior_reason_categories: string[];
}

export interface ReferenceQueries {
  orderWithItems(orderId: number): OrderWithItems | null;
  orderLookupView(orderId: number): OrderLookupView | null;
  /** `excludeCaseId`: the case being handled, which must not count as its own history. */
  customerHistory(customerId: number, limit?: number, opts?: { excludeCaseId?: string }): CustomerHistoryEntry[];
  customerHistoryCounts(customerId: number, productId?: number | null): CustomerHistoryCounts;
  product(productId: number): ProductRow | null;
  categories(): string[];
  reasonCategories(): string[];
}

const HISTORICAL_DECISIONS: Record<string, Decision> = {
  accepted: "accept",
  rejected: "reject",
  "partial refund": "partial_refund",
};

// Q1 (ADR 003 §3.4): order items + product by order id.
const Q1_ITEMS = `SELECT oi.product_id AS productId, p.name AS name, p.category AS category,
                         oi.quantity AS quantity, oi.unit_price AS unitPrice
                  FROM order_items oi JOIN products p ON p.id = oi.product_id
                  WHERE oi.order_id = ? ORDER BY oi.id`;
// Q2: complaints of a customer, newest first.
const Q2_COMPLAINTS = `SELECT c.created_at AS date, c.product_id AS productId, p.name AS productName, c.type AS type,
                              c.reason_category AS reasonCategory, c.decision AS decision, c.decision_source AS decisionSource
                       FROM complaints c
                       JOIN orders o ON o.id = c.order_id
                       LEFT JOIN products p ON p.id = c.product_id
                       WHERE o.customer_id = ?
                       ORDER BY c.created_at DESC, c.id DESC LIMIT ?`;

const APP_HISTORY = `SELECT c.business_date AS date, c.product_id AS productId, c.model_text AS modelText,
                            c.case_type AS type, c.reason_category AS reasonCategory,
                            fd.decision AS decision, fd.decision_source AS decisionSource
                     FROM cases c LEFT JOIN final_decisions fd ON fd.case_id = c.id
                     WHERE c.customer_id = ? AND c.status IN ('open', 'closed') AND c.id <> ?
                     ORDER BY c.business_date DESC, c.created_at DESC LIMIT ?`;

type Row = Record<string, unknown>;

export function createReferenceQueries(dataDir?: string): ReferenceQueries {
  const lab = (): DatabaseSync => getReferenceReader(dataDir);
  const app = (): DatabaseSync => getAppReader(dataDir);

  function product(productId: number): ProductRow | null {
    const row = lab().prepare("SELECT id, name, category, price, supplier FROM products WHERE id = ?").get(productId);
    return row ? ({ ...row } as unknown as ProductRow) : null;
  }

  function orderWithItems(orderId: number): OrderWithItems | null {
    const db = lab();
    const order = db.prepare("SELECT id, customer_id, order_date, status FROM orders WHERE id = ?").get(orderId) as
      | { id: number; customer_id: number; order_date: string; status: OrderStatus }
      | undefined;
    if (!order) return null;
    const items = db.prepare(Q1_ITEMS).all(orderId).map((r) => ({ ...r }) as unknown as OrderItemRow);
    return { id: order.id, status: order.status, orderDate: order.order_date, customerId: order.customer_id, items };
  }

  function customerHistory(customerId: number, limit = 20, opts: { excludeCaseId?: string } = {}): CustomerHistoryEntry[] {
    const historical: CustomerHistoryEntry[] = (lab().prepare(Q2_COMPLAINTS).all(customerId, limit) as Row[]).map(
      (r) => ({
        source: "historical",
        date: String(r.date),
        productId: r.productId as number | null,
        productName: String(r.productName ?? ""),
        type: r.type as "return" | "complaint",
        reasonCategory: String(r.reasonCategory),
        decision: HISTORICAL_DECISIONS[String(r.decision)] ?? null,
        decisionSource: r.decisionSource as DecisionSource | null,
      }),
    );
    const fromApp: CustomerHistoryEntry[] = (app().prepare(APP_HISTORY).all(customerId, opts.excludeCaseId ?? "", limit) as Row[]).map((r) => ({
      source: "app",
      date: String(r.date),
      productId: r.productId as number | null,
      productName: (r.productId !== null ? product(r.productId as number)?.name : undefined) ?? String(r.modelText),
      type: r.type as "return" | "complaint",
      reasonCategory: String(r.reasonCategory),
      decision: r.decision as Decision | null,
      decisionSource: r.decisionSource as DecisionSource | null,
    }));
    // Newest first; app cases win ties (they are newer than any import of the same day).
    return [...fromApp, ...historical]
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => (a.entry.date === b.entry.date ? a.index - b.index : a.entry.date < b.entry.date ? 1 : -1))
      .slice(0, limit)
      .map(({ entry }) => entry);
  }

  function customerHistoryCounts(customerId: number, productId: number | null = null): CustomerHistoryCounts {
    const all = customerHistory(customerId, 1_000_000);
    return {
      prior_returns: all.filter((e) => e.type === "return").length,
      prior_complaints: all.filter((e) => e.type === "complaint").length,
      prior_same_product: productId === null ? 0 : all.filter((e) => e.productId === productId).length,
      prior_reason_categories: [...new Set(all.map((e) => e.reasonCategory))].sort(),
    };
  }

  function orderLookupView(orderId: number): OrderLookupView | null {
    const order = orderWithItems(orderId);
    if (!order) return null;
    const counts = customerHistoryCounts(order.customerId);
    return {
      orderId: order.id,
      status: order.status,
      orderDate: order.orderDate,
      customerId: order.customerId,
      items: order.items.map(({ productId, name, category, quantity }) => ({ productId, name, category, quantity })),
      earlierCases: { returns: counts.prior_returns, complaints: counts.prior_complaints },
    };
  }

  const distinct = (sql: string): string[] =>
    (lab().prepare(sql).all() as { v: string }[]).map((r) => r.v).sort();

  return {
    orderWithItems,
    orderLookupView,
    customerHistory,
    customerHistoryCounts,
    product,
    categories: () => distinct("SELECT DISTINCT category AS v FROM products"),
    reasonCategories: () => distinct("SELECT DISTINCT reason_category AS v FROM complaints"),
  };
}
