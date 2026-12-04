import { apiErrorSchema } from "@/shared/api";
import type { Decision } from "@/shared/enums";
import type { DecisionRequest } from "@/shared/form";
import { panelStrings } from "./panel-strings";

export type ActionResult = { ok: true } | { ok: false; message: string };

/** POST /api/cases/{id}/decision. Returns the server's Polish error message on failure. */
export async function postDecision(caseId: string, body: DecisionRequest): Promise<ActionResult> {
  try {
    const res = await fetch(`/api/cases/${caseId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
    return { ok: false, message: parsed.success ? parsed.data.error.message : panelStrings.saveError };
  } catch {
    return { ok: false, message: panelStrings.saveError };
  }
}

export type OverrideHandler = (decision: Decision, reason: string) => Promise<ActionResult>;
export type ConfirmHandler = () => Promise<ActionResult>;
