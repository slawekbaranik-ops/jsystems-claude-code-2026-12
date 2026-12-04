"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DECISIONS, DECISION_LABELS, type Decision, type Route } from "@/shared/enums";
import { CASE_LIMITS, FORM_MESSAGES } from "@/shared/form";
import { casePl } from "@/shared/strings-pl";
import type { ConfirmHandler, OverrideHandler } from "./decision-api";
import { panelStrings } from "./panel-strings";

const SELECT_CLASS =
  "h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";

export interface DecisionActionsProps {
  route: Route;
  decision: Decision | null;
  closed: boolean;
  /** True while the chat is submitted/streaming: the proposal may still change (finding 1). */
  chatBusy?: boolean;
  /** Id of the proposal shown in the panel; sent with the confirm so a stale proposal is rejected. */
  proposalId?: string;
  onConfirm: ConfirmHandler;
  onOverride: OverrideHandler;
}

/** Confirm / override controls (PRD §4.5, AC-44..46). Hidden for a closed case. */
export function DecisionActions({ route, decision, closed, chatBusy = false, proposalId = "", onConfirm, onOverride }: DecisionActionsProps) {
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [newDecision, setNewDecision] = useState<Decision>(decision ?? "accept");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  const canConfirm = route === "auto" && decision !== null && !pending && !chatBusy;

  async function confirm() {
    setPending(true);
    setError(null);
    const result = await onConfirm(proposalId);
    setPending(false);
    if (!result.ok) setError(result.message);
  }

  async function save() {
    if (reason.trim().length < CASE_LIMITS.overrideReasonMin) {
      setError(FORM_MESSAGES.overrideReason);
      return;
    }
    setPending(true);
    setError(null);
    const result = await onOverride(newDecision, reason.trim());
    setPending(false);
    if (!result.ok) setError(result.message);
  }

  if (editing) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="override-decision">{panelStrings.decisionField}</Label>
          <select
            id="override-decision"
            className={SELECT_CLASS}
            value={newDecision}
            onChange={(e) => setNewDecision(e.target.value as Decision)}
          >
            {DECISIONS.map((d) => (
              <option key={d} value={d}>
                {DECISION_LABELS[d]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="override-reason">{panelStrings.reasonField}</Label>
          <Textarea
            id="override-reason"
            rows={3}
            value={reason}
            aria-invalid={error === FORM_MESSAGES.overrideReason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {casePl.save}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setEditing(false);
              setError(null);
              setReason("");
            }}
          >
            {casePl.cancel}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!canConfirm} onClick={() => void confirm()}>
          {casePl.confirm}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setEditing(true)}>
          {casePl.override}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
