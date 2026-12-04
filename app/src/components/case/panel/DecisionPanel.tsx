"use client";

import { CheckIcon, ChevronRightIcon, CircleHelpIcon, MinusCircleIcon, XCircleIcon, XIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { CaseDTO } from "@/shared/case-dto";
import {
  CASE_TYPE_LABELS,
  DECISION_LABELS,
  DECISION_SOURCE_LABELS,
  JEV_NEXT_STEP_LABELS,
  JEV_QUESTION_LABELS,
  ROUTE_LABELS,
  RULE_CODE_LABELS,
  RULE_STATUS_LABELS,
  reasonCodeLabel,
  type Route,
  type RuleStatus,
} from "@/shared/enums";
import type { EvaluatedJudgment } from "@/shared/jev";
import type { Proposal } from "@/shared/proposal";
import { casePl } from "@/shared/strings-pl";
import { formatCreatedAt } from "@/components/case/list/CaseList";
import { DecisionActions } from "./DecisionActions";
import type { ConfirmHandler, OverrideHandler } from "./decision-api";
import { panelStrings } from "./panel-strings";

export interface DecisionPanelProps {
  dto: CaseDTO;
  proposal: Proposal;
  history: Proposal[];
  /** True while the chat is submitted/streaming (confirm stays disabled). */
  chatBusy?: boolean;
  onConfirm: ConfirmHandler;
  onOverride: OverrideHandler;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

const RULE_ICON: Record<RuleStatus, { icon: typeof CheckIcon; className: string }> = {
  pass: { icon: CheckIcon, className: "text-success" },
  fail: { icon: XCircleIcon, className: "text-destructive" },
  not_verified: { icon: CircleHelpIcon, className: "text-muted-foreground" },
  not_applicable: { icon: MinusCircleIcon, className: "text-muted-foreground" },
};

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function judgmentValue(j: EvaluatedJudgment): string {
  const percent = pct(j.displayPercent ?? j.probability);
  if (j.type === "noul") {
    if (j.value === "refused") return panelStrings.refused;
    const label =
      j.value === "yes" ? panelStrings.yes : j.value === "no" ? panelStrings.no : panelStrings.uncertain;
    return `${label} ${percent}`;
  }
  if (j.value === "refused") return panelStrings.refused;
  const label =
    (j.value === "uncertain" ? panelStrings.uncertain : undefined) ??
    (DECISION_LABELS as Record<string, string>)[j.value] ??
    (JEV_NEXT_STEP_LABELS as Record<string, string>)[j.value] ??
    j.value;
  return `${label} ${percent}`;
}

function thresholdText(j: EvaluatedJudgment): string {
  const t = j.threshold;
  if ("yesMin" in t) {
    return `${panelStrings.threshold}: ${panelStrings.yes} ≥ ${pct(t.yesMin)}, ${panelStrings.no} ≤ ${pct(t.noMax)}`;
  }
  return `${panelStrings.threshold}: ≥ ${pct(t.minTop)}`;
}

function RouteBadge({ route }: { route: Route }) {
  const cls =
    route === "auto"
      ? "bg-primary text-primary-foreground"
      : route === "human"
        ? "bg-warning-soft text-warning"
        : "bg-info-soft text-info";
  return <Badge className={cn("h-6 px-3 text-sm", cls)}>{ROUTE_LABELS[route]}</Badge>;
}

function ProposalBlock({ proposal }: { proposal: Proposal }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-lg font-bold">
        {proposal.decision ? DECISION_LABELS[proposal.decision] : panelStrings.noDecision}
      </p>
      <div>
        <RouteBadge route={proposal.route} />
      </div>
      {proposal.reasonCodes.length > 0 ? (
        <ul className="list-disc pl-5 text-sm">
          {proposal.reasonCodes.map((code) => (
            <li key={code}>{reasonCodeLabel(code)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function PhotoThumb({ dto }: { dto: CaseDTO }) {
  return (
    <Dialog>
      <DialogTrigger
        aria-label={panelStrings.photoOpen}
        className="size-20 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Image
          src={dto.photoUrl}
          alt={panelStrings.photoAlt}
          width={80}
          height={80}
          unoptimized
          className="size-full object-cover"
        />
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="sm:max-w-3xl">
        <DialogTitle>{panelStrings.photo}</DialogTitle>
        <Image
          src={dto.photoUrl}
          alt={panelStrings.photoAlt}
          width={1200}
          height={900}
          unoptimized
          className="max-h-[75vh] w-full rounded-lg object-contain"
        />
        <DialogClose render={<Button variant="outline" className="self-end" />}>
          <XIcon />
          {panelStrings.close}
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function Header({ dto }: { dto: CaseDTO }) {
  const description = dto.imageAnalysis.findings.findings.description_pl;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex gap-3">
        <PhotoThumb dto={dto} />
        <dl className="grid min-w-0 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{panelStrings.caseType}</dt>
          <dd className="font-medium">{CASE_TYPE_LABELS[dto.caseType]}</dd>
          <dt className="text-muted-foreground">{panelStrings.product}</dt>
          <dd className="font-medium wrap-break-word">{dto.product.name}</dd>
          <dt className="text-muted-foreground">{panelStrings.order}</dt>
          <dd className="font-medium">{dto.order ? dto.order.id : panelStrings.noOrder}</dd>
        </dl>
      </div>
      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-sm font-medium text-brand outline-none focus-visible:underline">
          <ChevronRightIcon className="size-4 transition-transform group-data-[panel-open]:rotate-90" />
          {panelStrings.imageDescription}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <p className="pt-2 text-sm">{description}</p>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

function FinalDecisionBlock({ dto }: { dto: CaseDTO }) {
  const f = dto.finalDecision;
  if (!f) return null;
  return (
    <Section title={panelStrings.finalDecision}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{panelStrings.decisionLabel}</dt>
        <dd className="font-bold">{DECISION_LABELS[f.decision]}</dd>
        <dt className="text-muted-foreground">{panelStrings.source}</dt>
        <dd>{DECISION_SOURCE_LABELS[f.decisionSource]}</dd>
        {f.overrideReason ? (
          <>
            <dt className="text-muted-foreground">{panelStrings.overrideReason}</dt>
            <dd className="wrap-break-word">{f.overrideReason}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{panelStrings.decidedAt}</dt>
        <dd>{formatCreatedAt(f.decidedAt)}</dd>
      </dl>
    </Section>
  );
}

/** Decision panel (PRD §9.3): header, rules, Jev, proposal, warnings, actions or final decision. */
export function DecisionPanel({ dto, proposal, history, chatBusy = false, onConfirm, onOverride }: DecisionPanelProps) {
  const closed = dto.finalDecision !== null || dto.status === "closed";
  // CaseService stores every form-vs-order mismatch as a Polish warning too (T14), so warnings alone are complete.
  const warnings = dto.warnings;
  return (
    <div className="flex flex-col gap-6" data-testid="decision-panel">
      <Header dto={dto} />

      <Section title={casePl.rules}>
        <ul className="flex flex-col gap-1.5">
          {dto.rules.map((rule) => {
            const { icon: Icon, className } = RULE_ICON[rule.status];
            return (
              <li key={rule.code} className="flex items-start gap-2 text-sm">
                <Icon className={cn("mt-0.5 size-4 shrink-0", className)} aria-hidden="true" />
                <span className="sr-only">{RULE_STATUS_LABELS[rule.status]}:</span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{RULE_CODE_LABELS[rule.code]}</span>
                  <span className="text-muted-foreground">{rule.summaryPl}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={casePl.jev}>
        {dto.jev.status === "unavailable" ? (
          <p className="text-sm text-muted-foreground">{casePl.jevUnavailable}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {dto.jev.judgments.map((j) => (
              <li key={j.questionKey} className="flex flex-col text-sm">
                <span className="text-muted-foreground">{JEV_QUESTION_LABELS[j.questionKey]}</span>
                <span className="flex items-center gap-2">
                  <span className="font-medium">{judgmentValue(j)}</span>
                  {j.passed ? (
                    <CheckIcon className="size-4 text-success" aria-label={panelStrings.passed} />
                  ) : (
                    <XCircleIcon className="size-4 text-destructive" aria-label={panelStrings.notPassed} />
                  )}
                </span>
                <span className="text-xs text-muted-foreground">{thresholdText(j)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={casePl.proposal}>
        <ProposalBlock proposal={proposal} />
        {warnings.length > 0 ? (
          <div className="rounded-lg bg-warning-soft p-3 text-sm" role="note">
            <p className="font-medium text-warning">{panelStrings.warnings}</p>
            <ul className="list-disc pl-5">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {history.length > 0 ? (
          <Collapsible>
            <CollapsibleTrigger className="group flex items-center gap-1 text-sm font-medium text-brand outline-none focus-visible:underline">
              <ChevronRightIcon className="size-4 transition-transform group-data-[panel-open]:rotate-90" />
              {`${panelStrings.previousProposals} (${history.length})`}
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-3 pt-2">
              {history.map((p) => (
                <div key={p.id} className="rounded-lg border border-border p-3 opacity-80">
                  <ProposalBlock proposal={p} />
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </Section>

      {closed ? (
        <FinalDecisionBlock dto={dto} />
      ) : (
        <DecisionActions
          route={proposal.route}
          decision={proposal.decision}
          closed={false}
          chatBusy={chatBusy}
          proposalId={proposal.id}
          onConfirm={onConfirm}
          onOverride={onOverride}
        />
      )}
    </div>
  );
}
