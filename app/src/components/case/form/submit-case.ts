import { parseJsonEventStream, uiMessageChunkSchema } from "ai";
import { apiErrorSchema } from "@/shared/api";
import { orderLookupViewSchema, type OrderLookupView } from "@/shared/order";
import { dataPartSchemas } from "@/shared/ui-messages";
import { formPl } from "@/shared/strings-pl";

export type StepKey = "image" | "rules" | "jev" | "saving";

export type SubmitResult =
  | { ok: true; caseId: string }
  | { ok: false; message: string; fields?: Record<string, string> };

export type OnStep = (step: StepKey) => void;

const FAILED: SubmitResult = { ok: false, message: formPl.errorBanner };

/**
 * Reads the UI message stream of POST /api/cases (ADR 001 §9). The chunks are iterated directly
 * because transient `data-status` parts never reach `readUIMessageStream`.
 * Steps `image`, `rules`, `jev` are reported as they start; `saving` ("Uzasadnienie") is reported
 * when `data-case` arrives.
 */
export async function readCaseStream(
  stream: ReadableStream<Uint8Array>,
  onStep: OnStep,
): Promise<SubmitResult> {
  const chunks = parseJsonEventStream({ stream, schema: uiMessageChunkSchema });
  const reader = chunks.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return FAILED;
      if (!value.success) return FAILED;
      const chunk = value.value;
      if (chunk.type === "error") return FAILED;
      if (chunk.type === "data-status") {
        const parsed = dataPartSchemas.status.safeParse(chunk.data);
        if (!parsed.success) continue;
        if (parsed.data.state === "error") return FAILED;
        if (parsed.data.state === "running" && parsed.data.step !== "saving") onStep(parsed.data.step);
      } else if (chunk.type === "data-case") {
        const parsed = dataPartSchemas.case.safeParse(chunk.data);
        if (!parsed.success) return FAILED;
        onStep("saving");
        return { ok: true, caseId: parsed.data.caseId };
      }
    }
  } catch {
    return FAILED;
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** Real implementation of `submitCase`: multipart POST, then the stream or a JSON `ApiError`. */
export async function submitCase(fd: FormData, onStep: OnStep): Promise<SubmitResult> {
  let res: Response;
  try {
    res = await fetch("/api/cases", { method: "POST", body: fd });
  } catch {
    return FAILED;
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    const parsed = apiErrorSchema.safeParse(body);
    if (!parsed.success || res.status === 502) return FAILED;
    const { message, fields } = parsed.data.error;
    return { ok: false, message, ...(fields ? { fields } : {}) };
  }
  return readCaseStream(res.body, onStep);
}

/** Real implementation of `lookupOrder`: null for 404, throws for other failures. */
export async function lookupOrder(orderNumber: string): Promise<OrderLookupView | null> {
  const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`order lookup failed: ${res.status}`);
  return orderLookupViewSchema.parse(await res.json());
}
