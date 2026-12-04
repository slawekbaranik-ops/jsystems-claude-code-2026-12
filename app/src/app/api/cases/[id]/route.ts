import { createCaseRepository } from "@/server/db/case-repository";
import type { ApiError } from "@/shared/api";

export const runtime = "nodejs";

/** GET /api/cases/[id] returns the CaseDTO (PRD AC-50). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  const dto = createCaseRepository().getCaseDTO(id);
  if (!dto) {
    return Response.json({ error: { code: "case_not_found", message: "Nie znaleziono sprawy" } } satisfies ApiError, { status: 404 });
  }
  return Response.json(dto);
}
