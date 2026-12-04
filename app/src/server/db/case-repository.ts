import "server-only";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { caseDtoSchema, finalDecisionSchema, type CaseDTO, type CaseListRow, type FinalDecision } from "@/shared/case-dto";
import {
  JEV_QUESTION_KEYS,
  type CaseStatus,
  type CaseType,
  type Decision,
  type EquipmentCategory,
  type ReasonCategory,
} from "@/shared/enums";
import { caseFormValuesSchema, type CaseFormValues, type DecisionRequest } from "@/shared/form";
import { imageFindingsSchema, type ImageFindings } from "@/shared/image-findings";
import { evaluatedJudgmentSchema, type EvaluatedJudgment } from "@/shared/jev";
import { mismatchSchema, type Mismatch } from "@/shared/order";
import { proposalSchema, type Proposal, type RoutingResult } from "@/shared/proposal";
import { ruleResultSchema, type RuleResult } from "@/shared/rules";
import type { AppUIMessage } from "@/shared/ui-messages";
import { getAppReader, getWriter } from "./connections";
import { createReferenceQueries } from "./reference-queries";

export type RepositoryErrorCode =
  | "case_closed"
  | "already_decided"
  | "confirm_not_allowed"
  | "reason_required"
  | "case_not_found"
  | "proposal_changed";

const ERROR_MESSAGES: Record<RepositoryErrorCode, string> = {
  case_closed: "Sprawa jest już zamknięta",
  already_decided: "Dla tej sprawy zapisano już decyzję",
  confirm_not_allowed: "Tej propozycji nie można zatwierdzić – wymaga decyzji człowieka",
  reason_required: "Podaj powód zmiany decyzji (min. 10 znaków)",
  case_not_found: "Nie znaleziono sprawy",
  proposal_changed: "Propozycja zmieniła się – odśwież sprawę i sprawdź nową propozycję.",
};

export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;
  constructor(code: RepositoryErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = "RepositoryError";
    this.code = code;
  }
}

export type JevBundle =
  | {
      status: "ok";
      request: {
        modelRequested: string;
        modelSnapshot: string;
        requestId: string | null;
        cost: number | null;
        latencyMs: number | null;
        state?: unknown;
      };
      judgments: EvaluatedJudgment[];
    }
  | { status: "unavailable"; modelRequested: string; errorCode: string };

/** Everything `createCase` stores in one transaction. */
export interface CreateCaseBundle {
  id?: string;
  /** ISO timestamp; defaults to now. */
  createdAt?: string;
  businessDate: string;
  caseType: CaseType;
  orderId: number | null;
  productId: number | null;
  customerId: number | null;
  reasonCategory: ReasonCategory;
  equipmentCategory: EquipmentCategory;
  modelText: string;
  purchaseDate: string;
  description: string;
  form: CaseFormValues;
  mismatches: Mismatch[];
  imagePath: string;
  imageWidth: number;
  imageHeight: number;
  warnings: string[];
  imageAnalysis: {
    modelId: string;
    promptVersion: string;
    findings: ImageFindings;
    cost: number | null;
    latencyMs: number | null;
  };
  rules: RuleResult[];
  jev: JevBundle;
  proposal: RoutingResult;
}

export interface CaseRepository {
  createCase(bundle: CreateCaseBundle): string;
  appendMessages(caseId: string, messages: AppUIMessage[]): void;
  /** Kickoff turn: persists only when no assistant message exists yet (checked in the writer transaction). Returns whether it persisted. */
  appendMessagesIfNoAssistant(caseId: string, messages: AppUIMessage[]): boolean;
  addProposal(
    caseId: string,
    routing: RoutingResult,
    source: Proposal["source"],
    requestedByAgent: Decision | null,
  ): string;
  finalize(caseId: string, request: DecisionRequest): FinalDecision;
  getCaseDTO(caseId: string): CaseDTO | null;
  listCases(options?: { limit?: number; cursor?: string }): CaseListRow[];
}

type Row = Record<string, unknown>;

function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

const json = (v: unknown): string => JSON.stringify(v);
const bool = (v: boolean): number => (v ? 1 : 0);
const parseJson = <T extends z.ZodType>(schema: T, text: unknown): z.infer<T> => schema.parse(JSON.parse(String(text)));

const ruleEnvelopeSchema = z.object({ values: ruleResultSchema.shape.values, summaryPl: z.string() });
const thresholdEnvelopeSchema = z.object({
  threshold: evaluatedJudgmentSchema.shape.threshold,
  probability: z.number().nullable(),
  displayPercent: z.number().nullable(),
  used: z.boolean(),
});
const probabilitiesSchema = z.record(z.string(), z.number());

export function createCaseRepository(dataDir?: string): CaseRepository {
  const writer = (): DatabaseSync => getWriter(dataDir);
  const reader = (): DatabaseSync => getAppReader(dataDir);
  const refs = createReferenceQueries(dataDir);
  const now = () => new Date().toISOString();

  function insertProposal(
    db: DatabaseSync,
    caseId: string,
    seq: number,
    routing: RoutingResult,
    source: Proposal["source"],
    requestedByAgent: Decision | null,
    createdAt: string,
  ): string {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO proposals (id, case_id, seq, decision, route, reason_codes_json, hard_rule, source,
                              requested_by_agent, created_at, superseded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(id, caseId, seq, routing.decision, routing.route, json(routing.reasonCodes), bool(routing.hardRule), source, requestedByAgent, createdAt);
    return id;
  }

  function createCase(b: CreateCaseBundle): string {
    const db = writer();
    const id = b.id ?? randomUUID();
    const createdAt = b.createdAt ?? now();
    return inTransaction(db, () => {
      db.prepare(
        `INSERT INTO cases (id, created_at, business_date, case_type, order_id, product_id, customer_id, reason_category,
                            equipment_category, model_text, purchase_date, description, form_json, mismatches_json,
                            image_path, image_width, image_height, status, jev_status, warnings_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      ).run(
        id, createdAt, b.businessDate, b.caseType, b.orderId, b.productId, b.customerId, b.reasonCategory,
        b.equipmentCategory, b.modelText, b.purchaseDate, b.description, json(b.form), json(b.mismatches),
        b.imagePath, b.imageWidth, b.imageHeight, b.jev.status, json(b.warnings),
      );
      db.prepare(
        `INSERT INTO image_analyses (case_id, model_id, prompt_version, findings_json, cost, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, b.imageAnalysis.modelId, b.imageAnalysis.promptVersion, json(b.imageAnalysis.findings), b.imageAnalysis.cost, b.imageAnalysis.latencyMs, createdAt);

      const insertRule = db.prepare("INSERT INTO rule_results (case_id, rule_code, status, values_json) VALUES (?, ?, ?, ?)");
      for (const r of b.rules) insertRule.run(id, r.code, r.status, json({ values: r.values, summaryPl: r.summaryPl }));

      if (b.jev.status === "ok") {
        const { request } = b.jev;
        db.prepare(
          `INSERT INTO jev_requests (case_id, model_requested, model_snapshot, request_id, cost, latency_ms, state_json, error_code)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
        ).run(id, request.modelRequested, request.modelSnapshot, request.requestId, request.cost, request.latencyMs, request.state === undefined ? null : json(request.state));
        const insertJudgment = db.prepare(
          `INSERT INTO jev_judgments (case_id, question_key, type, value, p_yes, probabilities_json, confidence,
                                      threshold_json, passed, refusal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const j of b.jev.judgments) {
          insertJudgment.run(
            id, j.questionKey, j.type, j.value, j.pYes, j.probabilities === null ? null : json(j.probabilities),
            j.confidence,
            json({ threshold: j.threshold, probability: j.probability, displayPercent: j.displayPercent, used: j.used }),
            bool(j.passed), j.refusal,
          );
        }
      } else {
        db.prepare(
          `INSERT INTO jev_requests (case_id, model_requested, model_snapshot, request_id, cost, latency_ms, state_json, error_code)
           VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, ?)`,
        ).run(id, b.jev.modelRequested, b.jev.errorCode);
      }

      insertProposal(db, id, 1, b.proposal, "initial", null, createdAt);
      return id;
    });
  }

  function requireCase(db: DatabaseSync, caseId: string): { status: CaseStatus } {
    const row = db.prepare("SELECT status FROM cases WHERE id = ?").get(caseId) as { status: CaseStatus } | undefined;
    if (!row) throw new RepositoryError("case_not_found");
    return row;
  }

  function appendMessages(caseId: string, messages: AppUIMessage[]): void {
    appendMessagesWhen(caseId, messages, false);
  }

  function appendMessagesIfNoAssistant(caseId: string, messages: AppUIMessage[]): boolean {
    return appendMessagesWhen(caseId, messages, true);
  }

  function appendMessagesWhen(caseId: string, messages: AppUIMessage[], onlyIfNoAssistant: boolean): boolean {
    const db = writer();
    return inTransaction(db, () => {
      requireCase(db, caseId);
      if (
        onlyIfNoAssistant &&
        db.prepare("SELECT 1 AS x FROM chat_messages WHERE case_id = ? AND role = 'assistant' LIMIT 1").get(caseId)
      ) {
        return false;
      }
      const exists = db.prepare("SELECT 1 AS x FROM chat_messages WHERE case_id = ? AND id = ?");
      const maxSeq = db.prepare("SELECT COALESCE(MAX(seq), 0) AS m FROM chat_messages WHERE case_id = ?");
      const insert = db.prepare(
        "INSERT INTO chat_messages (id, case_id, seq, role, kind, ui_message_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      for (const m of messages) {
        if (exists.get(caseId, m.id)) continue;
        const seq = (maxSeq.get(caseId) as { m: number }).m + 1;
        insert.run(m.id, caseId, seq, m.role, m.metadata?.kind ?? "normal", json(m), m.metadata?.createdAt ?? now());
      }
      return true;
    });
  }

  function addProposal(
    caseId: string,
    routing: RoutingResult,
    source: Proposal["source"],
    requestedByAgent: Decision | null,
  ): string {
    const db = writer();
    return inTransaction(db, () => {
      if (requireCase(db, caseId).status === "closed") throw new RepositoryError("case_closed");
      const at = now();
      db.prepare("UPDATE proposals SET superseded_at = ? WHERE case_id = ? AND superseded_at IS NULL").run(at, caseId);
      const { m } = db.prepare("SELECT COALESCE(MAX(seq), 0) AS m FROM proposals WHERE case_id = ?").get(caseId) as { m: number };
      return insertProposal(db, caseId, m + 1, routing, source, requestedByAgent, at);
    });
  }

  function finalize(caseId: string, request: DecisionRequest): FinalDecision {
    const db = writer();
    return inTransaction(db, () => {
      const { status } = requireCase(db, caseId);
      const decided = db.prepare("SELECT 1 AS x FROM final_decisions WHERE case_id = ?").get(caseId);
      if (decided || status === "closed") throw new RepositoryError("already_decided");
      const proposal = db
        .prepare("SELECT id, decision, route FROM proposals WHERE case_id = ? AND superseded_at IS NULL ORDER BY seq DESC LIMIT 1")
        .get(caseId) as { id: string; decision: Decision | null; route: string } | undefined;
      if (!proposal) throw new RepositoryError("case_not_found");

      let decision: Decision;
      let source: "ai" | "human";
      let reason: string | null = null;
      if (request.action === "confirm") {
        if (request.proposalId !== proposal.id) throw new RepositoryError("proposal_changed");
        if (proposal.route !== "auto" || proposal.decision === null) throw new RepositoryError("confirm_not_allowed");
        decision = proposal.decision;
        source = "ai";
      } else {
        reason = request.reason.trim();
        if (reason.length < 10) throw new RepositoryError("reason_required");
        decision = request.decision;
        source = "human";
      }
      const decidedAt = now();
      db.prepare(
        "INSERT INTO final_decisions (case_id, proposal_id, decision, decision_source, override_reason, decided_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(caseId, proposal.id, decision, source, reason, decidedAt);
      db.prepare("UPDATE cases SET status = 'closed' WHERE id = ?").run(caseId);
      return { decision, decisionSource: source, overrideReason: reason, proposalId: proposal.id, decidedAt };
    });
  }

  const toProposal = (r: Row): Proposal =>
    proposalSchema.parse({
      id: r.id,
      seq: r.seq,
      decision: r.decision,
      route: r.route,
      reasonCodes: JSON.parse(String(r.reason_codes_json)),
      hardRule: r.hard_rule === 1,
      source: r.source,
      requestedByAgent: r.requested_by_agent,
      createdAt: r.created_at,
      supersededAt: r.superseded_at,
    });

  function getCaseDTO(caseId: string): CaseDTO | null {
    const db = reader();
    const c = db.prepare("SELECT * FROM cases WHERE id = ?").get(caseId) as Row | undefined;
    if (!c) return null;

    const analysis = db.prepare("SELECT * FROM image_analyses WHERE case_id = ?").get(caseId) as Row;
    const rules = (db.prepare("SELECT * FROM rule_results WHERE case_id = ? ORDER BY rule_code").all(caseId) as Row[]).map((r) => {
      const env = parseJson(ruleEnvelopeSchema, r.values_json);
      return ruleResultSchema.parse({ code: r.rule_code, status: r.status, values: env.values, summaryPl: env.summaryPl });
    });
    const jevRequest = db.prepare("SELECT model_snapshot FROM jev_requests WHERE case_id = ?").get(caseId) as Row | undefined;
    const judgments = (db.prepare("SELECT * FROM jev_judgments WHERE case_id = ?").all(caseId) as Row[])
      .map((j) => {
        const env = parseJson(thresholdEnvelopeSchema, j.threshold_json);
        return evaluatedJudgmentSchema.parse({
          questionKey: j.question_key,
          type: j.type,
          pYes: j.p_yes,
          probabilities: j.probabilities_json === null ? null : parseJson(probabilitiesSchema, j.probabilities_json),
          confidence: j.confidence,
          refusal: j.refusal,
          value: j.value,
          probability: env.probability,
          displayPercent: env.displayPercent,
          threshold: env.threshold,
          passed: j.passed === 1,
          used: env.used,
        });
      })
      .sort((a, b) => JEV_QUESTION_KEYS.indexOf(a.questionKey) - JEV_QUESTION_KEYS.indexOf(b.questionKey));

    const proposals = (db.prepare("SELECT * FROM proposals WHERE case_id = ? ORDER BY seq").all(caseId) as Row[]).map(toProposal);
    const currentProposal = proposals.find((p) => p.supersededAt === null) ?? proposals[proposals.length - 1];
    const fd = db.prepare("SELECT * FROM final_decisions WHERE case_id = ?").get(caseId) as Row | undefined;
    const messages = (db.prepare("SELECT ui_message_json FROM chat_messages WHERE case_id = ? ORDER BY seq").all(caseId) as Row[]).map(
      (m) => JSON.parse(String(m.ui_message_json)) as AppUIMessage,
    );

    const order = c.order_id === null ? null : refs.orderWithItems(c.order_id as number);
    const labProduct = c.product_id === null ? null : refs.product(c.product_id as number);

    return caseDtoSchema.parse({
      id: c.id,
      createdAt: c.created_at,
      businessDate: c.business_date,
      caseType: c.case_type,
      status: c.status,
      jevStatus: c.jev_status,
      form: parseJson(caseFormValuesSchema, c.form_json),
      order: order ? { id: order.id, status: order.status, orderDate: order.orderDate, customerId: order.customerId } : null,
      product: { id: c.product_id, name: labProduct?.name ?? c.model_text, category: c.equipment_category },
      customerId: c.customer_id,
      mismatches: parseJson(z.array(mismatchSchema), c.mismatches_json),
      warnings: parseJson(z.array(z.string()), c.warnings_json),
      photoUrl: `/api/cases/${caseId}/photo`,
      imageAnalysis: {
        modelId: analysis.model_id,
        promptVersion: analysis.prompt_version,
        findings: parseJson(imageFindingsSchema, analysis.findings_json),
      },
      rules,
      jev: { status: c.jev_status, snapshot: (jevRequest?.model_snapshot as string | null | undefined) ?? null, judgments },
      currentProposal,
      supersededProposals: proposals.filter((p) => p !== currentProposal),
      finalDecision: fd
        ? finalDecisionSchema.parse({
            decision: fd.decision,
            decisionSource: fd.decision_source,
            overrideReason: fd.override_reason,
            proposalId: fd.proposal_id,
            decidedAt: fd.decided_at,
          })
        : null,
      messages,
    });
  }

  function listCases(options: { limit?: number; cursor?: string } = {}): CaseListRow[] {
    const db = reader();
    const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
    type Cursor = { created_at: string; id: string };
    let after: Cursor | null = null;
    if (options.cursor !== undefined) {
      after = (db.prepare("SELECT created_at, id FROM cases WHERE id = ?").get(options.cursor) as Cursor | undefined) ?? null;
      if (!after) return [];
    }
    const rows = db
      .prepare(
        `SELECT c.id, c.created_at, c.case_type, c.product_id, c.model_text, c.reason_category,
                p.decision AS proposed, fd.decision AS final_decision, fd.decision_source
         FROM cases c
         LEFT JOIN proposals p ON p.case_id = c.id AND p.superseded_at IS NULL
         LEFT JOIN final_decisions fd ON fd.case_id = c.id
         WHERE (?1 IS NULL OR (c.created_at, c.id) < (?1, ?2))
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT ?3`,
      )
      .all(after?.created_at ?? null, after?.id ?? null, limit) as Row[];
    return rows.map((r) => ({
      id: r.id as string,
      createdAt: r.created_at as string,
      caseType: r.case_type as CaseType,
      productName: (r.product_id === null ? null : refs.product(r.product_id as number)?.name) ?? (r.model_text as string),
      reasonCategory: r.reason_category as ReasonCategory,
      proposedDecision: r.proposed as Decision | null,
      finalDecision: r.final_decision as Decision | null,
      decisionSource: r.decision_source as CaseListRow["decisionSource"],
    }));
  }

  return { createCase, appendMessages, appendMessagesIfNoAssistant, addProposal, finalize, getCaseDTO, listCases };
}
