"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useMemo, useRef } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { casePl } from "@/shared/strings-pl";
import { KICKOFF_TEXT, type AppDataTypes, type AppUIMessage } from "@/shared/ui-messages";
import { ChatInput } from "./ChatInput";
import { chatStrings } from "./chat-strings";
import { MessageParts, visibleMessages } from "./MessageParts";

export interface CaseChatProps {
  caseId: string;
  initialMessages: AppUIMessage[];
  closed: boolean;
  onProposal: (data: AppDataTypes["proposal"]) => void;
  /** Reports whether a chat turn is submitted/streaming. */
  onBusyChange?: (busy: boolean) => void;
}

function TypingIndicator() {
  return (
    <div className="flex items-center gap-1 px-1 text-sm text-muted-foreground" role="status">
      <span className="sr-only">{chatStrings.typing}</span>
      <span aria-hidden="true" className="flex gap-1">
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:150ms]" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:300ms]" />
      </span>
    </div>
  );
}

/** Streaming chat of one case (ADR 004 §3.4). The hidden kickoff turn starts the first analysis. */
export function CaseChat({ caseId, initialMessages, closed, onProposal, onBusyChange }: CaseChatProps) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport<AppUIMessage>({
        api: `/api/cases/${caseId}/chat`,
        prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }),
      }),
    [caseId],
  );
  const { messages, sendMessage, regenerate, status, error } = useChat<AppUIMessage>({
    id: caseId,
    messages: initialMessages,
    transport,
    onData: (part) => {
      if (part.type === "data-proposal") onProposal(part.data);
    },
  });

  const kickedOff = useRef(false);
  const hasAssistant = initialMessages.some((m) => m.role === "assistant");
  useEffect(() => {
    if (closed || hasAssistant) return;
    // useChat calls chat.stop() in its effect cleanup, which in React strict mode would abort a
    // kickoff sent synchronously from the first effect run. A zero-delay timer that the cleanup
    // clears sends it exactly once, from the effect run that survives; the ref is a second guard.
    const timer = setTimeout(() => {
      if (kickedOff.current) return;
      kickedOff.current = true;
      void sendMessage({ text: KICKOFF_TEXT, metadata: { kind: "kickoff", createdAt: new Date().toISOString() } });
    }, 0);
    return () => clearTimeout(timer);
  }, [closed, hasAssistant, sendMessage]);

  const busy = status === "submitted" || status === "streaming";
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const shown = visibleMessages(messages);
  const lastIndex = shown.length - 1;
  const lastIsUser = shown.at(-1)?.role === "user";

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-3">
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller>
          <MessageScrollerViewport aria-label={chatStrings.logLabel}>
            <MessageScrollerContent aria-live="polite" className="p-1">
              {shown.map((m, i) =>
                m.role === "user" ? (
                  <MessageScrollerItem key={m.id} messageId={m.id}>
                    <Message align="end">
                      <MessageContent>
                        <Bubble variant="tinted" align="end">
                          <BubbleContent>
                            {m.parts.map((p, j) => (p.type === "text" ? <span key={j}>{p.text}</span> : null))}
                          </BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ) : (
                  <MessageScrollerItem key={m.id} messageId={m.id}>
                    <Message>
                      <MessageContent>
                        <Bubble variant="ghost">
                          <BubbleContent>
                            <MessageParts message={m} streaming={busy && i === lastIndex} />
                          </BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ),
              )}
              {busy && (lastIsUser || shown.length === 0) ? <TypingIndicator /> : null}
              {error ? (
                <div
                  role="alert"
                  className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm"
                >
                  <p className="text-destructive">{casePl.agentError}</p>
                  <Button type="button" variant="outline" onClick={() => void regenerate()}>
                    {casePl.retry}
                  </Button>
                </div>
              ) : null}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton>
            <span className="sr-only">{chatStrings.scrollToEnd}</span>
          </MessageScrollerButton>
        </MessageScroller>
      </MessageScrollerProvider>
      <ChatInput
        busy={busy}
        closed={closed}
        onSend={(text) =>
          void sendMessage({ text, metadata: { kind: "normal", createdAt: new Date().toISOString() } })
        }
      />
    </div>
  );
}
