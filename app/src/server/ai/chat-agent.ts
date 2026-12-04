import "server-only";
import { isStepCount, streamText, type ModelMessage } from "ai";
import { getConfig } from "@/server/config";
import type { CaseDTO } from "@/shared/case-dto";
import { buildInstructions } from "./decision-agent";

import { llm, openrouterOptions, recordLlmCall } from "./provider";
import type { ChatTools } from "./tools";

const MAX_OUTPUT_TOKENS = 4000;

/** Case chat (ADR 001 §3.5): same context as the first message, plus tools and the persisted conversation. */
export function streamChatAgent(args: { dto: CaseDTO; messages: ModelMessage[]; tools: ChatTools }) {
  const { text } = buildInstructions(args.dto, "chat");
  return streamText({
    model: llm(),
    instructions: text,
    messages: args.messages,
    tools: args.tools,
    stopWhen: isStepCount(5),
    providerOptions: openrouterOptions({ effort: getConfig().llmReasoningEffortChat }),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onStepEnd: (step) => {
      recordLlmCall(step);
    },
  });
}
