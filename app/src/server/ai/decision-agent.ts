import "server-only";
import { streamText, type ModelMessage } from "ai";
import { getConfig } from "@/server/config";
import { getKb } from "@/server/kb/known-issues";
import type { CaseDTO } from "@/shared/case-dto";
import { DECISION_LABELS, ROUTE_LABELS } from "@/shared/enums";
import { DISCLAIMER_PL } from "@/shared/ui-messages";
import { buildCaseContext } from "./case-context";
import { loadPrompt, type PromptName } from "./prompts";
import { llm, openrouterOptions, recordLlmCall } from "./provider";

const MAX_OUTPUT_TOKENS = 4000;

/**
 * `loadPrompt` only types the two image prompts; the decision prompts live next to them.
 * (prompts.ts is outside T15's editable files, hence the cast.)
 */
export const decisionPromptName = (caseType: CaseDTO["caseType"]) =>
  (caseType === "return" ? "decision-return" : "decision-complaint") satisfies PromptName;

/** System instructions: prompt + full policy + product card + case context block (ADR 001 §3.4). */
export function buildInstructions(dto: CaseDTO, promptName: PromptName): { text: string; promptVersion: string } {
  const cfg = getConfig();
  const prompt = loadPrompt(promptName);
  const ctx = buildCaseContext(dto, getKb(), cfg.policiesDir);
  const text = [
    prompt.text,
    "# Polityka (pełny tekst)",
    ctx.policyText,
    "# Karta produktu",
    ctx.cardText ?? "brak karty produktu",
    "# Kontekst sprawy",
    ctx.contextBlock,
  ].join("\n\n");
  return { text, promptVersion: prompt.version };
}

/** First-message generation: explains the code-computed proposal; never decides (ADR 001 §3.4). */
export function streamDecisionAgent(dto: CaseDTO, messages: ModelMessage[]) {
  const { text } = buildInstructions(dto, decisionPromptName(dto.caseType));
  return streamText({
    model: llm(),
    instructions: text,
    messages,
    providerOptions: openrouterOptions({ effort: getConfig().llmReasoningEffortChat }),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onStepEnd: (step) => {
      recordLlmCall(step);
    },
  });
}

export interface FirstMessageCheck {
  hasDecisionLabel: boolean;
  hasDisclaimer: boolean;
}

/** Post-check (ADR 001 §3.4): decision label (or route label when there is no decision) and the disclaimer. */
export function checkFirstMessage(text: string, dto: CaseDTO): FirstMessageCheck {
  const p = dto.currentProposal;
  const label = p.decision !== null ? DECISION_LABELS[p.decision] : ROUTE_LABELS[p.route];
  return { hasDecisionLabel: text.includes(label), hasDisclaimer: text.includes(DISCLAIMER_PL) };
}
