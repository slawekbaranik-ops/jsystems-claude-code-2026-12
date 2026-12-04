import type { Proposal } from "@/shared/proposal";
import type { AppDataTypes } from "@/shared/ui-messages";

export interface ProposalState {
  current: Proposal;
  history: Proposal[];
}

/**
 * A `data-proposal` stream event replaces the current proposal and moves the previous one to
 * history (PRD AC-42). An event for the proposal that is already current is ignored.
 */
export function applyProposalEvent(
  state: ProposalState,
  data: AppDataTypes["proposal"],
  nowIso: string,
): ProposalState {
  if (data.proposalId === state.current.id || state.history.some((p) => p.id === data.proposalId)) return state;
  const previous: Proposal = { ...state.current, supersededAt: nowIso };
  const next: Proposal = {
    id: data.proposalId,
    seq: state.current.seq + 1,
    source: "chat_update",
    decision: data.decision,
    route: data.route,
    reasonCodes: data.reasonCodes,
    hardRule: false,
    requestedByAgent: data.decision,
    createdAt: nowIso,
    supersededAt: null,
  };
  return { current: next, history: [previous, ...state.history] };
}
