import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { getConfig } from "@/server/config";
import { prepareCase, runCase } from "@/server/case-service";
import { createCaseRepository } from "@/server/db/case-repository";
import type { ApiError } from "@/shared/api";
import type { AppUIMessage } from "@/shared/ui-messages";

export const runtime = "nodejs";

const json = (status: number, error: ApiError["error"]) => Response.json({ error } satisfies ApiError, { status });

/**
 * POST /api/cases (ADR 000 §6, ADR 001 §5.1). Steps 1-3 run before the stream opens so that
 * validation, size, format and order errors are plain JSON with the proper status.
 */
export async function POST(request: Request): Promise<Response> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return json(400, { code: "validation_error", message: "Popraw zaznaczone pola formularza", fields: { form: "Nieprawidłowe dane formularza" } });
  }

  let form: unknown;
  try {
    form = JSON.parse(String(formData.get("form") ?? ""));
  } catch {
    return json(400, { code: "validation_error", message: "Popraw zaznaczone pola formularza", fields: { form: "Nieprawidłowe dane formularza" } });
  }
  const file = formData.get("photo");
  const photo = file instanceof File && file.size > 0 ? Buffer.from(await file.arrayBuffer()) : null;

  const prepared = await prepareCase({ form, photo, businessDate: getConfig().businessDate });
  if (!prepared.ok) return json(prepared.httpStatus, prepared.error);

  const stream = createUIMessageStream<AppUIMessage>({
    execute: async ({ writer }) => {
      const result = await runCase(prepared.prepared, {
        onStatus: (data) => writer.write({ type: "data-status", data, transient: true }),
      });
      if (result.ok) {
        writer.write({ type: "data-case", data: { caseId: result.caseId, status: result.status } });
      } else {
        writer.write({ type: "error", errorText: result.error.message });
      }
    },
    onError: () => "Nie udało się zapisać sprawy.",
  });
  return createUIMessageStreamResponse({ stream });
}

/** GET /api/cases?limit&cursor returns CaseListRow[], newest first (PRD AC-49). */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw === null ? undefined : Number(limitRaw);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    return json(400, { code: "validation_error", message: "Nieprawidłowy limit" });
  }
  const cursor = url.searchParams.get("cursor") ?? undefined;
  return Response.json(createCaseRepository().listCases({ limit, cursor }));
}
