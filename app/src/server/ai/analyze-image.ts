import "server-only";
import { generateText, Output } from "ai";
import { getConfig } from "@/server/config";
import { complaintFindingsSchema, returnFindingsSchema, type ImageFindings } from "@/shared/image-findings";
import { llm, openrouterOptions, recordLlmCall } from "./provider";
import { loadPrompt } from "./prompts";
import { REASON_CATEGORY_LABELS, type ReasonCategory } from "@/shared/enums";

export type AnalyzeImageInput = {
  jpeg: Buffer;
  caseType: "complaint" | "return";
  reasonCategory: ReasonCategory;
  /** Overrides `LLM_MODEL` (used by the real-failure test). */
  modelId?: string;
};

export type AnalyzeImageResult =
  | {
      ok: true;
      findings: ImageFindings;
      modelId: string;
      promptVersion: string;
      costUsd: number | null;
      latencyMs: number;
    }
  | { ok: false; code: "image_analysis_failed"; messagePl: string };

const FAILED: AnalyzeImageResult = {
  ok: false,
  code: "image_analysis_failed",
  messagePl: "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.",
};

const TIMEOUT_MS = 45_000;
const MAX_OUTPUT_TOKENS = 2000;
const ATTEMPTS = 2; // one retry (timeout, 5xx, schema failure)

/** Analyzes a compressed JPEG with the vision model. The customer's description is never sent (ADR 001 §3.3). */
export async function analyzeImage(input: AnalyzeImageInput): Promise<AnalyzeImageResult> {
  try {
    const cfg = getConfig();
    const prompt = loadPrompt(input.caseType === "complaint" ? "image-complaint" : "image-return");
    const caseLabel = input.caseType === "complaint" ? "Reklamacja" : "Zwrot";
    const text = `${caseLabel}, kategoria przyczyny: ${REASON_CATEGORY_LABELS[input.reasonCategory]}. Oceń zdjęcie zgodnie z instrukcją.`;
    const schema = input.caseType === "complaint" ? complaintFindingsSchema : returnFindingsSchema;

    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const started = Date.now();
      try {
        const result = await generateText({
          model: llm(input.modelId),
          output: Output.object({ schema }),
          instructions: prompt.text,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text },
                { type: "file", mediaType: "image/jpeg", data: input.jpeg },
              ],
            },
          ],
          providerOptions: openrouterOptions({ effort: cfg.llmReasoningEffortVision, structured: true }),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const costUsd = recordLlmCall(result);
        const output = result.output;
        const findings: ImageFindings =
          input.caseType === "complaint"
            ? { caseType: "complaint", findings: complaintFindingsSchema.parse(output) }
            : { caseType: "return", findings: returnFindingsSchema.parse(output) };
        return {
          ok: true,
          findings,
          modelId: result.response?.modelId || input.modelId || cfg.llmModel,
          promptVersion: prompt.version,
          costUsd,
          latencyMs: Date.now() - started,
        };
      } catch (err) {
        if (attempt === ATTEMPTS || !isRetryable(err)) break;
      }
    }
  } catch {
    // fall through: never throw
  }
  return FAILED;
}

function isRetryable(err: unknown): boolean {
  const s = (err as { statusCode?: number } | null)?.statusCode;
  if (typeof s === "number") return s >= 500 || s === 408 || s === 429;
  return true; // timeout / network / schema-parse failures
}
