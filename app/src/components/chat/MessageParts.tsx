import { LoaderCircleIcon } from "lucide-react";
import { Streamdown } from "streamdown";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { casePl } from "@/shared/strings-pl";
import type { AppUIMessage } from "@/shared/ui-messages";

type Part = AppUIMessage["parts"][number];

/** Model text is untrusted: no images (no remote fetch, no data: URLs), links only https: (T21 finding 4). */
const safeUrl = (url: string): string | null => (/^https:\/\//i.test(url) ? url : null);

const TOOL_LABELS = casePl.tools as Record<string, string>;

/** Messages shown in the log: the hidden kickoff turn is filtered out. */
export function visibleMessages(messages: AppUIMessage[]): AppUIMessage[] {
  return messages.filter((m) => m.metadata?.kind !== "kickoff");
}

function ToolLine({ name, done }: { name: string; done: boolean }) {
  return (
    <Trace>
      <TraceLine data-tool-state={done ? "done" : "running"} status={done ? undefined : "running"}>
        <TraceTitle>{TOOL_LABELS[name]}</TraceTitle>
        {done ? <span aria-hidden="true">✓</span> : <TraceIcon><LoaderCircleIcon className="animate-spin" /></TraceIcon>}
      </TraceLine>
    </Trace>
  );
}

function renderPart(part: Part, index: number, streaming: boolean) {
  if (part.type === "text") {
    if (part.text.length === 0) return null;
    return (
      <Streamdown
        key={index}
        disallowedElements={["img"]}
        urlTransform={safeUrl}
        isAnimating={streaming && part.state === "streaming"}>
        {part.text}
      </Streamdown>
    );
  }
  if (part.type.startsWith("tool-")) {
    const name = part.type.slice("tool-".length);
    if (!(name in TOOL_LABELS)) return null;
    const state = (part as { state?: string }).state;
    const done = state === "output-available" || state === "output-error";
    return <ToolLine key={index} name={name} done={done} />;
  }
  // data-proposal goes to the panel, reasoning is never shown, anything else is ignored.
  return null;
}

/** Part switch of one chat message (ADR 004 §3.4). Pure: renders data, no side effects. */
export function MessageParts({ message, streaming = false }: { message: AppUIMessage; streaming?: boolean }) {
  return <>{message.parts.map((part, i) => renderPart(part, i, streaming))}</>;
}
