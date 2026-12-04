"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { CaseChat } from "@/components/chat/CaseChat";
import type { CaseDTO } from "@/shared/case-dto";
import { casePl } from "@/shared/strings-pl";
import type { AppDataTypes } from "@/shared/ui-messages";
import { DecisionPanel } from "./DecisionPanel";
import { postDecision, type ActionResult } from "./decision-api";
import { applyProposalEvent, type ProposalState } from "./proposal-state";

/**
 * Client wrapper that keeps chat and panel in sync (ADR 004 §3.4): a `data-proposal` event from
 * the chat updates the panel proposal; confirm/override refresh the server data (closed state).
 */
export function CaseWorkspace({ dto }: { dto: CaseDTO }) {
  const router = useRouter();
  const [state, setState] = useState<ProposalState>({
    current: dto.currentProposal,
    history: dto.supersededProposals,
  });
  const [chatBusy, setChatBusy] = useState(false);
  const closed = dto.status === "closed" || dto.finalDecision !== null;

  const onProposal = useCallback(
    (data: AppDataTypes["proposal"]) => setState((s) => applyProposalEvent(s, data, new Date().toISOString())),
    [],
  );

  function finish(result: ActionResult): ActionResult {
    if (result.ok) {
      toast.success(casePl.decisionSaved);
      router.refresh();
    } else if (result.code === "proposal_changed") {
      router.refresh();
    }
    return result;
  }

  return (
    <div className="grid gap-6 xl:h-[calc(100vh-11rem)] xl:grid-cols-[2fr_1fr]">
      <section className="h-[640px] min-h-0 xl:col-start-1 xl:row-start-1 xl:h-auto" aria-label="Czat">
        <CaseChat caseId={dto.id} initialMessages={dto.messages} closed={closed} onProposal={onProposal} onBusyChange={setChatBusy} />
      </section>
      <aside
        className="order-first rounded-xl border border-border p-4 xl:order-none xl:col-start-2 xl:row-start-1 xl:overflow-y-auto"
        aria-label="Panel decyzji"
      >
        <DecisionPanel
          dto={dto}
          proposal={state.current}
          history={state.history}
          chatBusy={chatBusy}
          onConfirm={async (proposalId) => finish(await postDecision(dto.id, { action: "confirm", proposalId }))}
          onOverride={async (decision, reason) =>
            finish(await postDecision(dto.id, { action: "override", decision, reason }))
          }
        />
      </aside>
    </div>
  );
}
