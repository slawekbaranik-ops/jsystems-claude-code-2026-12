"use client";

import { SendIcon } from "lucide-react";
import { useState } from "react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { casePl } from "@/shared/strings-pl";
import { chatStrings } from "./chat-strings";

export interface ChatInputProps {
  /** A reply is being generated (status submitted/streaming). */
  busy: boolean;
  closed: boolean;
  onSend: (text: string) => void;
}

export function ChatInput({ busy, closed, onSend }: ChatInputProps) {
  const [text, setText] = useState("");
  const disabled = busy || closed;

  function submit() {
    const trimmed = text.trim();
    if (disabled || trimmed.length === 0) return;
    onSend(trimmed);
    setText("");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          aria-label={chatStrings.inputLabel}
          rows={2}
          value={closed ? "" : text}
          placeholder={closed ? undefined : chatStrings.inputPlaceholder}
          disabled={closed}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <InputGroupAddon align="block-end">
          {closed ? <span className="text-sm text-muted-foreground">{casePl.closed}</span> : null}
          <InputGroupButton type="submit" variant="default" size="sm" className="ml-auto" disabled={disabled}>
            <SendIcon />
            {casePl.send}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
