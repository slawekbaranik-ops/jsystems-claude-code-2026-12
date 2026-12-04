import { getMeta } from "@/server/meta";

export const runtime = "nodejs";

/** GET /api/meta: categories, reasons, business date and limits for the form. */
export function GET(): Response {
  return Response.json(getMeta());
}
