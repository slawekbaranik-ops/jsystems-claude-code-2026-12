import { createCaseRepository, RepositoryError, type RepositoryErrorCode } from "@/server/db/case-repository";
import type { ApiError } from "@/shared/api";
import { decisionRequestSchema } from "@/shared/form";

export const runtime = "nodejs";

const json = (status: number, error: ApiError["error"]) => Response.json({ error } satisfies ApiError, { status });

const STATUS: Record<RepositoryErrorCode, number> = {
  already_decided: 409,
  confirm_not_allowed: 409,
  case_closed: 409,
  reason_required: 400,
  case_not_found: 404,
  proposal_changed: 409,
};
const MSG_REASON = "Podaj powód zmiany decyzji";

/** POST /api/cases/[id]/decision: confirm the current proposal or override it (PRD AC-29, AC-44..46). */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id: caseId } = await ctx.params;
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json(400, { code: "validation_error", message: "Nieprawidłowe żądanie" });
  }
  const parsed = decisionRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const isOverride = typeof raw === "object" && raw !== null && (raw as { action?: unknown }).action === "override";
    if (isOverride && parsed.error.issues.some((i) => i.path[0] === "reason")) {
      return json(400, { code: "reason_required", message: MSG_REASON });
    }
    return json(400, { code: "validation_error", message: "Nieprawidłowe żądanie" });
  }
  try {
    return Response.json(createCaseRepository().finalize(caseId, parsed.data));
  } catch (err) {
    if (err instanceof RepositoryError) {
      const message = err.code === "reason_required" ? MSG_REASON : err.message;
      return json(STATUS[err.code], { code: err.code, message });
    }
    throw err;
  }
}
