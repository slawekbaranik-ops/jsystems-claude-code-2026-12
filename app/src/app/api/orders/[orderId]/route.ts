import { createReferenceQueries } from "@/server/db/reference-queries";
import type { ApiError } from "@/shared/api";

export const runtime = "nodejs";

const err = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } } satisfies ApiError, { status });

/** GET /api/orders/{orderId}: live order lookup for the form (PRD AC-08). */
export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }): Promise<Response> {
  const { orderId } = await params;
  if (!/^\d{1,15}$/.test(orderId)) {
    return err(400, "invalid_order_number", "Numer zamówienia może zawierać tylko cyfry");
  }
  const view = createReferenceQueries().orderLookupView(Number(orderId));
  if (!view) return err(404, "order_not_found", "Nie znaleziono zamówienia o tym numerze");
  return Response.json(view);
}
